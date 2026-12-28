import { explanations, type Anomaly } from './data'
import { matcher, placeWords, searchText } from './search'

export type BuyerProduct = { name: string; unit: string; vat: boolean; low: number; median: number; high: number; buyers: number }
/** [номер продукту, ціна, дата, код закупівлі, запис у списку вищих цін] */
export type BuyerPrice = [product: number, price: number, date: string, code: string, record?: string]
/** [назва, область, товарів у закупівлях, прихованих цін, ціни, ЄДРПОУ або '', останні товари, якщо цін немає] */
export type Buyer = [name: string, region: string, total: number, hidden: number, prices: BuyerPrice[], code?: string, goods?: [description: string, code: string][]]
/** Перелік для пошуку – окремий малий файл: [назва, область, цін для порівняння, ЄДРПОУ або ''] */
export type Place = [name: string, region: string, prices: number, code: string]
export type BuyerData = { products: BuyerProduct[]; buyers: Buyer[] }

export const isBuyerData = (d: unknown): d is BuyerData =>
  typeof d === 'object' && d !== null && Array.isArray((d as BuyerData).buyers) && Array.isArray((d as BuyerData).products)

export const isPlaces = (d: unknown): d is { places: Place[] } => typeof d === 'object' && d !== null && Array.isArray((d as { places: Place[] }).places)

/** Номер закладу для посилань, доки не відомий ЄДРПОУ: офіційна назва в адресі займала б до тисячі символів (cyrb53). */
export function buyerId(name: string, region: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (const c of `${name}|${region}`) {
    const code = c.codePointAt(0)!
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

export const buyerHash = (name: string, region: string, code?: string) => `#z=${code || buyerId(name, region)}`
/** Заклад за ЄДРПОУ, номером або за назвою з областю (так виглядали перші посилання). */
export const findBuyer = (buyers: Buyer[], key: string) =>
  key.includes('|') ? buyers.find(([name, region]) => `${name}|${region}` === key) : (buyers.find((b) => b[5] === key) ?? buyers.find((b) => buyerId(b[0], b[1]) === key))

export type Indexed = { place: Place; text: string }
/** Тексти для пошуку готуємо один раз: на кожну літеру запиту це було б повільно. */
export const indexBuyers = (places: Place[]): Indexed[] => places.map((place) => ({ place, text: searchText(place[0], place[1]) }))

/**
 * Заклади, у назві чи області яких є всі слова запиту; спершу заклади названого міста, далі ті, де більше цін.
 * `elsewhere`: назване місто збіглося лише з назвою області чи району, тож це заклади інших громад.
 * `otherNumber`: закладу з таким номером у місті немає, тож показано заклади того самого виду з іншими номерами.
 */
export function searchBuyers(index: Indexed[], query: string): Found {
  const exact = byWords(index, query)
  if (exact.found.length && !exact.elsewhere) return exact
  const unnumbered = query.replace(/(?:№|#|\bN)?\s*\d+/gi, ' ')
  if (unnumbered === query || !placeWords(unnumbered)) return exact
  const similar = byWords(index, unnumbered)
  return similar.inTown ? { ...similar, found: similar.found.slice(0, similar.local), otherNumber: true } : exact
}

type Found = { found: Place[]; /** скільки з них – не лише з тієї самої області */ local: number; elsewhere: boolean; inTown: boolean; otherNumber?: boolean }

export const NOTHING: Found = { found: [], local: 0, elsewhere: false, inTown: false }

function byWords(index: Indexed[], query: string): Found {
  const m = matcher(query)
  if (!m) return NOTHING
  // 2 – саме це місто чи громада, 1 – місцевість є в назві закладу, 0 – лише в назві області чи району
  const near = (text: string) => (m.inTown(text) ? 2 : m.onlyNearby(text) ? 0 : 1)
  const hits = index.filter((x) => m.test(x.text)).map(({ place, text }) => ({ place, near: near(text) }))
  hits.sort((a, b) => b.near - a.near || b.place[2] - a.place[2])
  return {
    found: hits.map((h) => h.place),
    local: hits.filter((h) => h.near > 0).length,
    inTown: hits[0]?.near === 2,
    elsewhere: hits[0]?.near === 0,
  }
}

const capital = (s: string) => s.replace(/(^|[\s-])\p{L}/gu, (c) => c.toLocaleUpperCase('uk'))

/**
 * Що шукати, коли закладу немає: відділ освіти того самого міста (продукти для шкіл часто купує він) і всі заклади міста.
 * «садок Сонечко Канів»: яке зі слів – місто, показують самі дані.
 */
export function suggest(index: Indexed[], query: string): { office: string; town: string } {
  const all = placeWords(query)
  const places = [...new Set([all, ...all.split(' ').reverse()])].filter((w) => w.length > 2)
  const asked = query.trim().toLocaleLowerCase('uk')
  const pick = (make: (place: string) => string) => {
    const tried = places.filter((p) => make(p).toLocaleLowerCase('uk') !== asked).map((p) => ({ p, ...searchBuyers(index, make(p)) }))
    // спершу – де це справді місто чи громада, інакше – перше, за чим щось знайшлося
    const best = tried.find((t) => t.inTown) ?? tried.find((t) => t.found.length && !t.elsewhere)
    return best ? make(capital(best.p)) : ''
  }
  return { office: pick((p) => `відділ освіти ${p}`), town: pick((p) => p) }
}

export type Level = 'above' | 'usual' | 'below'
export const levelOf = (price: number, p: BuyerProduct): Level => (price > p.high ? 'above' : price < p.low ? 'below' : 'usual')

export type Line = {
  key: string
  name: string
  unit: string
  vat: boolean
  price: number
  median: number
  low: number
  high: number
  date: string
  code: string
  record?: string
  level: Level
  /** чим може пояснюватися вища ціна */
  why: string[]
}

/** Рядки картки закладу, узгоджені зі списком вищих цін: ті самі записи, медіани й застереження. */
export function buyerLines([name, region, , , prices]: Buyer, products: BuyerProduct[], anomalies: Anomaly[]): Line[] {
  const byId = new Map(anomalies.filter((a) => a.entity === name && a.region === region).map((a) => [a.id, a]))
  const line = (l: Omit<Line, 'why'>, a?: Anomaly): Line => ({ ...l, why: a ? explanations(a) : [] })
  const own = prices.map(([i, price, date, code, id]) => {
    const p = products[i]
    const record = id && byId.get(id)
    if (record) {
      const { median, low, high } = record
      return line({ key: `${i}-${price}`, name: p.name, unit: p.unit, vat: p.vat, price, median, low, high, date, code, record: id, level: 'above' }, record)
    }
    const { median, low, high } = p
    return line({ key: `${i}-${price}`, name: p.name, unit: p.unit, vat: p.vat, price, median, low, high, date, code, level: levelOf(price, p) })
  })
  // решта записів закладу; той самий товар за тією самою ціною в кількох договорах уже показано одним рядком
  const shown = new Set(own.filter((l) => l.record).map((l) => `${l.unit}|${l.vat}|${l.price}`))
  const rest = [...byId.values()]
    .filter((a) => !shown.has(`${a.unit}|${a.vat}|${a.price}`))
    .map((a) => line({ key: a.id, name: a.description, unit: a.unit, vat: a.vat, price: a.price, median: a.median, low: a.low, high: a.high, date: a.date, code: a.code, record: a.id, level: 'above' }, a))
  return [...own, ...rest].sort((a, b) => b.price / b.median - a.price / a.median)
}

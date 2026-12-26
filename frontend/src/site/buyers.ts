import { explanations, type Anomaly } from './data'
import { matcher, placeWords, searchText } from './search'

export type BuyerProduct = { name: string; unit: string; vat: boolean; low: number; median: number; high: number; buyers: number }
/** [номер продукту, ціна, дата, код закупівлі, запис у списку вищих цін] */
export type BuyerPrice = [product: number, price: number, date: string, code: string, record?: string]
/** [назва, область, товарів у закупівлях, прихованих цін, ціни, ЄДРПОУ або '', останні товари, якщо цін немає] */
export type Buyer = [name: string, region: string, total: number, hidden: number, prices: BuyerPrice[], code?: string, goods?: [description: string, code: string][]]
export type BuyerData = { products: BuyerProduct[]; buyers: Buyer[] }

export const isBuyerData = (d: unknown): d is BuyerData =>
  typeof d === 'object' && d !== null && Array.isArray((d as BuyerData).buyers) && Array.isArray((d as BuyerData).products)

/** Номер закладу для посилань, доки не відомий ЄДРПОУ: офіційна назва в адресі займала б до тисячі символів (cyrb53). */
export function buyerId([name, region]: Buyer): string {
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

export const buyerHash = (b: Buyer) => `#z=${b[5] || buyerId(b)}`
/** Заклад за ЄДРПОУ, номером або за назвою з областю (так виглядали перші посилання). */
export const findBuyer = (buyers: Buyer[], key: string) =>
  key.includes('|') ? buyers.find(([name, region]) => `${name}|${region}` === key) : (buyers.find((b) => b[5] === key) ?? buyers.find((b) => buyerId(b) === key))

export type Indexed = { buyer: Buyer; text: string }
/** Тексти для пошуку готуємо один раз: на кожну літеру запиту це було б повільно. */
export const indexBuyers = (buyers: Buyer[]): Indexed[] => buyers.map((buyer) => ({ buyer, text: searchText(buyer[0], buyer[1]) }))

/**
 * Заклади, у назві чи області яких є всі слова запиту; спершу заклади названого міста, далі ті, де більше цін.
 * `elsewhere`: назване місто збіглося лише з назвою області, тож це заклади інших міст.
 */
export function searchBuyers(index: Indexed[], query: string): { found: Buyer[]; elsewhere: boolean } {
  const m = matcher(query)
  if (!m) return { found: [], elsewhere: false }
  const hits = index.filter((x) => m.test(x.text)).map(({ buyer, text }) => ({ buyer, town: m.inTown(text) }))
  hits.sort((a, b) => Number(b.town) - Number(a.town) || b.buyer[4].length - a.buyer[4].length)
  return {
    found: hits.map((h) => h.buyer),
    elsewhere: hits.length > 0 && !hits[0].town && hits.every((h) => m.namesPlaceIn(h.buyer[1])),
  }
}

/** Запит про відділ освіти того самого міста: продукти для шкіл часто купує він. */
export function officeQuery(query: string): string {
  const place = placeWords(query)
  return place ? `відділ освіти ${place}` : ''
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

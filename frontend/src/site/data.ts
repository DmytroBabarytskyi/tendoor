import { date, int, money, unitShort } from '@/lib/format'
import { matcher, searchText } from './search'

export type Peer = { description: string; entity: string; code: string; price: number; date: string }

/** Розподіл цін: скільки замовників у кожному з рівних проміжків між from і to. */
export type Chart = { from: number; to: number; counts: number[]; outside: number }
export type Factor = { name: string; points: number }

export type Anomaly = {
  id: string
  code: string
  description: string
  entity: string
  region: string
  date: string
  unit: string
  converted: boolean
  /** ціни в порівнянні з ПДВ чи без */
  vat: boolean
  price: number
  /** серединна ціна інших замовників */
  median: number
  low: number
  high: number
  ratio: number
  quantity: number
  diff: number
  /** скільки інших замовників у порівнянні */
  compared: number
  /** скільки з них платять менше */
  cheaper: number
  /** перші три цифри коду ДК 021 */
  category: string
  /** наскільки ціна незвична за оцінкою моделі, 0–100 */
  score: number
  factors: Factor[]
  chart: Chart
  /** average – ціну пораховано із суми договору; pack – схоже, ціну за кілограм назвали ціною упаковки */
  doubts: ('average' | 'pack' | 'general')[]
  /** дорожчий різновид товару, для якого така ціна звична, хоча в описі його не названо */
  variant: { name: string; low: number; high: number } | null
  /** пояснення замовника, якщо він його надіслав */
  note: string
  peers: Peer[]
}

/** Звичайна ціна товару за одиницю; варіанти з ПДВ і без нього не змішуємо. */
export type Product = {
  name: string
  prices: ProductPrice[]
}

export type ProductPrice = {
  unit: string
  vat: boolean
  low: number
  median: number
  high: number
  buyers: number
  /** ціни, дешевше за які платять 0, 5, 10 … 100 % замовників */
  shares: number[]
  chart: Chart
  /** медіани за попередні й останні 30 днів, якщо замовників досить */
  trend: [previous: number, recent: number] | null
}

export type SiteData = {
  generated: string
  from: string
  to: string
  days: number
  tenders: number
  items: number
  /** усі області, з яких є закупівлі */
  regions: string[]
  anomalies: Anomaly[]
  typical: Product[]
}

export type Sort = 'diff' | 'ratio' | 'date'
/** days — лише записи за стільки останніх діб; 0 — за весь час */
export type Filters = { query: string; region: string; category: string; days: number; sort: Sort }

export const NO_FILTERS: Filters = { query: '', region: '', category: '', days: 0, sort: 'diff' }

export const CATEGORIES: Record<string, string> = {
  '151': 'М’ясо й ковбаси',
  '152': 'Риба',
  '153': 'Овочі й фрукти',
  '154': 'Олія й жири',
  '155': 'Молочні продукти',
  '156': 'Крупи й борошно',
  '157': 'Корми',
  '158': 'Хліб, цукор, макарони та інше',
  '159': 'Напої',
}

/** Однаковий запис для пошуку: без апострофів, десяткова крапка замість коми. */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’ʼ‘′´`]/g, '')
    .replace(/(\d),(?=\d)/g, '$1.')

/** Слова запиту без закінчень: «молока» й «масла» мають знаходити «молоко» й «масло». */
export const queryWords = (query: string) =>
  fold(query)
    .split(/[\s,;()"«»]+/)
    .filter(Boolean)
    .map((w) => {
      if (w.length > 4) return w.replace(/(ого|ому|ів|[аеєиіїоуюяй]{1,2})$/, '')
      return w.length === 4 ? w.replace(/[аеєиіїоуюя]$/, '') : w
    })

/** Побутові назви, яких немає в описах закупівель. */
const KITCHEN: [RegExp, RegExp][] = [
  [/^гречк|^гречнев/, /греч/],
  [/^кур(к|ок|иц|ин)/, /(^|[^\p{L}])(кур(к[аиу](?!м)|яч|ят|ин)|філе кур|стегно кур)/u],
  [/^свинин/, /свин/],
  [/^яловичин/, /ялович/],
  [/^вівсянк/, /вівсян/],
  [/^перловк/, /перлов/],
  [/^манк/, /манн/],
  [/^пшонк/, /пшон/],
  [/^сол[іь]?$/, /(^|[^\p{L}])сіль/u],
  [/^цукр$/, /цукор|цукр(?!\p{L}{3})/u],
  [/^с[іо]к$/, /(^|[^\p{L}])(сік|сок[иу]?)(?!\p{L})/u],
  [/^рисов/, /(^|[^\p{L}])рис(?!\p{L}{4})/u],
]

/** Слова, які в довіднику не пишемо, бо вони нічого не уточнюють: «олія» – це й «олія соняшникова». */
const IMPLIED: [RegExp, string][] = [
  [/^олія/, 'соняшникова'],
  [/^молоко/, 'коровяче питне'],
  [/^масло/, 'вершкове'],
  [/^борошно/, 'пшеничне'],
  [/^горошок/, 'зелений'],
  [/^какао/, 'порошок'],
  [/^оцет/, 'столовий'],
  [/кисломолочн/, 'творог'],
  [/^філе/, 'мясо'],
  [/хек/, 'риба'],
  [/хек.*(тушка|обезголовл)/, 'тушка без голови обезголовлений'],
]
const productText = (p: Product) => {
  const name = fold(p.name)
  return [name, ...IMPLIED.filter(([re]) => re.test(name)).map(([, words]) => words)].join(' ')
}

/** Товари, у назві яких є всі слова запиту; ті, що починаються із запиту, – перші. */
export function findProducts(products: Product[], query: string): Product[] {
  const words = queryWords(query)
  if (!words.length) return products
  const search = (all: string[]) => {
    const places = all.map((w) => {
      const kitchen = KITCHEN.find(([re]) => re.test(w))?.[1]
      return (name: string) => (kitchen ? name.search(kitchen) : name.indexOf(w))
    })
    const starts = (p: Product) => {
      const name = productText(p)
      const at = places[0](name)
      return at === 0 ? 0 : name[at] === ' ' || name[at - 1] === ' ' ? 1 : 2
    }
    return products.filter((p) => places.every((at) => at(productText(p)) >= 0)).sort((a, b) => starts(a) - starts(b))
  }
  const found = search(words)
  // «масло 82,5%»: такої жирності в довіднику немає, але масло є
  const named = words.filter((w) => !/\d/.test(w))
  if (found.length || !named.length) return found
  const similar = search(named)
  // «крупа рисова» в довіднику просто «Рис»
  const grain = named.filter((w) => !w.startsWith('круп'))
  return similar.length || !grain.length ? similar : search(grain)
}

export function select(items: Anomaly[], f: Filters, today = ''): Anomaly[] {
  const since = f.days && today ? new Date(Date.parse(today) - (f.days - 1) * 86_400_000).toISOString().slice(0, 10) : ''
  const words = queryWords(f.query)
  const m = matcher(f.query)
  const found = items.filter((a) => {
    if (f.region && a.region !== f.region) return false
    if (f.category && a.category !== f.category) return false
    if (a.date < since) return false
    const text = fold(`${a.description} ${a.entity} ${a.code}`)
    return words.every((w) => text.includes(w)) || Boolean(m?.test(searchText(a.description, a.entity, a.region)))
  })
  const by: Record<Sort, (a: Anomaly, b: Anomaly) => number> = {
    diff: (a, b) => b.diff - a.diff,
    ratio: (a, b) => b.ratio - a.ratio,
    date: (a, b) => b.date.localeCompare(a.date) || b.diff - a.diff,
  }
  return found.sort(by[f.sort])
}

/** Чи має файл даних очікувану будову: зламаний файл не повинен покласти сторінку. */
export const isSiteData = (d: unknown): d is SiteData =>
  typeof d === 'object' && d !== null && Array.isArray((d as SiteData).anomalies) && Array.isArray((d as SiteData).typical)

/** Скільки повних діб минуло від останньої доби даних. */
export const staleDays = (to: string, now: Date) => Math.floor((now.getTime() - Date.parse(`${to}T23:59:59+02:00`)) / 86_400_000)

export const prozorroUrl = (code: string) => `https://prozorro.gov.ua/tender/${encodeURIComponent(code)}`

/** За такої різниці ціну часто внесено за упаковку, а не за кілограм чи літр. */
export const UNIT_DOUBT_RATIO = 3

/** Чим може пояснюватися різниця, крім вищої ціни; порожньо – очевидного пояснення немає. */
export function explanations(a: Pick<Anomaly, 'price' | 'high' | 'ratio' | 'doubts' | 'variant' | 'unit'>): string[] {
  const unit = unitShort(a.unit)
  const out: string[] = []
  if (a.variant)
    out.push(`Якщо цей товар ${a.variant.name}, то така ціна звична: більшість платить від ${money(a.variant.low)} до ${money(a.variant.high)} грн/${unit}. В описі закупівлі різновид не вказано.`)
  if (a.doubts.includes('average')) out.push(`Ціна за ${unit} не виходить у цілих копійках. Можливо, одним рядком записали кілька сортів або товарів, і це їхня середня ціна.`)
  if (a.doubts.includes('general')) out.push('Назва закупівлі загальна, а рядок у ній один. Можливо, ця ціна охоплює кілька товарів.')
  if (a.doubts.includes('pack') || a.ratio >= UNIT_DOUBT_RATIO || a.price >= 2 * a.high) out.push(`Можлива помилка в даних: ціну за упаковку й ціну за ${unit} могли переплутати.`)
  return out
}

const vatText = (vat: boolean) => (vat ? 'з ПДВ' : 'без ПДВ')

/** Готове посилання на джерело для статті чи листа. */
export const citation = (a: Anomaly, url: string, today: Date) =>
  `${a.description}: ${money(a.price)} грн/${unitShort(a.unit)} ${vatText(a.vat)}, звичайна ціна – ${money(a.median)} грн (медіана ${int(a.compared)} інших замовників). ` +
  `${a.entity}, закупівля ${a.code}, ${prozorroUrl(a.code)}. ` +
  [...explanations(a), 'Вища ціна не є доказом порушення.'].join(' ') +
  `\nДжерело: Tendoor, автоматичне порівняння відкритих даних Prozorro, переглянуто ${date(today)}. ${url}`

const PLACE = {
  above: 'Це вище за ціни, які платить більшість замовників. Причина (якість, фасування, доставка): ______',
  upper: 'Це в межах, у яких платить більшість замовників, але ближче до верхньої.',
  usual: 'Це в межах, у яких платить більшість замовників.',
  below: 'Це нижче за ціни, які платить більшість замовників.',
}

function ownPrice(v: ProductPrice, paid: number) {
  const { level, text } = checkPrice(v, paid)
  const price = `Наша ціна: ${money(paid)} грн/${unitShort(v.unit)} ${vatText(v.vat)}.`
  if (level === 'doubt') return price // схоже, переплутано упаковку: висновку в документ не пишемо
  return level === 'above' || level === 'below' ? `${price} ${PLACE[level]}` : `${price} ${PLACE[level]} ${text}`
}

/** Довідка про звичайну ціну, яку можна вставити в лист чи документ. */
export function priceNote(p: Product, v: ProductPrice, period: Pick<SiteData, 'from' | 'to'>, url: string, paid?: number) {
  const unit = unitShort(v.unit)
  const own = paid && ownPrice(v, paid)
  return [
    `${p.name}, ціна за ${unit}, ${vatText(v.vat)}.`,
    `Звичайна ціна (медіана): ${money(v.median)} грн. Більшість замовників платить від ${money(v.low)} до ${money(v.high)} грн. Замовників у порівнянні: ${v.buyers}.`,
    ...(v.trend ? [`Попередні 30 днів: ${money(v.trend[0])} грн, останні 30 днів: ${money(v.trend[1])} грн.`] : []),
    ...(own ? [own] : []),
    `Джерело: договори в Prozorro з ${date(period.from)} до ${date(period.to)}, розрахунок Tendoor. Це орієнтир, а не офіційна ціна: якість, обсяг і доставка можуть відрізнятися.`,
    url,
  ].join('\n')
}

/** Номер стовпчика графіка, у який потрапляє ціна; -1 — ціна за межами графіка. */
export function binOf(c: Chart, price: number) {
  if (price < c.from || price > c.to) return -1
  return Math.min(c.counts.length - 1, Math.floor((c.counts.length * (price - c.from)) / (c.to - c.from)))
}

/** Положення ціни на графіку, 0–100 %; ціни за межами — на краю. */
export const place = (c: Chart, price: number) => Math.min(100, Math.max(0, (100 * (price - c.from)) / (c.to - c.from)))

/** Графік без порожнього хвоста праворуч: до 98 % замовників, але завжди з ціною, яку порівнюємо. */
export function fitChart(c: Chart, price?: number): Chart {
  const total = c.counts.reduce((a, b) => a + b, 0)
  let seen = 0
  const last = c.counts.findIndex((n) => (seen += n) >= total * 0.98)
  const own = price == null ? -1 : price > c.to ? c.counts.length - 1 : binOf(c, price)
  const n = Math.min(c.counts.length, Math.max(last + 2, own + 1, 8))
  return { ...c, to: c.from + (n * (c.to - c.from)) / c.counts.length, counts: c.counts.slice(0, n) }
}

/** Додатне число, як його пишуть люди: «1 234,50»; інакше undefined. */
export function parseNumber(text: string): number | undefined {
  const clean = text.replace(/\s|грн\.?|₴/gi, '').replace(',', '.')
  const n = /^\d*\.?\d+$|^\d+\.$/.test(clean) ? Number(clean) : 0
  return n > 0 ? n : undefined
}

/** Частка замовників (0–1), які платять менше за цю ціну. */
export function shareBelow(shares: number[], price: number): number {
  const i = shares.findIndex((s) => s >= price)
  if (i < 0) return 1
  if (i === 0) return 0
  return (i - 1 + (price - shares[i - 1]) / (shares[i] - shares[i - 1])) / (shares.length - 1)
}

/** Де власна ціна серед цін інших замовників. */
export function checkPrice(v: ProductPrice, price: number) {
  const ratio = price / v.median
  // за такої різниці найімовірніше переплутано вагу упаковки, тож висновку не робимо
  const doubt = ratio >= UNIT_DOUBT_RATIO || ratio <= 1 / UNIT_DOUBT_RATIO
  // ціни в довіднику округлено до копійок, тож близько до середини точних часток не називаємо
  const cheaper = 5 * Math.round(20 * shareBelow(v.shares, price))
  const inside = cheaper >= 75 ? 'upper' : 'usual' // ще в межах, але більшість платить менше
  const level = doubt ? 'doubt' : price > v.high ? 'above' : price < v.low ? 'below' : inside
  const text =
    cheaper >= 100
      ? 'Майже всі замовники платять менше.'
      : cheaper <= 0
        ? 'Майже ніхто із замовників не платить менше.'
        : `Менше платять приблизно ${cheaper} зі 100 замовників.`
  return { level, text } as const
}

/** Варіант ціни, який показуємо першим: у нього найбільше замовників. */
export const mainPrice = (p: Product) => p.prices.reduce((a, b) => (b.buyers > a.buyers ? b : a))

/** Фасування: число й те, чи воно в малих одиницях (г, мл). */
export type Pack = { size: string; small: boolean }

/** «масло 200 г» → шукаємо «масло», а 200 г одразу підставляємо у форму. */
export function splitPack(query: string): { text: string; pack?: Pack } {
  const m = /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(кг|гр|г|мл|л)\.?(?=\s|$)/iu.exec(query)
  if (!m) return { text: query }
  const small = !/^(кг|л)$/i.test(m[2])
  return { text: query.replace(m[0], ' ').trim(), pack: { size: m[1], small } }
}

/** Форма слова після числа: 1 ціну, 2 ціни, 5 цін. */
export function plural(n: number, one: string, few: string, many: string) {
  const [d, h] = [n % 10, n % 100]
  if (d === 1 && h !== 11) return one
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many
}

/** «у 2,5 раза», «у 2 рази», «у 5 разів». */
export function times(ratio: number): string {
  const n = Math.round(ratio * 10) / 10
  const word = n % 1 ? 'раза' : n >= 5 ? 'разів' : 'рази'
  return `у ${n.toLocaleString('uk-UA')} ${word}`
}

export type View = 'check' | 'buyers' | 'records' | 'analysis' | 'about' | 'full'
export type Route = { view: View; id?: string; product?: string; variant?: string; buyer?: string; filters?: Filters; query?: string }

/** Адреса добірки: у ній лише те, що відрізняється від початкового вигляду. */
export function recordsHash(f: Filters): string {
  const q = new URLSearchParams()
  if (f.query.trim()) q.set('q', f.query.trim())
  if (f.region) q.set('region', f.region)
  if (f.category) q.set('cat', f.category)
  if (f.days) q.set('days', String(f.days))
  if (f.sort !== NO_FILTERS.sort) q.set('sort', f.sort)
  return String(q) ? `#records?${q}` : '#records'
}

function readFilters(text: string): Filters {
  const q = new URLSearchParams(text)
  const sort = q.get('sort')
  return {
    query: q.get('q') ?? '',
    region: q.get('region') ?? '',
    category: q.get('cat') ?? '',
    days: [7, 30].find((d) => String(d) === q.get('days')) ?? 0,
    sort: sort === 'ratio' || sort === 'date' ? sort : NO_FILTERS.sort,
  }
}

/** Посилання на продукт, а з варіантом – саме на його одиницю й ПДВ: ціни в них різні. */
export const productHash = (name: string, v?: Pick<ProductPrice, 'unit' | 'vat'>) =>
  `#p=${encodeURIComponent(name)}${v ? `&v=${v.unit}-${v.vat ? 1 : 0}` : ''}`

/** Який екран відкрити за адресою; невідома адреса – це посилання на запис. */
export function route(hash: string): Route {
  if (hash.startsWith('#records?')) return { view: 'records', filters: readFilters(hash.slice(9)) }
  if (/^#analysis(\?|$)/.test(hash)) return { view: 'analysis', query: hash.slice(10) }
  const [, variant] = /^#p=.*&v=([A-Z\d]+-[01])$/.exec(hash) ?? []
  if (variant) return { ...route(hash.slice(0, hash.lastIndexOf('&v='))), variant }
  let id: string
  try {
    id = decodeURIComponent(hash.replace(/^#/, '').replace(/%(?![0-9a-f]{2})/gi, '%25')) // «2,5%» могли вписати вручну
  } catch {
    return { view: 'check' } // пошкоджене посилання
  }
  if (id.startsWith('p=')) return { view: 'check', product: id.slice(2) }
  if (id.startsWith('z=')) return { view: 'buyers', buyer: id.slice(2) }
  if (id === 'buyers') return { view: 'buyers' }
  if (['', 'check', 'typical'].includes(id)) return { view: 'check' }
  if (id === 'about' || id === 'fix') return { view: 'about', id }
  if (id === 'full') return { view: 'full' }
  return id === 'records' ? { view: 'records' } : { view: 'records', id }
}

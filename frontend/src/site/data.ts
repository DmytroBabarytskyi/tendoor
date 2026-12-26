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
}

export type SiteData = {
  generated: string
  from: string
  to: string
  days: number
  tenders: number
  items: number
  anomalies: Anomaly[]
  typical: Product[]
}

export type Sort = 'diff' | 'ratio' | 'date' | 'score'
/** days — лише записи за стільки останніх діб; 0 — за весь час */
export type Filters = { query: string; region: string; category: string; unit: string; days: number; sort: Sort }

export const NO_FILTERS: Filters = { query: '', region: '', category: '', unit: '', days: 0, sort: 'date' }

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
const fold = (s: string) =>
  s
    .toLocaleLowerCase('uk')
    .replace(/['’ʼ‘′´`]/g, '')
    .replace(/(\d),(?=\d)/g, '$1.')

/** Слова запиту без закінчень: «молока» й «масла» мають знаходити «молоко» й «масло». */
const queryWords = (query: string) =>
  fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      if (w.length > 4) return w.replace(/(ого|ому|ів|[аеєиіїоуюяй]{1,2})$/, '')
      return w.length === 4 ? w.replace(/[аеєиіїоуюя]$/, '') : w
    })

/** Товари, у назві яких є всі слова запиту; ті, що починаються із запиту, – перші. */
export function findProducts(products: Product[], query: string): Product[] {
  const words = queryWords(query)
  if (!words.length) return products
  const starts = (p: Product) => (fold(p.name).startsWith(words[0]) ? 0 : 1)
  return products.filter((p) => words.every((w) => fold(p.name).includes(w))).sort((a, b) => starts(a) - starts(b))
}

export function select(items: Anomaly[], f: Filters, today = ''): Anomaly[] {
  const since = f.days && today ? new Date(Date.parse(today) - (f.days - 1) * 86_400_000).toISOString().slice(0, 10) : ''
  const words = queryWords(f.query)
  const found = items.filter((a) => {
    if (f.region && a.region !== f.region) return false
    if (f.category && a.category !== f.category) return false
    if (f.unit && a.unit !== f.unit) return false
    if (a.date < since) return false
    const text = fold(`${a.description} ${a.entity} ${a.code}`)
    return words.every((w) => text.includes(w))
  })
  const by: Record<Sort, (a: Anomaly, b: Anomaly) => number> = {
    diff: (a, b) => b.diff - a.diff,
    ratio: (a, b) => b.ratio - a.ratio,
    score: (a, b) => b.score - a.score || b.diff - a.diff,
    date: (a, b) => b.date.localeCompare(a.date) || b.diff - a.diff,
  }
  return found.sort(by[f.sort])
}

/** Положення на логарифмічній шкалі (0–100 %), що вміщує типовий діапазон і ціну позиції. */
export function scale(a: Pick<Anomaly, 'low' | 'high' | 'price' | 'median'>) {
  const min = Math.log(Math.min(a.low, a.median))
  const max = Math.log(Math.max(a.price, a.high))
  const pad = (max - min) * 0.04 || 0.1
  return (v: number) => (100 * (Math.log(v) - min + pad)) / (max - min + 2 * pad)
}

/** Чи має файл даних очікувану будову: зламаний файл не повинен покласти сторінку. */
export const isSiteData = (d: unknown): d is SiteData =>
  typeof d === 'object' && d !== null && Array.isArray((d as SiteData).anomalies) && Array.isArray((d as SiteData).typical)

/** Скільки повних діб минуло від останньої доби даних. */
export const staleDays = (to: string, now: Date) => Math.floor((now.getTime() - Date.parse(`${to}T23:59:59+02:00`)) / 86_400_000)

export const prozorroUrl = (code: string) => `https://prozorro.gov.ua/tender/${encodeURIComponent(code)}`

/** За такої різниці ціну часто внесено за упаковку, а не за кілограм чи літр. */
export const UNIT_DOUBT_RATIO = 3

/** Номер стовпчика графіка, у який потрапляє ціна; -1 — ціна за межами графіка. */
export function binOf(c: Chart, price: number) {
  if (price < c.from || price > c.to) return -1
  return Math.min(c.counts.length - 1, Math.floor((c.counts.length * (price - c.from)) / (c.to - c.from)))
}

/** Положення ціни на графіку, 0–100 %; ціни за межами — на краю. */
export const place = (c: Chart, price: number) => Math.min(100, Math.max(0, (100 * (price - c.from)) / (c.to - c.from)))

/** Додатне число, як його пишуть люди: «1 234,50»; інакше undefined. */
export function parseNumber(text: string): number | undefined {
  const clean = text.replace(/\s/g, '').replace(',', '.')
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
  const level = price > v.high ? 'above' : price < v.low ? 'below' : 'usual'
  // ціни в довіднику округлено до копійок, тож близько до середини точних часток не називаємо
  const cheaper = 5 * Math.round(20 * shareBelow(v.shares, price))
  const text =
    cheaper >= 100
      ? 'Майже всі замовники платять менше.'
      : cheaper <= 0
        ? 'Майже ніхто із замовників не платить менше.'
        : `Менше платять приблизно ${cheaper} зі 100 замовників.`
  return { level, ratio: price / v.median, text } as const
}

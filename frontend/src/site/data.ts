export type Peer = { description: string; entity: string; code: string; price: number; date: string }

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
  /** пояснення замовника, якщо він його надіслав */
  note: string
  peers: Peer[]
}

export type SiteData = {
  generated: string
  from: string
  to: string
  days: number
  tenders: number
  items: number
  anomalies: Anomaly[]
}

export type Sort = 'diff' | 'ratio' | 'date'
export type Filters = { query: string; region: string; sort: Sort }

const fold = (s: string) => s.toLocaleLowerCase('uk').replace(/[’ʼ`]/g, "'")

export function select(items: Anomaly[], f: Filters): Anomaly[] {
  const words = fold(f.query).split(/\s+/).filter(Boolean)
  const found = items.filter((a) => {
    if (f.region && a.region !== f.region) return false
    const text = fold(`${a.description} ${a.entity} ${a.code}`)
    return words.every((w) => text.includes(w))
  })
  const by: Record<Sort, (a: Anomaly, b: Anomaly) => number> = {
    diff: (a, b) => b.diff - a.diff,
    ratio: (a, b) => b.ratio - a.ratio,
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

/** Скільки повних діб минуло від останньої доби даних. */
export const staleDays = (to: string, now: Date) => Math.floor((now.getTime() - Date.parse(`${to}T23:59:59+02:00`)) / 86_400_000)

export const prozorroUrl = (code: string) => `https://prozorro.gov.ua/tender/${encodeURIComponent(code)}`

// «2026-12-25» – це місцева доба: new Date() прочитав би її як UTC
const toDate = (d: string | Date) => (typeof d === 'string' ? new Date(d.length === 10 ? `${d}T00:00` : d) : d)
const two = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => `${two(d.getDate())}.${two(d.getMonth() + 1)}`

// Без toLocaleString: його перший виклик на дешевому телефоні затримує показ на 0,1 с. Запис той самий: «1 234,5».
const spaced = (s: string) => s.replace(/\B(?=(\d{3})+$)/g, '\u00a0')
const localized = (v: number, digits: number) => {
  const rounded = Number(`${Math.round(Number(`${Math.abs(v)}e${digits}`))}e-${digits}`)
  if (Number.isNaN(rounded) || rounded >= 1e21) return v.toLocaleString('uk-UA', { maximumFractionDigits: digits })
  const [whole, part] = String(rounded).split('.')
  return (v < 0 && rounded ? '-' : '') + spaced(whole) + (part ? `,${part}` : '')
}
export const money = (v: number | null | undefined) => (v == null ? '—' : localized(Number(v), 2))
export const int = (v: number | null | undefined) => (v == null ? '—' : localized(Math.round(v), 0))
/** Число з фіксованою кількістю знаків в українському записі (десяткова кома). */
export const num = (v: number, digits = 1) =>
  v.toLocaleString('uk-UA', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export const pct = (v: number, digits = 0) => `${num(v * 100, digits)} %`
export const date = (v: string | Date) => {
  const d = toDate(v)
  return `${day(d)}.${d.getFullYear()}`
}
export const shortDate = (v: string | Date) => {
  const d = toDate(v)
  return `${day(d)}.${two(d.getFullYear() % 100)}`
}
export const dateTime = (v: string | Date) => {
  const d = toDate(v)
  return `${date(d)} ${two(d.getHours())}:${two(d.getMinutes())}`
}
export const isoDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
// коди одиниць виміру (UN/ECE Rec. 20) -> звичні скорочення
const UNIT_SHORT: Record<string, string> = {
  KGM: 'кг', GRM: 'г', TNE: 'т', LTR: 'л', MLT: 'мл', MTQ: 'м³', MTR: 'м', MTK: 'м²', H87: 'шт', PR: 'пара', SET: 'набір',
}
export const unitShort = (code: string | null | undefined) => (code ? (UNIT_SHORT[code] ?? code) : 'од.')

/** Назва групи товарів з ключових слів без повторів: «вироби, макаронний вироби» -> «вироби макаронний». */
export const groupName = (terms: string[]) => {
  const words = [...new Set(terms.flatMap((t) => t.split(/[\s,;]+/)).filter(Boolean))]
  return words.slice(0, 5).join(' ') || 'без назви'
}
export const ratio = (v: number | null) => (v == null ? '—' : v >= 1 ? `▲ ×${num(v)} вище` : `▼ ×${num(1 / v)} нижче`)

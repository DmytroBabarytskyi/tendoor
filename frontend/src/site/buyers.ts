import { fold, queryWords } from './data'

export type BuyerProduct = { name: string; unit: string; vat: boolean; low: number; median: number; high: number; buyers: number }
/** [номер продукту, ціна, дата, код закупівлі, запис у списку вищих цін] */
export type BuyerPrice = [product: number, price: number, date: string, code: string, record?: string]
/** [назва, область, товарів у закупівлях, прихованих цін, ціни] */
export type Buyer = [name: string, region: string, total: number, hidden: number, prices: BuyerPrice[]]
export type BuyerData = { products: BuyerProduct[]; buyers: Buyer[] }

export const isBuyerData = (d: unknown): d is BuyerData =>
  typeof d === 'object' && d !== null && Array.isArray((d as BuyerData).buyers) && Array.isArray((d as BuyerData).products)

export const buyerHash = ([name, region]: Buyer) => `#z=${encodeURIComponent(`${name}|${region}`)}`
export const findBuyer = (buyers: Buyer[], key: string) => buyers.find(([name, region]) => `${name}|${region}` === key)

/** У назвах той самий заклад зветься по-різному: школа тепер ліцей чи гімназія, садок – дошкільний заклад. */
const SAME: [RegExp, string[]][] = [
  [/^шк[оі]л/, ['школ', 'шкіл', 'ліце', 'гімназ', 'загальної середньої']],
  [/^(дит)?(садо?ч?о?к|садоч)|^здо$|^днз$/, ['садок', 'садоч', 'дошкільн', 'здо', 'днз', 'ясла']],
  [/^лікар/, ['лікар', 'медичн', 'госпітал']],
]

/** Міста, чий прикметник за загальним правилом не вгадати: «Лубни» – «Лубенська міська рада». */
const TOWNS: [RegExp, string][] = [
  [/крив\S* р[іо]\S*/, 'криворіз'],
  [/біл\S* церк\S*/, 'білоцерк'],
  [/жовт\S* вод\S*/, 'жовтовод'],
  [/горішн\S* плавн\S*/, 'горішньоплавн'],
  [/лубн[а-яі]*/, 'лубен'],
  [/ромн[а-яі]*/, 'ромен'],
  [/дубн[а-яі]*/, 'дубен'],
  [/ланівц[а-яі]*/, 'лановец'],
]

/** Основа міста й основа його прикметника: Кременчук – кременчуцький, Острог – острозький, Чернівці – чернівецький. */
const forms = (w: string) => [
  w,
  w.replace(/[кч]$/, 'ц').replace(/г$/, 'з').replace(/([бвгґджзклмнпрстфхчшщ])ц$/, '$1ец'),
]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Збіг лише з початку слова: «школа» не має знаходити «дошкільний». */
const startsWord = (parts: string[]) => new RegExp(`(^|[^\\p{L}\\p{N}])(${parts.map(escape).join('|')})`, 'u')

/** Заклади, у назві чи області яких є всі слова запиту; спершу заклади названого міста, далі ті, де більше цін. */
export function searchBuyers(buyers: Buyer[], query: string): Buyer[] {
  const text = TOWNS.reduce((q, [re, to]) => q.replace(re, to), fold(query).replace(/[№#"«»,]/g, ' '))
  const words = queryWords(text)
  const tests = words.map((w) => {
    // «5» має знаходити «№5», а не «№25»
    if (/^\d+$/.test(w)) return new RegExp(`(^|\\D)${w}(\\D|$)`)
    return startsWord(SAME.find(([re]) => re.test(w))?.[1] ?? forms(w))
  })
  if (!tests.length) return []
  // «полтава» – спершу заклади міста, а вже потім решта області
  const names = words.filter((w) => !/^\d+$/.test(w)).flatMap(forms).map(escape).join('|') || '$^'
  const town = new RegExp(`(^|[^\\p{L}])((${names})[\\p{L}-]* міськ|(м\\.|міста|місто) ?(${names}))`, 'u')
  const weight = ([name]: Buyer) => (town.test(fold(name)) ? 0 : 1)
  return buyers
    .filter(([name, region]) => {
      const where = fold(`${name} ${region}`)
      return tests.every((t) => t.test(where))
    })
    .sort((a, b) => weight(a) - weight(b) || b[4].length - a[4].length)
}

export type Level = 'above' | 'usual' | 'below'
export const levelOf = (price: number, p: BuyerProduct): Level => (price > p.high ? 'above' : price < p.low ? 'below' : 'usual')

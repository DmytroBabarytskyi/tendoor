import { fold } from './data'

/** Слова, без яких запит означає те саме: «школа в м. Полтава», «Решетилівська громада». */
const SERVICE = /^(в|у|і|й|та|м|с|смт|міст[оаі]|сел[оаі]|селищ[еаі]|громад[аиі]|тг|отг|мтг|обл|област[іь]|район[уі]?|р-н|імені|ім)$/

const SCHOOL = ['школ', 'шкіл', 'ліце', 'гімназ', 'колегіум', 'зош', 'нвк', 'загальної середньої', 'загальноосвітн']
const OFFICE = ['відділ', 'управлінн', 'департамент', 'служб']

/** У назвах той самий заклад зветься по-різному: школа тепер ліцей чи гімназія, садок – дошкільний заклад. */
const SAME: [RegExp, string[]][] = [
  [/^(шк[оі]л|(зош|сш|сзш|зосш|нвк|ззсо)$)/, SCHOOL],
  [/^(дит)?сад(о[кч]|и[кч]|к|$)|^(здо|днз|дну)$|^ясл/, ['садок', 'садоч', 'дошкільн', 'здо', 'днз', 'ясла']],
  [/^(лікар|больни)/, ['лікар', 'медичн', 'госпітал']],
]

/** Назви, які за загальним правилом не вгадати: чергування, назви з двох слів, російські варіанти. */
const NAMES: [RegExp, string][] = [
  [/крив\S* р[іо]\S*/, 'криворіз'],
  [/біл\S* церк\S*/, 'білоцерк'],
  [/жовт\S* вод\S*/, 'жовтовод'],
  [/горішн\S* плавн\S*/, 'горішньоплавн'],
  [/нов\S* розд\S*/, 'новорозділ'],
  [/нов\S* буг\S*/, 'новобуз'],
  [/судов\S* вишн\S*/, 'судововишн'],
  [/(^|[^\p{L}])лубн[а-яі]*/u, '$1лубен'],
  [/(^|[^\p{L}])ромн[а-яі]*/u, '$1ромен'],
  [/(^|[^\p{L}])дубн[а-яі]*/u, '$1дубен'],
  [/ланівц[а-яі]*/, 'лановец'],
  [/дунаївц[а-яі]*/, 'дунаєвец'],
  [/підгайц[а-яі]*/, 'підгаєц'],
  [/жовкв[а-яі]*/, 'жовків'],
  [/котельв[а-яі]*/, 'котелев'],
  [/золотонош[а-яі]*/, 'золотоні'],
  [/лозов[а-яі]*/, 'лозів'],
  [/кременчуг[а-я]*/, 'кременчук'],
  [/днепр[а-я]*/, 'дніпро'],
  [/одесс[а-я]*/, 'одеса'],
  [/харьков[а-я]*/, 'харків'],
  [/(^|[^\p{L}])киев[а-я]*/u, '$1київ'],
  [/николаев[а-я]*/, 'миколаїв'],
  [/запорожь[а-я]*/, 'запоріжжя'],
  [/винниц[а-я]*/, 'вінниця'],
  [/черновц[а-яы]*/, 'чернівці'],
  [/тернопол[а-яь]*/, 'тернопіль'],
  [/дитбудин/, 'дитячий будин'],
  [/дитяч\S* (?=сад)/, ''],
]

/** Латинські літери, схожі на кирилицю, трапляються в офіційних назвах: «Cумський». */
const LATIN: Record<string, string> = { a: 'а', c: 'с', e: 'е', i: 'і', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', h: 'н', b: 'в', m: 'м', t: 'т' }
const plain = (s: string) =>
  // звичайні класи літер замість \p{L}: утричі швидше, а на дешевому телефоні назви всіх закладів готуються близько секунди
  (s.includes('N') || s.includes('n') ? fold(s).replace(/(^|[^\p{L}])n(?=\s*\d)/gu, '$1 ') : fold(s))
    .replace(/[aceiopxykhbmt]/g, (c) => LATIN[c])
    .replace(/[^a-zа-яёіїєґ\d-]+/g, ' ')
    .trim()

/** Основа слова: без закінчення, але не коротша за 4 літери, інакше «Стрий» знаходив би «структуру». */
function stem(w: string): string {
  if (w.length < 4) return w
  if (w.length === 4) return w.replace(/[аеєиіїоуюя]$/, '')
  const cut = w.replace(/(ого|ому|ою|ів|[аеєиіїоуюяй]{1,2})$/, '')
  return cut.length < 4 ? w.slice(0, 4) : cut
}

/** Основа міста й основи його прикметника: Умань – уманський, Шепетівка – шепетівський, Калуш – калуський. */
function forms(w: string): string[] {
  const variants = [
    w.replace(/[кч]$/, 'ц'),
    w.replace(/г$|жж?$/, 'з'),
    w.replace(/ш$/, 'с'),
    w.replace(/ь?к$/, ''),
    w.replace(/ь$/, ''),
    w.replace(/нн$/, 'н'),
    w.replace(/їв$/, 'єв'), // «м. Києва»
    w.replace(/[ео]в$/, 'ів').replace(/єв$/, 'їв'),
    w.replace(/([бвгґджзклмнпрстфхчшщ])ц$/, '$1ец'),
  ]
  return [w, ...new Set(variants.filter((v) => v !== w && v.length > 3))]
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// без (?<!…): в iOS до 16.4 такий вираз ламає весь сайт
const START = '(?:^|[^\\p{L}\\p{N}])'
/** Скорочення – лише ціле слово, інакше «здо» знаходить «здоров’я». */
const ABBR = new Set(['здо', 'днз', 'зош', 'нвк'])
/** Збіг лише з початку слова: «школа» не має знаходити «дошкільний». */
const startsWord = (parts: string[]) => new RegExp(`${START}(${parts.map((p) => escape(p) + (ABBR.has(p) ? '(?!\\p{L})' : '')).join('|')})`, 'u')

const NOT_PLACE = [...OFFICE, ...SCHOOL, 'освіт', 'дошкільн', 'заклад']

export type Matcher = {
  /** чи є в тексті всі слова запиту */
  test: (text: string) => boolean
  /** чи названо в тексті саме це місто чи громаду, а не лише область */
  inTown: (text: string) => boolean
  /** чи місцевість із запиту є лише в назві області чи району, тобто заклад з іншої громади */
  onlyNearby: (text: string) => boolean
}

/** Пошук за назвою закладу й місцевістю; тексти готує `searchText`. Порожній запит – undefined. */
export function matcher(query: string): Matcher | undefined {
  const text = NAMES.reduce((q, [re, to]) => q.replace(re, to), plain(query))
  const words = text.split(' ').filter((w) => w && !SERVICE.test(w))
  if (!words.length) return undefined
  const office = words.some((w) => w.startsWith('освіт'))
  const places: string[] = []
  const tests = words.map((word) => {
    // «5» має знаходити «№5», а не «№25»
    if (/^\d+$/.test(word)) return new RegExp(`(?:^|\\D)${word}(?!\\d)`)
    const w = stem(word)
    const same = SAME.find(([re]) => re.test(w))?.[1] ?? (office && OFFICE.some((o) => w.startsWith(o)) ? OFFICE : undefined)
    if (same) return startsWord(same)
    // «полтавська» – це вже про область, «ліцей» і «освіта» – не місцевість
    if (!/ськ$|цьк$/.test(w) && !NOT_PLACE.some((o) => w.startsWith(o))) places.push(...forms(w))
    return startsWord(forms(w))
  })
  const names = places.map(escape).join('|')
  const town = names ? new RegExp(`${START}((${names})[\\p{L}-]* (міськ|селищн|сільськ)|(м|міста|місто|смт|с|села|селища) (${names}))`, 'u') : undefined
  const place = names ? startsWord(places) : undefined
  const around = names ? new RegExp(`${START}(${names})[\\p{L}-]* (област|обласн\\p{L}* рад|район|р-н)`, 'gu') : undefined
  return {
    test: (t) => tests.every((re) => re.test(t)),
    inTown: (t) => town?.test(t) ?? false,
    onlyNearby: (t) => Boolean(place && around && place.test(t) && !place.test(t.replace(around, ' '))),
  }
}

/** Слова запиту, які можуть бути назвою міста чи громади: без «школа», «відділ освіти» й номерів. */
export const placeWords = (query: string) =>
  plain(query)
    .split(' ')
    .filter((w) => w && !SERVICE.test(w) && !/\d/.test(w) && !NOT_PLACE.some((o) => w.startsWith(o)) && !SAME.some(([re]) => re.test(stem(w))))
    .join(' ')

export const searchText = (...parts: string[]) => plain(parts.join(' '))

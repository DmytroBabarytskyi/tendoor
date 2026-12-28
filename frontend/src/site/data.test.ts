import { describe, expect, it } from 'vitest'
import { NO_FILTERS, binOf, checkPrice, citation, explanations, findProducts, fitChart, priceNote, productHash, recordsHash, isSiteData, parseNumber, place, route, select, shareBelow, splitPack, staleDays, times, type Anomaly, type Chart, type ProductPrice, plural } from './data'

const item = (over: Partial<Anomaly>): Anomaly => ({
  id: '1', code: 'UA-1', description: 'М’ясо яловиче', entity: 'Ліцей №1', region: 'Київська область', date: '2026-12-10',
  unit: 'KGM', converted: false, vat: false, price: 300, median: 100, low: 80, high: 120, ratio: 3, quantity: 10, diff: 2000, compared: 50, cheaper: 49, category: '151', score: 90, factors: [], chart: { from: 50, to: 300, counts: [], outside: 0 }, doubts: [], variant: null, note: '', peers: [], ...over,
})
const base = { ...NO_FILTERS, sort: 'diff' } as const

describe('select', () => {
  const items = [
    item({}),
    item({ id: '2', entity: 'Лікарня', region: 'Львівська область', diff: 5000, ratio: 2, date: '2026-12-12' }),
  ]
  const ids = (f: object) => select(items, { ...base, ...f }).map((a) => a.id)

  it('фільтрує за регіоном і всіма словами запиту', () => {
    expect(ids({})).toEqual(['2', '1'])
    expect(ids({ region: 'Київська область' })).toEqual(['1'])
    expect(ids({ query: "м'ясо ліцей" })).toEqual(['1'])
    expect(ids({ query: 'хліб' })).toEqual([])
  })
  it('фільтрує за продуктом і періодом', () => {
    const more = [...items, item({ id: '3', category: '155', unit: 'LTR', date: '2026-12-13' })]
    const got = (f: object) => select(more, { ...base, ...f }, '2026-12-13').map((a) => a.id)
    expect(got({ category: '155' })).toEqual(['3'])
    expect(got({ days: 1 })).toEqual(['3'])
    expect(got({ days: 2 })).toEqual(['2', '3'])
    expect(got({ days: 60 })).toHaveLength(3)
  })
  it('сортує', () => {
    expect(ids({ sort: 'ratio' })).toEqual(['1', '2'])
    expect(ids({ sort: 'date' })).toEqual(['2', '1'])
  })
})

it('довідник шукає за всіма словами, назви з початку запиту – перші', () => {
  const products = ['Цукор', 'Сік без цукру', 'Масло вершкове', "М'ясо куряче"].map((name) => ({ name, prices: [] }))
  const names = (q: string) => findProducts(products, q).map((p) => p.name)
  expect(names('')).toHaveLength(4)
  expect(names('цук')).toEqual(['Цукор', 'Сік без цукру'])
  expect(names('вершкове масло')).toEqual(['Масло вершкове'])
  for (const q of ['м’ясо', 'мясо', 'М‘ЯСО']) expect(names(q)).toEqual(["М'ясо куряче"])
  expect(names('масла вершкового')).toEqual(['Масло вершкове'])
  expect(names('масла')).toEqual(['Масло вершкове'])
  expect(names('цукру')).toEqual(['Цукор', 'Сік без цукру'])
  const forms = ['Олія', 'Макарони', 'Сир твердий'].map((name) => ({ name, prices: [] }))
  for (const [i, q] of ['олії', 'макаронів', 'сиру твердого'].entries()) expect(findProducts(forms, q)).toEqual([forms[i]])
  expect(findProducts([{ name: 'Молоко 2,5%', prices: [] }], 'молока 2.5')).toHaveLength(1)
})

it('відрізняє зламаний файл даних', () => {
  expect(isSiteData({ anomalies: [], typical: [] })).toBe(true)
  for (const bad of [null, [], {}, { anomalies: [] }]) expect(isSiteData(bad)).toBe(false)
})

it('вік даних рахується від кінця останньої доби', () => {
  expect(staleDays('2026-12-20', new Date('2026-12-21T08:00:00+02:00'))).toBe(0)
  expect(staleDays('2026-12-15', new Date('2026-12-21T08:00:00+02:00'))).toBe(5)
})

describe('перевірка власної ціни', () => {
  const chart: Chart = { from: 10, to: 30, counts: [5, 10, 5, 1], outside: 0 }
  const v: ProductPrice = {
    unit: 'KGM', vat: false, low: 12, median: 20, high: 28, buyers: 21, chart, trend: null, shares: Array.from({ length: 21 }, (_, i) => 10 + i),
  }
  it('читає числа, як їх пишуть люди', () => {
    expect(['48,50', '1 234.5', '0,2', ',5', '7'].map(parseNumber)).toEqual([48.5, 1234.5, 0.2, 0.5, 7])
    for (const bad of ['', '0', '-5', 'сто', '1,2,3', '.', '1e5']) expect(parseNumber(bad)).toBeUndefined()
  })
  it('рахує, скільки замовників платять менше', () => {
    expect([5, 10, 20, 25.5, 30, 31].map((p) => shareBelow(v.shares, p))).toEqual([0, 0, 0.5, 0.775, 1, 1])
    expect(shareBelow(Array(21).fill(35), 35)).toBe(0)
    expect(shareBelow(Array(21).fill(35), 36)).toBe(1)
  })
  it('пояснює, де ціна серед інших', () => {
    expect([11, 20, 26, 29].map((p) => checkPrice(v, p).level)).toEqual(['below', 'usual', 'upper', 'above'])
    expect(checkPrice(v, 20)).toEqual({ level: 'usual', text: 'Менше платять приблизно 50 зі 100 замовників.' })
    expect(checkPrice(v, 45).text).toMatch(/^Майже всі/)
    expect(checkPrice(v, 9).text).toMatch(/^Майже ніхто/)
    // ціна за пачку, введена як ціна за кілограм, не «дешевша»: просимо перевірити вагу
    expect([4, 60].map((p) => checkPrice(v, p).level)).toEqual(['doubt', 'doubt'])
  })
  it('ставить ціну в правильне місце графіка', () => {
    expect([9, 10, 15, 30, 31].map((p) => binOf(chart, p))).toEqual([-1, 0, 1, 3, -1])
    expect([0, 10, 20, 99].map((p) => place(chart, p))).toEqual([0, 0, 50, 100])
  })
})

it('виділяє фасування із запиту', () => {
  expect(splitPack('масло 200 г')).toEqual({ text: 'масло', pack: { size: '200', small: true } })
  expect(splitPack('олія 0,9л')).toEqual({ text: 'олія', pack: { size: '0,9', small: false } })
  expect(splitPack('1 кг цукру')).toEqual({ text: 'цукру', pack: { size: '1', small: false } })
  for (const q of ['молоко 2,5%', 'горошок', 'масло 73 гатунок']) expect(splitPack(q)).toEqual({ text: q })
})

it('відмінює рази', () => {
  expect([1.5, 2, 2.04, 2.5, 4.96].map(times)).toEqual(['у 1,5 раза', 'у 2 рази', 'у 2 рази', 'у 2,5 раза', 'у 5 разів'])
})

it('відкриває потрібний екран за адресою', () => {
  for (const h of ['', '#', '#check', '#typical', '#%E0%A4%A']) expect(route(h)).toEqual({ view: 'check' })
  expect(route('#records')).toEqual({ view: 'records' })
  expect(route('#fix')).toEqual({ view: 'about', id: 'fix' })
  expect(route('#buyers')).toEqual({ view: 'buyers' })
  expect(route('#z=%D0%9B%7C%D0%9E')).toEqual({ view: 'buyers', buyer: 'Л|О' })
  expect(route('#full')).toEqual({ view: 'full' })
  expect(route('#0a1b-2c')).toEqual({ view: 'records', id: '0a1b-2c' })
  expect(route('#p=%D0%9C%D0%BE%D0%BB%D0%BE%D0%BA%D0%BE%202%2C5%25')).toEqual({ view: 'check', product: 'Молоко 2,5%' })
})

it('знаходить продукти за побутовими назвами', () => {
  const list = ['Куркума мелена', 'Куряче філе', 'Крупа гречана', 'Масло вершкове', 'Солодке печиво', 'Сіль кухонна'].map((name) => ({ name, prices: [] }))
  const names = (q: string) => findProducts(list, q).map((p) => p.name)
  expect([names('гречка'), names('курка'), names('солі'), names('масло 82,5%')]).toEqual([['Крупа гречана'], ['Куряче філе'], ['Сіль кухонна'], ['Масло вершкове']])
})

it('знаходить товар і за словами, які в довіднику опущено', () => {
  const list = ['Олія рафінована', 'Молоко пастеризоване, 2,5%, плівка поліетиленова', 'Борошно', 'Сир кисломолочний', 'Хек тушка'].map((name) => ({ name, prices: [] }))
  const names = (q: string) => findProducts(list, q).map((p) => p.name)
  expect([names('олія соняшникова'), names('борошно пшеничне'), names('творог'), names('хек без голови')]).toEqual([['Олія рафінована'], ['Борошно'], ['Сир кисломолочний'], ['Хек тушка']])
  // стара назва з посилання
  expect(names("Молоко коров'яче пастеризоване, 2,5%, плівка поліетиленова")).toEqual([list[1].name])
  expect(names('олія оливкова')).toEqual([])
})

it('знає відмінки коротких назв', () => {
  const list = ['Фруктові соки', 'Сік яблучний', 'Цукор-пісок', 'Рис', 'Крупа гречана', 'Сухарі панірувальні'].map((name) => ({ name, prices: [] }))
  const names = (q: string) => findProducts(list, q).map((p) => p.name)
  for (const q of ['сік', 'соку', 'соки']) expect([q, names(q)]).toEqual([q, ['Сік яблучний', 'Фруктові соки']])
  expect([names('цукру'), names('крупа рисова'), names('рису'), names('крупа гречана')]).toEqual([['Цукор-пісок'], ['Рис'], ['Рис'], ['Крупа гречана']])
})

it('розуміє ціну з одиницею й відсоток у посиланні', () => {
  expect([parseNumber('120 грн'), parseNumber('48,50₴'), parseNumber('грн')]).toEqual([120, 48.5, undefined])
  expect(route('#p=Молоко 2,5%')).toEqual({ view: 'check', product: 'Молоко 2,5%' })
})

it('фільтри переживають посилання', () => {
  expect(recordsHash(NO_FILTERS)).toBe('#records')
  const f = { query: 'сир & масло', region: 'Полтавська область', category: '155', days: 30, sort: 'date' } as const
  expect(route(recordsHash(f))).toEqual({ view: 'records', filters: f })
  expect(route('#records?days=5&sort=x&region=%')).toEqual({ view: 'records', filters: { ...NO_FILTERS, region: '%' } })
})

it('називає ймовірне пояснення різниці', () => {
  expect(explanations(item({ price: 200, ratio: 2 }))).toEqual([])
  expect(explanations(item({ price: 240, ratio: 2.4 }))).toHaveLength(1) // удвічі дорожче за верхню звичайну ціну
  expect(explanations(item({ price: 200, ratio: 2, doubts: ['general'] }))[0]).toContain('кілька товарів')
  expect(explanations(item({ ratio: 3 }))).toHaveLength(1)
  expect(explanations(item({ ratio: 3, doubts: ['pack'] }))).toHaveLength(1)
  const pasta = item({ price: 200, ratio: 2, doubts: ['average'], variant: { name: 'з твердих сортів пшениці', low: 55, high: 134 } })
  expect(explanations(pasta)).toHaveLength(2)
  expect(explanations(pasta)[0]).toContain('від 55 до 134 грн/кг')
})

it('довідка й цитата містять джерело, період і застереження', () => {
  const period = { from: '2026-10-27', to: '2026-12-25' }
  const v: ProductPrice = { unit: 'KGM', vat: false, low: 300, median: 435.5, high: 580, buyers: 413, shares: [], trend: [440, 432], chart: { from: 1, to: 2, counts: [], outside: 0 } }
  const note = priceNote({ name: 'Масло вершкове', prices: [v] }, v, period, 'https://x/#p=1', 520)
  for (const part of ['435,5 грн', 'від 300 до 580', '413', '27.10.2026', '25.12.2026', 'Наша ціна: 520', 'а не офіційна ціна', 'https://x/#p=1']) expect(note).toContain(part)
  expect(priceNote({ name: 'М', prices: [v] }, { ...v, trend: null }, period, '')).not.toMatch(/Наша ціна|Попередні/)
  const quote = citation(item({ ratio: 2 }), 'https://x/#1', new Date('2026-12-26T12:00:00'))
  for (const part of ['UA-1', '300 грн/кг без ПДВ', 'не є доказом порушення', '26.12.2026', 'https://x/#1']) expect(quote).toContain(part)
})

it('узгоджує слово з числом', () => {
  expect([1, 2, 5, 11, 12, 21, 104].map((n) => plural(n, 'ціну', 'ціни', 'цін'))).toEqual(['ціну', 'ціни', 'цін', 'цін', 'цін', 'ціну', 'ціни'])
})

it('посилання на продукт веде до тієї самої одиниці й ПДВ', () => {
  const at = productHash('Сир & масло 2,5%', { unit: 'KGM', vat: true })
  expect(route(at)).toEqual({ view: 'check', product: 'Сир & масло 2,5%', variant: 'KGM-1' })
  expect(route(productHash('Сир & масло 2,5%'))).toEqual({ view: 'check', product: 'Сир & масло 2,5%' })
})

it('довідка каже, де власна ціна серед інших', () => {
  const v: ProductPrice = {
    unit: 'KGM', vat: true, low: 12, median: 20, high: 28, buyers: 21, trend: null,
    chart: { from: 10, to: 30, counts: [], outside: 0 }, shares: Array.from({ length: 21 }, (_, i) => 10 + i),
  }
  const note = (paid: number) => priceNote({ name: 'Сир', prices: [v] }, v, { from: '2026-10-27', to: '2026-12-25' }, 'url', paid).split('\n')[2]
  expect(note(20)).toBe('Наша ціна: 20 грн/кг з ПДВ. Це в межах, у яких платить більшість замовників. Менше платять приблизно 50 зі 100 замовників.')
  expect(note(29)).toMatch(/вище за ціни, які платить більшість.*Причина/)
  expect(note(11)).toMatch(/нижче за ціни/)
  expect(note(99)).toBe('Наша ціна: 99 грн/кг з ПДВ.')
})

it('графік відкидає порожній хвіст, але не ціну, яку порівнюють', () => {
  const chart: Chart = { from: 0, to: 240, counts: [1, 5, 40, 80, 40, 20, 9, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], outside: 0 }
  expect(fitChart(chart)).toMatchObject({ from: 0, to: 90, counts: [1, 5, 40, 80, 40, 20, 9, 3, 1] })
  expect(fitChart(chart, 145).to).toBe(150)
  expect(fitChart(chart, 9999).to).toBe(240)
})

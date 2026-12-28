import { expect, it } from 'vitest'
import { buyerHash, buyerLines, findBuyer, indexBuyers, levelOf, searchBuyers, suggest, type Buyer, type Place } from './buyers'
import { route, type Anomaly } from './data'

const buyer = (name: string, region = 'Полтавська область', prices = 1): Place => [name, region, prices, '']
const buyers = [
  buyer('КЗ "ЛІЦЕЙ №5" ПОЛТАВСЬКОЇ МІСЬКОЇ РАДИ'),
  buyer('Ліцей №25 Полтавської міської ради', undefined, 3),
  buyer('Заклад дошкільної освіти «Сонечко»', 'Львівська область', 0),
  buyer('Відділ освіти Лубенської міської ради', undefined, 2),
]
const find = (all: Place[], q: string) => searchBuyers(indexBuyers(all), q)
const names = (q: string) => find(buyers, q).found.map((b) => buyers.indexOf(b))

it('шукає заклад так, як його називають люди', () => {
  expect(names('школа 5 полтава')).toEqual([0])
  expect(names('ліцей №25')).toEqual([1])
  expect(names('садочок сонечко')).toEqual([2])
  expect(names('дитсадок львів')).toEqual([2])
  expect(names('полтава')).toEqual([1, 0, 3]) // заклади міста – перші, серед них – де більше цін
  expect(names('')).toEqual([])
  expect(names('школа одеса')).toEqual([])
})

it('знаходить місто за назвою ради', () => {
  const towns = ['Криворізької', 'Білоцерківської', 'Лубенської', 'Голубнівської', 'Кременчуцької', 'Чернівецької', 'Харківської'].map((t) =>
    buyer(`Ліцей ${t} міської ради`, ''),
  )
  const hit = (q: string) => find(towns, q).found.map((b) => b[0].split(' ')[1])
  expect(['Кривий Ріг', 'біла церква', 'лубни', 'Кременчук', 'чернівці', 'харків'].flatMap(hit)).toEqual([
    'Криворізької',
    'Білоцерківської',
    'Лубенської',
    'Кременчуцької',
    'Чернівецької',
    'Харківської',
  ])
})

it('не плутає школу з дошкільним закладом', () => {
  expect(find([buyer('Заклад дошкільної освіти №5')], 'школа 5').found).toEqual([])
})

const cards = buyers.map(([name, region]): Buyer => [name, region, 5, 0, []])

it('посилання на заклад відкриває саме його', () => {
  const key = route(buyerHash(cards[0][0], cards[0][1])).buyer
  expect(findBuyer(cards, key!)).toBe(cards[0])
  expect(buyerHash(cards[0][0], cards[0][1]).length).toBeLessThan(16)
  // посилання перших днів: назва й область
  expect(findBuyer(cards, `${cards[1][0]}|${cards[1][1]}`)).toBe(cards[1])
})

it('посилання за ЄДРПОУ переживає зміну назви, а старе посилання діє далі', () => {
  const before = cards[0]
  const now: Buyer = [before[0], before[1], before[2], before[3], before[4], '12345678']
  expect(buyerHash(now[0], now[1], now[5])).toBe('#z=12345678')
  expect(findBuyer([cards[1], now], '12345678')).toBe(now)
  expect(findBuyer([cards[1], now], route(buyerHash(before[0], before[1])).buyer!)).toBe(now)
})

it('порівнює ціну з межами', () => {
  const p = { name: 'Цукор', unit: 'KGM', vat: false, low: 30, median: 35, high: 42, buyers: 9 }
  expect([29, 30, 42, 43].map((x) => levelOf(x, p))).toEqual(['below', 'usual', 'usual', 'above'])
})

it('знає, як чергуються назви міст', () => {
  const pairs = `Решетилівка Решетилівської, Шепетівка Шепетівської, Умань Уманської, Мукачево Мукачівської, Берегове Берегівської,
    Калуш Калуської, Жмеринка Жмеринської, Коростень Коростенської, Запоріжжя Запорізької, Збараж Збаразької, Вараш Вараської,
    Полонне Полонської, Боярка Боярської, Жовква Жовківської, Охтирка Охтирської, Знам'янка Знам'янської, Бершадь Бершадської,
    Дунаївці Дунаєвецької, Підгайці Підгаєцької, Котельва Котелевської, Золотоноша Золотоніської, Лозова Лозівської, Острог Острозької,
    Синельникове Синельниківської, Стрий Стрийської, Львів Львівської, Одеса Одеської, Диканька Диканської, Суми Сумської`
    .split(',')
    .map((p) => p.trim().split(' '))
  const all = pairs.map(([, name]) => buyer(`Відділ освіти ${name} міської ради`, ''))
  const missed = pairs.filter(([town], i) => !find(all, town).found.includes(all[i])).map(([town]) => town)
  expect(missed).toEqual([])
})

it('розуміє звичайні фрази', () => {
  const all = [buyer('Ліцей №5 Полтавської міської ради'), buyer('ЗДО (ясла-садок) «Казка» Полтавської міської ради'), buyer('Управління освіти Полтавської міської ради')]
  const hit = (q: string) => find(all, q).found.map((b) => all.indexOf(b))
  for (const q of ['школа в Полтаві', 'м.Полтава школа', 'школа N5 м. Полтава', 'ЗОШ 5', 'школа полтавська обл.']) expect([q, hit(q)]).toEqual([q, [0]])
  for (const q of ['садик Полтава', 'дитячий садок “Казка”', 'днз полтава']) expect([q, hit(q)]).toEqual([q, [1]])
  expect(hit('відділ освіти Полтава')).toEqual([2])
  expect(hit('в')).toEqual([])
})

it('пропонує відділ освіти того самого міста', () => {
  const index = indexBuyers([
    buyer('Відділ освіти Канівської міської ради'),
    buyer('Ліцей №1 Канівської міської ради'),
    buyer('Управління освіти Криворізької міської ради'),
    buyer('Садок «Сонечко» Львівської міської ради'),
  ])
  const canev = { office: 'відділ освіти Канів', town: 'Канів' }
  for (const q of ['дитячий садок Сонечко Канів', 'Канів садочок Сонечко', 'школа 5 м. Канів']) expect([q, suggest(index, q)]).toEqual([q, canev])
  expect(suggest(index, 'садок у Кривому Розі')).toEqual({ office: 'відділ освіти Кривому Розі', town: 'Кривому Розі' })
  // те, що вже шукали, не пропонуємо
  expect(suggest(index, 'Канів').town).toBe('')
  for (const q of ['школа 5', 'ліцей №7', 'відділ освіти']) expect(suggest(index, q)).toEqual({ office: '', town: '' })
})

it('попереджає, що знайдено заклади іншого міста', () => {
  const all = [buyer('Кременчуцький ліцей №5 Кременчуцької міської ради'), buyer('Ліцей №7 Полтавської міської ради')]
  expect(find(all, 'ліцей 5 Кременчук').elsewhere).toBe(false)
  expect(find(all.slice(0, 1), 'школа 5 Полтава').elsewhere).toBe(true)
  expect(find(all, 'школа 7 Полтава').elsewhere).toBe(false)
  expect(find(all, 'ліцей 5').elsewhere).toBe(false)
  expect(find(all, 'школа 5 полтавська область').elsewhere).toBe(false)
})

it('картка закладу не повторює ту саму ціну й попереджає про ймовірну помилку', () => {
  const p = { name: 'Макарони', unit: 'KGM', vat: false, low: 30, median: 40, high: 60, buyers: 90 }
  const record = (id: string, price: number) => ({ id, entity: 'Ліцей', region: 'О', description: 'макарони', unit: 'KGM', vat: false, price, median: 42, low: 30, high: 60, date: '2026-12-01', code: 'UA-1', ratio: price / 42, doubts: [], variant: null }) as unknown as Anomaly
  const b: Buyer = ['Ліцей', 'О', 9, 0, [[0, 130, '2026-12-01', 'UA-1', 'a'], [0, 41, '2026-12-01', 'UA-2']]]
  const lines = buyerLines(b, [p], [record('a', 130), record('twin', 130), record('other', 90), { ...record('x', 99), entity: 'Інший' }])
  expect(lines.map((l) => [l.price, l.median, l.level, l.why.length > 0, l.record])).toEqual([
    [130, 42, 'above', true, 'a'],
    [90, 42, 'above', false, 'other'],
    [41, 40, 'usual', false, undefined],
  ])
})

it('садок не плутає з охороною здоров’я', () => {
  expect(find([buyer("Департамент охорони здоров'я Київської міської ради", 'м. Київ'), buyer('ЗДО №3 Київської міської ради', 'м. Київ')], 'Київ садочок').found.map((b) => b[0])).toEqual(['ЗДО №3 Київської міської ради'])
})

it('громада району – це ще не саме місто', () => {
  const all = [buyer('Відділ освіти Згурівської селищної ради Броварського району', 'Київська область', 9)]
  expect(find(all, 'відділ освіти Бровари').elsewhere).toBe(true)
  const own = buyer('Управління освіти Броварської міської ради Броварського району', 'Київська область', 0)
  expect(find([...all, own], 'відділ освіти Бровари')).toMatchObject({ elsewhere: false, inTown: true })
  expect(find([...all, own], 'відділ освіти Бровари').found[0]).toBe(own)
})

it('заклад самого міста – перед закладами області', () => {
  const own = buyer('Вінницька початкова школа №5', 'Вінницька область', 0)
  expect(find([buyer('Жмеринський ліцей №5', 'Вінницька область', 5), own], 'школа 5 Вінниця').found[0]).toBe(own)
})

it('немає такого номера – показує інші школи міста', () => {
  const all = [buyer('Ліцей №80 Львівської міської ради', 'Львівська область'), buyer('Ліцей №1 Стрийської міської ради', 'Львівська область', 5)]
  for (const q of ['школа 1 Львів', 'школа №1 м. Львів']) expect(find(all, q)).toMatchObject({ otherNumber: true, inTown: true, found: [all[0]] })
  expect(find(all, 'школа 80 Львів').otherNumber).toBeUndefined()
  expect(find(all, 'школа 7').found).toEqual([])
  const kyiv = buyer('Ліцей «Домінанта» Дніпровського району м.Києва', 'Київська область')
  expect(find([kyiv], 'школа Київ')).toMatchObject({ found: [kyiv], inTown: true })
  expect(find(all.slice(1), 'ліцей 1 Львів').elsewhere).toBe(true)
})

import { expect, it } from 'vitest'
import { buyerHash, findBuyer, levelOf, searchBuyers, type Buyer } from './buyers'
import { route } from './data'

const buyer = (name: string, region = 'Полтавська область', prices = 1): Buyer => [name, region, 5, 0, Array.from({ length: prices }, (_, i) => [0, i + 1, '2026-12-01', 'UA-1'])]
const buyers = [
  buyer('КЗ "ЛІЦЕЙ №5" ПОЛТАВСЬКОЇ МІСЬКОЇ РАДИ'),
  buyer('Ліцей №25 Полтавської міської ради', undefined, 3),
  buyer('Заклад дошкільної освіти «Сонечко»', 'Львівська область', 0),
  buyer('Відділ освіти Лубенської міської ради', undefined, 2),
]
const names = (q: string) => searchBuyers(buyers, q).map((b) => buyers.indexOf(b))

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
  const hit = (q: string) => searchBuyers(towns, q).map((b) => b[0].split(' ')[1])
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
  expect(searchBuyers([buyer('Заклад дошкільної освіти №5')], 'школа 5')).toEqual([])
})

it('посилання на заклад відкриває саме його', () => {
  const key = route(buyerHash(buyers[0])).buyer
  expect(findBuyer(buyers, key!)).toBe(buyers[0])
})

it('порівнює ціну з межами', () => {
  const p = { name: 'Цукор', unit: 'KGM', vat: false, low: 30, median: 35, high: 42, buyers: 9 }
  expect([29, 30, 42, 43].map((x) => levelOf(x, p))).toEqual(['below', 'usual', 'usual', 'above'])
})

import { describe, expect, it } from 'vitest'
import { findProducts, isSiteData, scale, select, staleDays, type Anomaly } from './data'

const item = (over: Partial<Anomaly>): Anomaly => ({
  id: '1', code: 'UA-1', description: 'М’ясо яловиче', entity: 'Ліцей №1', region: 'Київська область', date: '2026-12-10',
  unit: 'KGM', converted: false, vat: false, price: 300, median: 100, low: 80, high: 120, ratio: 3, quantity: 10, diff: 2000, compared: 50, note: '', peers: [], ...over,
})
const base = { query: '', region: '', sort: 'diff' } as const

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
  expect(names('цукру')).toEqual(['Сік без цукру'])
  const forms = ['Олія', 'Макарони', 'Сир твердий'].map((name) => ({ name, prices: [] }))
  for (const [i, q] of ['олії', 'макаронів', 'сиру твердого'].entries()) expect(findProducts(forms, q)).toEqual([forms[i]])
  expect(findProducts([{ name: 'Молоко 2,5%', prices: [] }], 'молока 2.5')).toHaveLength(1)
})

it('відрізняє зламаний файл даних', () => {
  expect(isSiteData({ anomalies: [], typical: [] })).toBe(true)
  for (const bad of [null, [], {}, { anomalies: [] }]) expect(isSiteData(bad)).toBe(false)
})

it('шкала вміщує діапазон і ціну, зберігаючи порядок', () => {
  const pos = scale(item({}))
  const all = [80, 100, 120, 300].map(pos)
  expect(all).toEqual([...all].sort((a, b) => a - b))
  expect(all[0]).toBeGreaterThan(0)
  expect(all[3]).toBeLessThan(100)
  expect(scale(item({ low: 5, high: 5, median: 5, price: 5 }))(5)).toBeCloseTo(50)
})

it('вік даних рахується від кінця останньої доби', () => {
  expect(staleDays('2026-12-20', new Date('2026-12-21T08:00:00+02:00'))).toBe(0)
  expect(staleDays('2026-12-15', new Date('2026-12-21T08:00:00+02:00'))).toBe(5)
})

import { describe, expect, it } from 'vitest'
import { scale, select, staleDays, type Anomaly } from './data'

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

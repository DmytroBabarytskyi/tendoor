import { describe, expect, it } from 'vitest'
import { analysisHash, dayOf, keyOf, medianOf, pickRows, pointLines, readChoice, type ChartData, type ChartProduct } from './analysis'
import { route, type Anomaly } from './data'

const butter: ChartProduct = {
  name: 'Масло 72,5% & сіль', unit: 'KGM', vat: false, category: '155', low: 300, median: 400, high: 500, buyers: 9,
  points: [
    [0, 400, 10, 0, 0],
    [55, 420, 5, 1, 0],
    [59, 900, 2, 0, 1],
    [59, 800, 2, 0, 1, 'id-1'],
    [59, 40_000, 1, 0, 1],
  ],
}
const data: ChartData = { start: '2026-10-28', regions: ['Київська область', 'Одеська область'], products: [butter], overview: { days: Array(60).fill(1), regions: [], categories: [] } }

describe('аналіз', () => {
  it('зберігає вибір в адресі', () => {
    const choice = { product: keyOf(butter), category: '155', region: 'Одеська область', days: 30, axis: 'date' } as const
    const at = route(analysisHash(choice))
    expect(at.view).toBe('analysis')
    expect(readChoice(at.query ?? '')).toEqual(choice)
    expect(analysisHash(readChoice(''))).toBe('#analysis')
    expect(readChoice(route('#analysis').query ?? '').product).toBe('')
  })

  it('відбирає за областю й періодом і відкидає ціни з помилкою в одиниці', () => {
    expect(pickRows(data, butter, { region: '', days: 0 })).toMatchObject({ far: 1, median: 800 })
    expect(pickRows(data, butter, { region: 'Київська область', days: 7 }).rows).toHaveLength(2)
    expect(pickRows(data, butter, { region: 'Одеська область', days: 7 }).rows).toHaveLength(1)
    // область, якої вже немає в даних, не повинна показати всю Україну
    expect(pickRows(data, butter, { region: 'Невідома', days: 0 }).rows).toHaveLength(0)
  })

  it('називає заклад лише для звіреного запису', () => {
    expect(pointLines(butter.points[2], butter, data).join()).toContain('заклад не названо')
    expect(pointLines(butter.points[3], butter, data, { entity: 'Ліцей', ratio: 2, doubts: ['average'], variant: null, unit: 'KGM' } as unknown as Anomaly)).toEqual(
      expect.arrayContaining(['Ліцей', 'Є імовірне пояснення різниці']),
    )
    expect(pointLines(butter.points[0], butter, data)).toContain('як звичайна')
  })

  it('рахує медіану й дати', () => {
    expect(medianOf([3, 1, 2, 10])).toBe(2.5)
    expect(medianOf([])).toBeUndefined()
    expect(dayOf('2026-10-28', 4)).toBe('2026-11-01')
  })
})

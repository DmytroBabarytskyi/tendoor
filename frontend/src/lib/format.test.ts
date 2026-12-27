import { expect, it } from 'vitest'
import { date, dateTime, int, isoDay, money, shortDate } from './format'

it('записує числа так само, як вбудоване українське форматування', () => {
  const values = [0, 0.005, 0.1, 1.005, 12.345, 435.5, 999.995, 1000, 9999.99, 10_000, 123_456.7, 1_234_567.891, -0.001, -5.5, -1234.56]
  for (const v of values) {
    expect(money(v)).toBe(v.toLocaleString('uk-UA', { maximumFractionDigits: 2 }).replace(/^-0$/, '0'))
    expect(int(v)).toBe(Math.round(v).toLocaleString('uk-UA').replace(/^-0$/, '0'))
  }
  expect([money(null), int(undefined)]).toEqual(['—', '—'])
})

it('читає дату без часу як місцеву добу', () => {
  expect([date('2026-12-05'), shortDate('2026-01-31')]).toEqual(['05.12.2026', '31.01.26'])
  expect(dateTime(new Date(2026, 0, 2, 3, 4))).toBe('02.01.2026 03:04')
  expect(isoDay(new Date(2026, 8, 9))).toBe('2026-09-09')
})

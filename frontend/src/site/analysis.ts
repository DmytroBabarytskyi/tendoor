import type { ChartOption } from '@/components/Chart'
import { date, int, money, unitShort } from '@/lib/format'
import { chartColors } from '@/pages/analysis/charts'
import { explanations, type Anomaly } from './data'

/** [доба від start, ціна, обсяг, номер області, чи незвична, номер показаного запису] */
export type Row = [day: number, price: number, quantity: number | null, region: number, unusual: 0 | 1, id?: string]
export type ChartProduct = {
  name: string
  unit: string
  vat: boolean
  /** перші три цифри коду ДК 021 */
  category: string
  low: number
  median: number
  high: number
  buyers: number
  points: Row[]
}
export type ChartData = {
  start: string
  regions: string[]
  products: ChartProduct[]
  overview: { days: number[]; regions: [string, number][]; categories: [string, number][] }
}

export const isChartData = (d: unknown): d is ChartData =>
  typeof d === 'object' && d !== null && Array.isArray((d as ChartData).products) && Array.isArray((d as ChartData).overview?.days)

export type Choice = { product: string; category: string; region: string; days: number; axis: 'volume' | 'date' }

/** Назва в посиланні може повторюватися для різних одиниць і ПДВ, тож ключ містить усе. */
export const keyOf = (p: Pick<ChartProduct, 'name' | 'unit' | 'vat'>) => `${p.name}|${p.unit}|${p.vat ? 1 : 0}`

export function analysisHash(c: Partial<Choice>): string {
  const q = new URLSearchParams()
  if (c.product) q.set('p', c.product)
  if (c.category) q.set('cat', c.category)
  if (c.region) q.set('region', c.region)
  if (c.days) q.set('days', String(c.days))
  if (c.axis === 'date') q.set('x', 'date')
  return String(q) ? `#analysis?${q}` : '#analysis'
}

/** regions – області, які є в даних: невідому відкидаємо, інакше список показував би «Уся Україна». */
export function readChoice(query: string, regions: string[]): Choice {
  const q = new URLSearchParams(query)
  const region = q.get('region') ?? ''
  return {
    product: q.get('p') ?? '',
    category: q.get('cat') ?? '',
    region: regions.includes(region) ? region : '',
    days: [7, 30].find((d) => String(d) === q.get('days')) ?? 0,
    axis: q.get('x') === 'date' ? 'date' : 'volume',
  }
}

/** Дата доби за її номером. */
export const dayOf = (start: string, index: number) => new Date(Date.parse(start) + index * 86_400_000).toISOString().slice(0, 10)

/** Ціни, які відрізняються сильніше, на графік не наносимо: вони стиснули б решту в лінію. */
export const FAR = 5

export function medianOf(prices: number[]): number | undefined {
  if (!prices.length) return undefined
  const s = [...prices].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export function pickRows(data: ChartData, p: ChartProduct, c: Pick<Choice, 'region' | 'days'>, records: Map<string, unknown>) {
  const region = c.region ? data.regions.indexOf(c.region) : null
  const since = c.days ? data.overview.days.length - c.days : 0
  const all = p.points.filter((r) => r[0] >= since && (region === null || r[3] === region))
  const rows = all
    .filter((r) => r[1] <= p.median * FAR && r[1] >= p.median / FAR)
    // файли могли завантажитися до й після оновлення сайту: звірений запис – лише той, який можна відкрити
    .map((r): Row => (r[5] && !records.has(r[5]) ? [r[0], r[1], r[2], r[3], r[4]] : r))
  return { rows, far: all.length - rows.length, median: medianOf(all.map((r) => r[1])) }
}

/** Край осі, на якому видно й звичайні ціни: сама бібліотека зважає лише на точки. */
export function edge(shown: number, usual: number, side: 'min' | 'max'): number | null {
  if (side === 'min' ? shown <= usual : shown >= usual) return null
  const step = 10 ** (Math.floor(Math.log10(usual)) - 1)
  return side === 'min' ? Math.floor(usual / step) * step : Math.ceil(usual / step) * step
}

const NAMES = { usual: 'Закупівля', unusual: 'Незвична ціна', checked: 'Звірено з договором' }

/** Підказку складаємо з вузлів, а не з HTML: описи закупівель пишуть сторонні люди. */
function tip(lines: string[]) {
  const box = document.createElement('div')
  lines.forEach((line, i) => {
    const row = document.createElement(i ? 'div' : 'b')
    row.textContent = line
    if (!i) row.style.display = 'block'
    box.append(row)
  })
  box.style.maxWidth = '16rem'
  box.style.whiteSpace = 'normal'
  return box
}

export function pointLines(r: Row, p: ChartProduct, data: Pick<ChartData, 'start' | 'regions'>, record?: Anomaly): string[] {
  const unit = unitShort(p.unit)
  const diff = Math.round((r[1] / p.median - 1) * 100)
  return [
    `${money(r[1])} грн/${unit}`,
    diff ? `${diff > 0 ? 'вище' : 'нижче'} за звичайну на ${Math.abs(diff)} %` : 'як звичайна',
    `${r[2] ? `${money(r[2])} ${unit}, ` : ''}${date(dayOf(data.start, r[0]))}`,
    ...(r[3] >= 0 ? [data.regions[r[3]]] : []),
    ...(record ? [record.entity, ...(explanations(record).length ? ['Є імовірне пояснення різниці'] : []), 'Натисніть, щоб відкрити запис'] : r[4] ? ['З договором не звірено, тому заклад не названо'] : []),
  ]
}

function look() {
  const c = chartColors()
  return {
    c,
    tooltip: { confine: true, backgroundColor: c.surface, borderColor: c.grid, textStyle: { color: c.text } },
    line: { axisLine: { lineStyle: { color: c.grid } }, splitLine: { lineStyle: { color: c.grid } }, nameTextStyle: { color: c.text } },
  }
}

export function scatterOption(rows: Row[], p: ChartProduct, axis: Choice['axis'], data: ChartData, records: Map<string, Anomaly>): ChartOption {
  const { c, tooltip, line } = look()
  const unit = unitShort(p.unit)
  const byDate = axis === 'date'
  const label = (v: number) => ({ color: c.axis, formatter: (x: number) => (v ? date(new Date(x)).slice(0, 5) : money(x)) })
  const shown = byDate ? rows : rows.filter((r) => r[2])
  const make = (kind: keyof typeof NAMES, part: Row[]) => ({
    name: NAMES[kind],
    type: 'scatter',
    symbol: kind === 'usual' ? 'circle' : 'triangle',
    symbolSize: { usual: 7, unusual: 10, checked: 15 }[kind],
    cursor: kind === 'checked' ? 'pointer' : 'default',
    itemStyle:
      kind === 'unusual'
        ? { color: c.surface, borderColor: c.anomaly, borderWidth: 1.5 }
        : { color: kind === 'usual' ? c.normal : c.anomaly, opacity: kind === 'usual' ? 0.5 : 1, borderColor: c.surface, borderWidth: 1 },
    z: { usual: 2, unusual: 3, checked: 4 }[kind],
    data: part.map((r) => ({ value: [byDate ? Date.parse(dayOf(data.start, r[0])) : r[2], r[1]], row: r })),
    ...(kind === 'usual' && {
      markArea: { silent: true, itemStyle: { color: c.normal, opacity: 0.09 }, data: [[{ yAxis: p.low }, { yAxis: p.high }]] },
      markLine: {
        silent: true,
        symbol: 'none',
        lineStyle: { color: c.axis, type: 'dashed', width: 1 },
        label: { formatter: `звичайна ${money(p.median)}`, color: c.text, backgroundColor: c.surface, padding: [2, 4], position: 'insideEndTop' },
        data: [{ yAxis: p.median }],
      },
    }),
  })
  return {
    animation: false,
    textStyle: { fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { left: 56, right: 16, top: 56, bottom: 48 },
    legend: { top: 0, left: 0, textStyle: { color: c.text } },
    tooltip: { ...tooltip, trigger: 'item', formatter: ({ data: d }: { data: { row: Row } }) => tip(pointLines(d.row, p, data, records.get(d.row[5] ?? ''))) },
    xAxis: {
      type: byDate ? 'time' : 'log',
      name: byDate ? 'Дата' : `Обсяг закупівлі, ${unit}`,
      nameLocation: 'middle',
      nameGap: 30,
      ...line,
      splitLine: { show: false },
      axisLabel: { ...label(byDate ? 1 : 0), hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      scale: true,
      min: (v: { min: number }) => edge(v.min, p.low, 'min'),
      max: (v: { max: number }) => edge(v.max, p.high, 'max'),
      ...line,
      axisLabel: label(0),
    },
    series: [
      make('usual', shown.filter((r) => !r[4] && !r[5])),
      make('unusual', shown.filter((r) => r[4] && !r[5])),
      make('checked', shown.filter((r) => r[5])),
    ],
  }
}

export function daysOption(data: ChartData): ChartOption {
  const { c, tooltip, line } = look()
  return {
    animation: false,
    textStyle: { fontFamily: getComputedStyle(document.body).fontFamily },
    grid: { left: 48, right: 8, top: 12, bottom: 28 },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      formatter: ([d]: { dataIndex: number; value: number }[]) => tip([`Закупівель: ${int(d.value)}`, date(dayOf(data.start, d.dataIndex))]),
    },
    xAxis: { type: 'category', data: data.overview.days.map((_, i) => date(dayOf(data.start, i)).slice(0, 5)), ...line, axisLabel: { color: c.axis, hideOverlap: true } },
    yAxis: { type: 'value', ...line, axisLabel: { color: c.axis, formatter: (v: number) => int(v) } },
    series: [{ type: 'bar', data: data.overview.days, itemStyle: { color: c.normal, borderRadius: [2, 2, 0, 0] } }],
  }
}

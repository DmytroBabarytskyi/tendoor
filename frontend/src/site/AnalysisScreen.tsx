import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import Chart from '@/components/Chart'
import { date, int, money, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useTheme } from '@/theme/context'
import { FAR, NAMES, analysisHash, dayOf, daysOption, isChartData, keyOf, pickRows, readChoice, scatterOption, type ChartData, type Choice, type Row } from './analysis'
import { CATEGORIES, explanations, plural, type SiteData } from './data'
import { useFile } from './load'
import { LoadFailed } from './LoadFailed'

const selectClass =
  'h-11 w-full min-w-0 rounded-md border border-foreground/50 bg-card px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm'
const link = 'text-primary underline underline-offset-4'
const OTHER = '150' // розділ без уточнення: замовник указав лише «продукти харчування»
const category = (c: string) => CATEGORIES[c] ?? (c === OTHER ? 'Продукти без уточнення' : `ДК ${c}`)

/** Живий графік замість знімка екрана повної версії: пораховано наперед, тож сервер не потрібен. */
export default function Analysis({ data, query }: { data: SiteData; query: string }) {
  const { data: charts, failed } = useFile('./charts.json', isChartData)

  return (
    <>
      {failed && (
        <div className="mt-6">
          <LoadFailed />
        </div>
      )}
      {!charts && !failed && (
        <p className="py-6 text-muted-foreground" role="status">
          Завантаження…
        </p>
      )}
      {charts && (
        <>
          <Explorer data={data} charts={charts} initial={readChoice(query, charts.regions)} />
          <Overview charts={charts} />
        </>
      )}
    </>
  )
}

const Mark = ({ name, children }: { name: string; children: ReactNode }) => (
  <li className="flex items-center gap-1.5">
    <svg viewBox="0 0 12 12" className="size-3" aria-hidden>
      {children}
    </svg>
    {name}
  </li>
)

const Legend = () => (
  <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
    <Mark name={NAMES.usual}>
      <circle cx="6" cy="6" r="4.5" className="fill-(--chart-normal) opacity-50" />
    </Mark>
    <Mark name={NAMES.unusual}>
      <path d="M6 1.8 10.8 10.2H1.2Z" className="fill-card stroke-(--chart-anomaly)" strokeWidth="1.5" />
    </Mark>
    <Mark name={NAMES.checked}>
      <path d="M6 1 11.5 10.8H.5Z" className="fill-(--chart-anomaly)" />
    </Mark>
  </ul>
)

function Explorer({ data, charts, initial }: { data: SiteData; charts: ChartData; initial: Choice }) {
  const { resolved } = useTheme()
  const [choice, setChoice] = useState(initial)
  useEffect(() => {
    history.replaceState(history.state, '', analysisHash(choice))
  }, [choice])
  const update = (part: Partial<Choice>) => setChoice((c) => ({ ...c, ...part }))

  const records = useMemo(() => new Map(data.anomalies.map((a) => [a.id, a])), [data])
  const categories = useMemo(() => [...new Set(charts.products.map((p) => p.category))].sort(), [charts])
  const regions = useMemo(() => [...charts.regions].sort((a, b) => a.localeCompare(b, 'uk')), [charts]) // копія: точки посилаються на область за номером
  const products = useMemo(() => {
    const some = charts.products.filter((p) => !choice.category || p.category === choice.category)
    return some.length ? some : charts.products
  }, [charts, choice.category])
  // з довідника приходить лише назва: беремо її найпоширеніший варіант
  const asked = products.find((p) => keyOf(p) === choice.product) ?? products.find((p) => p.name === choice.product)
  const product = asked ?? products[0]
  const names = useMemo(() => [...products].sort((a, b) => a.name.localeCompare(b.name, 'uk')), [products])
  const { rows, far, median } = useMemo(() => pickRows(charts, product, choice, records), [charts, product, choice, records])
  const option = useMemo(
    () => scatterOption(rows, product, choice.axis, charts, records),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- кольори графіка беруться з теми
    [rows, product, choice.axis, charts, records, resolved],
  )
  const open = useCallback((d: unknown) => {
    const id = (d as { row?: Row } | undefined)?.row?.[5]
    if (id) location.hash = id
  }, [])

  const unit = unitShort(product.unit)
  const total = rows.length + far
  const unusual = rows.filter((r) => r[4] || r[5]).length
  const checked = rows.flatMap((r) => records.get(r[5] ?? '') ?? [])
  const narrowed = Boolean(choice.region || choice.days)

  return (
    <section>
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-[14rem_minmax(0,1fr)_14rem_11rem]">
        <select aria-label="Категорія" value={choice.category} onChange={(e) => update({ category: e.target.value, product: '' })} className={cn(selectClass, 'max-sm:col-span-2')}>
          <option value="">Усі категорії</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {category(c)}
            </option>
          ))}
        </select>
        <select aria-label="Продукт" value={keyOf(product)} onChange={(e) => update({ product: e.target.value })} className={cn(selectClass, 'max-sm:col-span-2')}>
          {names.map((p) => (
            <option key={keyOf(p)} value={keyOf(p)}>
              {p.name}, грн/{unitShort(p.unit)} {p.vat ? 'з ПДВ' : 'без ПДВ'} ({p.points.length})
            </option>
          ))}
        </select>
        <select aria-label="Область" value={choice.region} onChange={(e) => update({ region: e.target.value })} className={selectClass}>
          <option value="">Уся Україна</option>
          {regions.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select aria-label="Період" value={choice.days} onChange={(e) => update({ days: Number(e.target.value) })} className={selectClass}>
          <option value={0}>За весь період</option>
          <option value={30}>За 30 днів</option>
          <option value={7}>За тиждень</option>
        </select>
      </div>

      {choice.product && !asked && (
        <p className="mt-4 rounded-lg border border-warning bg-card px-4 py-3 text-sm" role="status">
          Продукту «{choice.product.split('|')[0]}» у нових даних уже немає, тому показано інший.
        </p>
      )}
      <div className="mt-4 rounded-xl border bg-card p-3 sm:p-5">
        <h2 className="text-lg font-semibold break-words">{product.name}</h2>
        <p className="mt-1 text-sm text-muted-foreground tabular">
          Звичайна ціна {money(product.median)} грн/{unit} {product.vat ? 'з ПДВ' : 'без ПДВ'}, більшість платить від {money(product.low)} до {money(product.high)} грн.
          {narrowed && median !== undefined && ` Медіана вибраних закупівель: ${money(median)} грн.`}
        </p>
        <div className="mt-3 inline-flex rounded-lg border p-1" role="group" aria-label="Горизонтальна вісь">
          {(['volume', 'date'] as const).map((axis) => (
            <button
              key={axis}
              type="button"
              aria-pressed={choice.axis === axis}
              onClick={() => update({ axis })}
              className={cn(
                'min-h-10 cursor-pointer rounded-md px-3.5 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                choice.axis === axis ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {axis === 'volume' ? 'За обсягом' : 'За датою'}
            </button>
          ))}
        </div>
        <div className="mt-4">
          {rows.length > 0 && (
            <div className="space-y-3 text-xs text-muted-foreground">
              <Legend />
              <p>Ціна, грн/{unit}</p>
            </div>
          )}
          {rows.length ? (
            <Chart
              option={option}
              height={420}
              onPick={open}
              label={`${product.name}: ${rows.length} закупівель, звичайна ціна ${money(product.median)} грн/${unit}, незвичних цін: ${unusual}`}
            />
          ) : (
            <p className="py-16 text-center text-muted-foreground">За цей період тут таких закупівель немає. Оберіть довший період або всю Україну.</p>
          )}
        </div>
        {checked.length > 0 && <p className="mt-3 text-sm">Натисніть зафарбований трикутник, щоб відкрити запис.</p>}
        <p className="mt-2 text-sm text-muted-foreground tabular" role="status">
          {int(total)} {plural(total, 'закупівля', 'закупівлі', 'закупівель')}, незвичних цін: {int(unusual)}.
          {far > 0 && ` Ще ${int(far)} не показано: ціна відрізняється більш ніж у ${FAR} разів, найімовірніше через помилку в одиниці виміру.`}
        </p>
      </div>

      {checked.length > 0 && (
        <details key={keyOf(product)} className="mt-6" open={checked.length <= 5 || undefined}>
          <summary className="flex min-h-11 cursor-pointer items-center text-lg font-semibold">Звірено з договором: {checked.length}</summary>
          <ul className="mt-2 overflow-hidden rounded-xl border bg-card">
            {checked.map((a) => (
              <li key={a.id} className="border-b last:border-b-0">
                <a href={`#${a.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-accent/40">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium break-words">{a.entity}</span>
                    <span className="block text-sm text-muted-foreground">
                      {a.region}, {date(a.date)}
                      {explanations(a).length > 0 && '. Є імовірне пояснення різниці'}
                    </span>
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular">
                    <span className="font-semibold text-foreground">{money(a.price)}</span> грн/{unit}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      <details className="mt-6">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-primary">Як читати графік</summary>
        <div className="max-w-2xl space-y-2 text-muted-foreground">
          <p>Пунктир – звичайна ціна, світла смуга – межі, у яких платить більшість замовників. Великі обсяги праворуч: оптом часто дешевше.</p>
          <p>
            Трикутник – ціна поза цими межами, яку модель вважає незвичною, вищою чи нижчою. Зафарбований звірено з договором: ціна в чинному договорі в Prozorro та сама. Його можна натиснути. Решту не звірено: там можуть бути помилки в даних, тому закладів не названо.
          </p>
          <p>
            Незвична ціна не є доказом порушення. <a className={link} href="#about">Як ми рахуємо</a>
          </p>
        </div>
      </details>
    </section>
  )
}

function Bars({ title, rows }: { title: string; rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]))
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-3 space-y-2.5">
        {rows.map(([name, n]) => (
          <li key={name}>
            <div className="flex justify-between gap-3 text-sm">
              <span>{name}</span>
              <span className="text-muted-foreground tabular">{int(n)}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary/80" style={{ width: `${(100 * n) / max}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

const TOP = 10

function Overview({ charts }: { charts: ChartData }) {
  const { resolved } = useTheme()
  const [all, setAll] = useState(false)
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- кольори графіка беруться з теми
  const option = useMemo(() => daysOption(charts), [charts, resolved])
  const { days, regions, categories } = charts.overview
  const total = days.reduce((a, b) => a + b, 0)
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-semibold">Огляд закупівель</h2>
      <p className="mt-1.5 text-muted-foreground tabular">
        {int(total)} {plural(total, 'закупівля', 'закупівлі', 'закупівель')} продуктів, завершених з {date(charts.start)} до {date(dayOf(charts.start, days.length - 1))}.
      </p>
      <h3 className="mt-5 font-semibold">Закупівлі за днями</h3>
      <div className="mt-2">
        <Chart option={option} height={200} label={`Закупівлі за днями: від ${int(Math.min(...days))} до ${int(Math.max(...days))} на добу`} />
      </div>
      <div className="mt-8 grid gap-x-10 gap-y-8 md:grid-cols-2">
        <div>
          <Bars title="Закупівлі за областями" rows={all ? regions : regions.slice(0, TOP)} />
          {!all && regions.length > TOP && (
            <button type="button" onClick={() => setAll(true)} className={cn(link, 'mt-2 inline-flex min-h-11 cursor-pointer items-center font-medium')}>
              Показати всі області
            </button>
          )}
        </div>
        <Bars title="Товари за категоріями" rows={categories.map(([c, n]) => [category(c), n])} />
      </div>
    </section>
  )
}

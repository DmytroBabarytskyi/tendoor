import { ArrowLeft, ChevronRight, ExternalLink, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { date, int, money, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { buyerHash, findBuyer, isBuyerData, levelOf, searchBuyers, type Buyer, type BuyerData, type Level } from './buyers'
import { prozorroUrl, times, type Anomaly } from './data'

const PAGE = 20
const link = 'text-primary underline-offset-4 hover:underline'

/** Усі порівнювані ціни одного закладу. Дані великі, тож завантажуються лише тут. */
export default function BuyerPrices({ anomalies, days, selected }: { anomalies: Anomaly[]; days: number; selected?: string }) {
  const [data, setData] = useState<BuyerData | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)

  useEffect(() => {
    fetch('./buyers.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => (isBuyerData(d) ? setData(d) : Promise.reject(new Error('buyers.json'))))
      .catch(() => setFailed(true))
  }, [])

  const ready = query.trim().length > 1
  const found = useMemo(() => (data && ready ? searchBuyers(data.buyers, query) : []), [data, query, ready])
  const buyer = selected && data ? findBuyer(data.buyers, selected) : undefined

  if (failed) return <p className="rounded-lg border bg-card p-6">Не вдалося завантажити дані. Оновіть сторінку трохи пізніше.</p>
  if (selected && !data)
    return (
      <p className="p-6 text-muted-foreground" role="status">
        Завантаження…
      </p>
    )
  if (buyer && data) return <Card buyer={buyer} data={data} days={days} anomalies={anomalies} />

  return (
    <>
      <h1 className="text-3xl leading-tight font-semibold text-balance sm:text-4xl">Скільки платить ваш заклад?</h1>
      <p className="mt-2 text-muted-foreground sm:text-lg">Знайдіть школу, садочок чи лікарню й порівняйте їхні ціни на продукти зі звичайними.</p>
      <label className="relative mt-5 block">
        <span className="sr-only">Назва закладу й місто</span>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(PAGE)
          }}
          placeholder="Наприклад, ліцей Полтава"
          className="h-14 border-foreground/50 bg-card pl-12 text-lg md:text-lg"
        />
      </label>
      {selected && <p className="mt-4 text-sm">За останні {days} днів закупівель цього закладу немає. Пошукайте інший.</p>}
      <p className="mt-3 text-sm text-muted-foreground" role="status">
        {!ready ? 'Продукти для школи чи садочка часто купує відділ освіти громади. Не знайшли заклад – шукайте відділ освіти.' : !data ? 'Завантаження…' : `Знайдено: ${int(found.length)}`}
      </p>
      {ready && data && found.length === 0 && (
        <div className="mt-3 space-y-3 rounded-xl border bg-card p-6">
          <p className="font-medium">Такого закладу в даних за {days} днів немає.</p>
          <p className="text-muted-foreground">
            Продукти для нього може купувати відділ освіти громади. Спробуйте «відділ освіти» і назву міста чи громади або лише назву міста.
            Військових, рятувальників і лікарні прифронтових областей ми не показуємо.
          </p>
        </div>
      )}
      {found.length > 0 && (
        <ul className="mt-3 overflow-hidden rounded-xl border bg-card">
          {found.slice(0, limit).map((b) => (
            <li key={b[0] + b[1]} className="border-b last:border-b-0">
              <a href={buyerHash(b)} className="flex min-h-14 items-center gap-3 px-4 py-3 outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-3 font-medium break-words">{b[0]}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground tabular">
                    {b[1] && `${b[1]}. `}
                    {b[4].length ? `Цін для порівняння: ${b[4].length}` : 'Порівняти поки нічого'}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {found.length > limit && (
        <Button variant="outline" className="mt-4 h-11 w-full" onClick={() => setLimit(limit + PAGE)}>
          Показати ще
        </Button>
      )}
    </>
  )
}

type Line = { key: string; name: string; unit: string; vat: boolean; price: number; median: number; low: number; high: number; date: string; code: string; record?: string; level: Level }

const ORDER: Record<Level, number> = { above: 0, usual: 1, below: 2 }

function Card({ buyer, data, days, anomalies }: { buyer: Buyer; data: BuyerData; days: number; anomalies: Anomaly[] }) {
  const [name, region, total, hidden, prices] = buyer
  const lines = useMemo(() => {
    const own: Line[] = prices.map(([i, price, day, code, record]) => {
      const p = data.products[i]
      return { ...p, key: `${i}-${price}`, price, date: day, code, record, level: levelOf(price, p) }
    })
    const known = new Set(prices.map((p) => p[4]))
    // решта записів закладу зі списку вищих цін, щоб обидва екрани показували те саме
    const rest = anomalies
      .filter((a) => a.entity === name && a.region === region && !known.has(a.id))
      .map((a): Line => ({ ...a, key: a.id, name: a.description, record: a.id, level: 'above' }))
    return [...own, ...rest].sort((a, b) => ORDER[a.level] - ORDER[b.level] || b.price / b.median - a.price / a.median)
  }, [prices, data, anomalies, name, region])
  const count = (level: Level) => lines.filter((l) => l.level === level).length

  return (
    <>
      <a href="#buyers" className="-ml-1 inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft className="size-4" /> Інший заклад
      </a>
      <h1 className="mt-1 text-xl font-semibold break-words sm:text-2xl">{name}</h1>
      {region && <p className="mt-1 text-muted-foreground">{region}</p>}

      {lines.length > 0 ? (
        <>
          <h2 className="mt-5 font-medium">Ціни закладу порівняно з іншими</h2>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-center sm:gap-3">
            {([['usual', 'звичайних'], ['above', 'вищих'], ['below', 'нижчих']] as const).map(([level, title]) => (
              <div key={level} className="flex flex-col-reverse rounded-xl border bg-card px-2 py-3">
                <dt className="text-sm text-muted-foreground">{title}</dt>
                <dd className={cn('text-2xl font-semibold tabular', level === 'above' && count(level) > 0 && 'text-primary')}>{count(level)}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-4 overflow-hidden rounded-xl border bg-card">
            {lines.map((l) => (
              <Row key={l.key} l={l} />
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-5 rounded-xl border bg-card p-6">Порівняти поки нічого: таких самих товарів надто мало в інших замовників або їхні описи надто загальні.</p>
      )}
      <div className="mt-4 space-y-2 text-sm text-muted-foreground">
        {hidden > 0 && <p>Ще {int(hidden)} цін не показуємо: вони дуже відрізняються від звичайних, і без звірки з договором це може бути помилка в даних.</p>}
        <p>
          Усього товарів у закупівлях за {days} днів: {int(total)}. Порівнюємо лише ті, які з таким самим описом купують щонайменше 8 замовників.
        </p>
        <p>Вища ціна не є доказом порушення: ми не знаємо про якість, фасування й доставку. Перш ніж робити висновки, перегляньте документи в Prozorro.</p>
      </div>
    </>
  )
}

function Row({ l }: { l: Line }) {
  const unit = unitShort(l.unit)
  const ratio = l.price / l.median
  const usual = `звичайні ${money(l.median)} грн`
  return (
    <li className="border-b px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <span className="min-w-0 font-medium break-words">{l.name}</span>
        <span className="tabular">
          <span className="text-lg font-semibold">{money(l.price)}</span> грн/{unit}
        </span>
      </div>
      <p className={cn('text-sm tabular', l.level === 'above' ? 'font-medium text-primary' : 'text-muted-foreground')}>
        {l.level === 'above' && (ratio >= 1.1 ? `${times(ratio)} вище за ${usual}` : `трохи вище за ${usual}`)}
        {l.level === 'below' && `нижче за ${usual}`}
        {l.level === 'usual' && `звичайна ціна: більшість платить від ${money(l.low)} до ${money(l.high)} грн`}
      </p>
      <p className="flex flex-wrap items-center gap-x-5 text-sm text-muted-foreground tabular">
        <span>
          {date(l.date)}, {l.vat ? 'з ПДВ' : 'без ПДВ'}
        </span>
        <a href={prozorroUrl(l.code)} target="_blank" rel="noreferrer" className={cn(link, 'inline-flex min-h-9 items-center gap-1')}>
          Prozorro <ExternalLink className="size-3.5" />
        </a>
        {l.record && (
          <a href={`#${encodeURIComponent(l.record)}`} className={cn(link, 'inline-flex min-h-9 items-center')}>
            Докладніше
          </a>
        )}
      </p>
    </li>
  )
}

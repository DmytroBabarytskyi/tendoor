import { ArrowLeft, Check, ChevronRight, ExternalLink, Mail, Search, Share2 } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { date, int, money, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { buyerHash, buyerLines, findBuyer, indexBuyers, isBuyerData, isPlaces, searchBuyers, suggest, type Buyer, type BuyerData, type Level, type Line } from './buyers'
import { SITE } from './config'
import { actionClass } from './CopyButton'
import { useFile } from './load'
import { LoadFailed } from './LoadFailed'
import { plural, prozorroUrl, times, type Anomaly } from './data'
import { announceScreen } from './screen'

const PAGE = 20
const link = 'text-primary underline underline-offset-4'
const NOTHING = { found: [], elsewhere: false }

/** Усі порівнювані ціни одного закладу. Дані великі, тож завантажуються лише тут. */
export default function BuyerPrices({ anomalies, days, selected }: { anomalies: Anomaly[]; days: number; selected?: string }) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const search = useDeferredValue(query) // друк у полі не чекає на пошук
  const ready = search.trim().length > 1
  // спершу малий перелік для пошуку; ціни – коли шукають, щоб картка відкрилася одразу
  const list = useFile('./places.json', isPlaces, !selected)
  const { data, failed } = useFile('./buyers.json', isBuyerData, Boolean(selected) || (ready && Boolean(list.data)))
  const index = useMemo(() => (list.data && ready ? indexBuyers(list.data.places) : []), [list.data, ready])
  const { found, elsewhere } = useMemo(() => (ready ? searchBuyers(index, search) : NOTHING), [index, search, ready])
  // продукти для школи часто купує відділ освіти: пропонуємо його, лише якщо він тут є
  const { office, town } = useMemo(
    () => (ready && index.length && (elsewhere || !found.length) ? suggest(index, search) : { office: '', town: '' }),
    [index, search, ready, elsewhere, found],
  )
  const buyer = selected && data ? findBuyer(data.buyers, selected) : undefined

  if (selected ? failed : list.failed) return <LoadFailed />
  if (selected && !data)
    return (
      <p className="p-6 text-muted-foreground" role="status">
        Завантаження…
      </p>
    )
  if (buyer && data) return <Card key={selected} buyer={buyer} data={data} days={days} anomalies={anomalies} />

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
      {selected && <p className="mt-4 text-sm">За останні {days} днів порівнюваних закупівель цього закладу немає. Пошукайте інший.</p>}
      <p className="mt-3 text-sm text-muted-foreground" role="status">
        {!ready ? 'Продукти для школи чи садочка часто купує відділ освіти громади. Не знайшли заклад – шукайте відділ освіти.' : !list.data ? 'Завантаження…' : `Знайдено: ${int(found.length)}`}
      </p>
      {elsewhere && <p className="mt-3 rounded-lg border bg-card p-4">Саме в цьому місті такого закладу не знайшли. Ось схожі в області:</p>}
      {office && (
        <Button variant="outline" className="mt-3 h-auto min-h-11 w-full whitespace-normal" onClick={() => setQuery(office)}>
          Можливо, продукти купує громада. Шукати «{office}»
        </Button>
      )}
      {town && (
        <Button variant="outline" className="mt-3 h-auto min-h-11 w-full whitespace-normal" onClick={() => setQuery(town)}>
          Показати всі заклади: {town}
        </Button>
      )}
      {ready && list.data && found.length === 0 && (
        <div className="mt-3 space-y-3 rounded-xl border bg-card p-6">
          <p className="font-medium">Закладу з такою назвою в закупівлях немає.</p>
          <p className="text-muted-foreground">
            Перевірте назву або введіть лише місто чи громаду. Продукти для школи чи садочка може купувати відділ освіти: спробуйте «відділ
            освіти» й назву громади.
          </p>
          <p className="text-muted-foreground">
            Тут лише закупівлі продуктів за {days} днів. Військових, рятувальників і лікарні прифронтових територій не показуємо.
          </p>
        </div>
      )}
      {found.length > 0 && (
        <ul className="mt-3 overflow-hidden rounded-xl border bg-card">
          {found.slice(0, limit).map((b) => (
            <li key={b[0] + b[1]} className="border-b last:border-b-0">
              <a href={buyerHash(b[0], b[1], b[3])} className="flex min-h-14 items-center gap-3 px-4 py-3 outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-3 font-medium break-words">{b[0]}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground tabular">
                    {b[1] && `${b[1]}. `}
                    {b[2] ? `Цін для порівняння: ${b[2]}` : 'Порівняти поки нічого'}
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

const LEVELS: [Level, string][] = [
  ['usual', 'звичайних'],
  ['above', 'вищих'],
  ['below', 'нижчих'],
]

function Card({ buyer, data, days, anomalies }: { buyer: Buyer; data: BuyerData; days: number; anomalies: Anomaly[] }) {
  const [name, region, total, hidden, , code, goods] = buyer
  const lines = useMemo(() => buyerLines(buyer, data.products, anomalies), [buyer, data, anomalies])
  const of = (level: Level) => lines.filter((l) => l.level === level)
  const [above, usual, below] = [of('above'), of('usual'), of('below')]
  const counts = { above: above.length, usual: usual.length, below: below.length }
  useEffect(announceScreen, [])

  return (
    <>
      <a href="#buyers" className="-ml-1 inline-flex print:hidden min-h-11 items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline">
        <ArrowLeft className="size-4" /> Інший заклад
      </a>
      <h1 className="mt-1 text-xl font-semibold break-words sm:text-2xl">{name}</h1>
      {(region || code) && <p className="mt-1 text-muted-foreground tabular">{[region, code && !name.includes(code) && `ЄДРПОУ ${code}`].filter(Boolean).join('. ')}</p>}

      {lines.length > 0 ? (
        <>
          <h2 className="mt-5 font-semibold">Ціни закладу порівняно з іншими</h2>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-center sm:gap-3">
            {LEVELS.map(([level, title]) => (
              <div key={level} className="flex flex-col-reverse rounded-xl border bg-card px-2 py-3">
                <dt className="text-sm text-muted-foreground">{title}</dt>
                <dd className={cn('text-2xl font-semibold tabular', level === 'above' && counts.above > 0 && 'text-primary')}>{counts[level]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm">Вища ціна не є доказом порушення: якість, фасування й доставка можуть відрізнятися.</p>
          <Actions buyer={buyer} counts={counts} />
          {above.length > 0 && <Lines lines={above} />}
          <Group title="Звичайні ціни" lines={usual} open={!above.length} />
          <Group title="Нижчі ціни" lines={below} open={!above.length && !usual.length} />
        </>
      ) : (
        <div className="mt-5 space-y-3 rounded-xl border bg-card p-6">
          <p className="font-medium">Порівняти ціни поки нічого.</p>
          <p className="text-muted-foreground">
            Це не означає, що з цінами щось не так: такі самі товари купує надто мало інших замовників, або їхні описи надто загальні. Частину продуктів для
            закладу могла купувати громада.
          </p>
          {goods && goods.length > 0 && (
            <>
              <p>{total > goods.length ? 'Серед купленого:' : 'Куплено:'}</p>
              <ul className="space-y-1">
                {goods.map(([description, tender]) => (
                  <li key={tender + description}>
                    <a href={prozorroUrl(tender)} target="_blank" rel="noreferrer" className={cn(link, 'inline-block min-h-8 break-words')}>
                      {description}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
          <a href="#check" className={cn(link, 'inline-flex min-h-11 items-center font-medium')}>
            Подивитися звичайні ціни на продукти
          </a>
        </div>
      )}
      <div className="mt-4 space-y-2 text-sm text-muted-foreground">
        {hidden > 0 && (
          <p>
            Ще {int(hidden)} {plural(hidden, 'ціну', 'ціни', 'цін')} не показуємо: різниця зі звичайною велика, і без звірки з договором це може бути помилка в
            даних.
          </p>
        )}
        <p>
          Усього товарів у закупівлях продуктів за {days} днів: {int(total)}. Порівнюємо лише ті, які з таким самим описом купують щонайменше 8
          замовників. З чинним договором звірено ціни з посиланням «Докладніше»; решту взято з даних закупівлі.
        </p>
      </div>
    </>
  )
}

function Lines({ lines }: { lines: Line[] }) {
  return (
    <ul className="mt-3 overflow-hidden rounded-xl border bg-card">
      {lines.map((l) => (
        <Row key={l.key} l={l} />
      ))}
    </ul>
  )
}

function Group({ title, lines, open }: { title: string; lines: Line[]; open: boolean }) {
  if (!lines.length) return null
  return (
    <details className="mt-3" open={open || undefined}>
      <summary className="flex min-h-11 cursor-pointer items-center font-medium">
        {title} ({lines.length})
      </summary>
      <Lines lines={lines} />
    </details>
  )
}

function Actions({ buyer, counts }: { buyer: Buyer; counts: Record<Level, number> }) {
  const [copied, setCopied] = useState(false)
  const url = `${location.origin}${location.pathname}${buyerHash(buyer[0], buyer[1], buyer[5])}`
  const text = `Ціни на продукти: ${buyer[0]}. Звичайних – ${counts.usual}, вищих – ${counts.above}, нижчих – ${counts.below}. Вища ціна не є доказом порушення.`
  const mail = `mailto:${SITE.contactEmail}?subject=${encodeURIComponent('Tendoor: пояснення закладу')}&body=${encodeURIComponent(`Заклад: ${buyer[0]}\n${url}\n\n`)}`
  const share = () => {
    // на телефоні – меню «Поділитися», на комп'ютері – копіювання; скасування нічого не змінює
    if (navigator.share) navigator.share({ text, url }).catch(() => undefined)
    else navigator.clipboard?.writeText(`${text}\n${url}`).then(() => setCopied(true), () => setCopied(false))
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-6">
      <button type="button" className={actionClass} onClick={share}>
        {copied ? <Check className="size-4" /> : <Share2 className="size-4" />}
        <span aria-live="polite">{copied ? 'Скопійовано' : 'Поділитися'}</span>
      </button>
      <a href={mail} className={actionClass}>
        <Mail className="size-4" /> Це ваш заклад? Надіслати пояснення
      </a>
    </div>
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
        {l.level === 'usual' && `більшість платить від ${money(l.low)} до ${money(l.high)} грн`}
      </p>
      {l.why.map((w) => (
        <p key={w} className="text-sm">
          {w}
        </p>
      ))}
      <p className="flex flex-wrap items-center gap-x-5 text-sm text-muted-foreground tabular">
        <span>
          {date(l.date)}, {l.vat ? 'з ПДВ' : 'без ПДВ'}
        </span>
        <a href={prozorroUrl(l.code)} target="_blank" rel="noreferrer" className={cn(link, 'inline-flex min-h-11 items-center gap-1')}>
          Prozorro <ExternalLink className="size-3.5" />
        </a>
        {l.record && (
          <a href={`#${encodeURIComponent(l.record)}`} className={cn(link, 'inline-flex min-h-11 items-center')}>
            Докладніше
          </a>
        )}
      </p>
    </li>
  )
}

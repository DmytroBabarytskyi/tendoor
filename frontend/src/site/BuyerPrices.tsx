import { Check, ChevronRight, ExternalLink, Mail, Search, Share2 } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { date, int, money, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { buyerHash, buyerLines, findBuyer, indexBuyers, isBuyerData, isPlaces, NOTHING, searchBuyers, suggest, type Buyer, type BuyerData, type Level, type Line } from './buyers'
import { SITE } from './config'
import { actionClass } from './CopyButton'
import { useFile } from './load'
import { LoadFailed } from './LoadFailed'
import { plural, prozorroUrl, times, type Anomaly } from './data'
import PriceRuler, { RulerKey } from './PriceRuler'
import { announceScreen } from './screen'
import { Back, Body, Lead, Stage, TITLE } from './Stage'

const PAGE = 20
const link = 'text-primary underline underline-offset-4'

/** Усі порівнювані ціни одного закладу. Дані великі, тож завантажуються лише тут. */
export default function BuyerPrices({ anomalies, selected }: { anomalies: Anomaly[]; selected?: string }) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const search = useDeferredValue(query) // друк у полі не чекає на пошук
  const ready = search.trim().length > 1
  // спершу малий перелік для пошуку; ціни – коли шукають, щоб картка відкрилася одразу
  const list = useFile('./places.json', isPlaces, !selected)
  const { data, failed } = useFile('./buyers.json', isBuyerData, Boolean(selected) || (ready && Boolean(list.data)))
  const index = useMemo(() => (list.data && ready ? indexBuyers(list.data.places) : []), [list.data, ready])
  const { found, elsewhere, otherNumber } = useMemo(() => (ready ? searchBuyers(index, search) : NOTHING), [index, search, ready])
  // продукти для школи часто купує відділ освіти: пропонуємо його, лише якщо він тут є
  const { office, town } = useMemo(
    () => (ready && index.length && (elsewhere || otherNumber || !found.length) ? suggest(index, search) : { office: '', town: '' }),
    [index, search, ready, elsewhere, otherNumber, found],
  )
  const buyer = selected && data ? findBuyer(data.buyers, selected) : undefined

  if (selected ? failed : list.failed)
    return (
      <Body>
        <LoadFailed />
      </Body>
    )
  if (selected && !data)
    return (
      <Body>
        <p className="text-muted-foreground" role="status">
          Завантаження…
        </p>
      </Body>
    )
  if (buyer && data) return <Card key={selected} buyer={buyer} data={data} anomalies={anomalies} />

  return (
    <>
      <Stage>
        <h1 className={TITLE}>Скільки платить ваш заклад?</h1>
        <Lead>Знайдіть школу, садочок чи лікарню й порівняйте їхні ціни на продукти зі звичайними.</Lead>
        <label className="relative mt-6 block max-w-2xl">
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
      </Stage>
      <Body className="max-w-6xl *:max-w-3xl">
        {selected && <p className="mb-4 text-sm">За останні два місяці цін цього закладу для порівняння немає. Знайдіть інший.</p>}
        <p className="text-muted-foreground" role="status">
          {!ready ? 'Продукти для школи чи садочка часто купує відділ освіти громади. Не знайшли заклад – шукайте відділ освіти.' : !list.data ? 'Завантаження…' : `Знайдено: ${int(found.length)}`}
        </p>
        {elsewhere && <p className="mt-3 rounded-lg border bg-card p-4">Саме в цій громаді такого закладу не знайшли. Ось схожі в районі чи області:</p>}
        {otherNumber && <p className="mt-3 rounded-lg border bg-card p-4">Закладу з таким номером у закупівлях немає. Ось інші в цій громаді:</p>}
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
              Тут лише закупівлі продуктів за останні два місяці. Військових, рятувальників, енергетику, залізницю й лікарні прифронтових територій не показуємо.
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
                      {b[2] ? `Цін для порівняння: ${b[2]}` : 'Немає цін для порівняння'}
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
      </Body>
    </>
  )
}

const LEVELS: [Level, string, string][] = [
  ['usual', 'звичайних', 'bg-foreground/70'],
  ['above', 'вищих', 'bg-primary'],
  ['below', 'нижчих', 'bg-foreground/30'],
]

function Card({ buyer, data, anomalies }: { buyer: Buyer; data: BuyerData; anomalies: Anomaly[] }) {
  const [name, region, total, hidden, , code, goods] = buyer
  const lines = useMemo(() => buyerLines(buyer, data.products, anomalies), [buyer, data, anomalies])
  const of = (level: Level) => lines.filter((l) => l.level === level)
  const [above, usual, below] = [of('above'), of('usual'), of('below')]
  const counts = { above: above.length, usual: usual.length, below: below.length }
  useEffect(announceScreen, [])

  return (
    <>
      <Stage className="sm:pt-6">
        <Back href="#buyers">Інший заклад</Back>
        <h1 className={cn(TITLE, 'mt-2 max-w-4xl break-words', name.length > 40 && 'text-2xl sm:text-3xl')}>{name}</h1>
        {(region || code) && <p className="mt-3 text-muted-foreground tabular">{[region, code && !name.includes(code) && `ЄДРПОУ ${code}`].filter(Boolean).join('. ')}</p>}
        {lines.length > 0 && (
          <div className="mt-7 max-w-2xl">
            <h2 className="font-sans text-base font-medium tracking-normal">Ціни закладу порівняно з іншими</h2>
            <div aria-hidden className="mt-3 flex h-3 gap-1 overflow-hidden rounded-full">
              {LEVELS.map(([level, , color]) => counts[level] > 0 && <span key={level} className={color} style={{ flexGrow: counts[level] }} />)}
            </div>
            <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
              {LEVELS.map(([level, title, color]) => (
                <div key={level} className="flex flex-col-reverse">
                  <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span aria-hidden className={cn('size-2.5 rounded-full', color)} />
                    {title}
                  </dt>
                  <dd className="font-serif text-4xl leading-tight font-semibold tabular sm:text-5xl">{counts[level]}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Stage>
      <Body>
        {lines.length > 0 ? (
          <>
            <p>Вища ціна не є доказом порушення: якість, фасування й доставка можуть відрізнятися.</p>
            <Actions buyer={buyer} counts={counts} />
            <div className="mt-3">
              <RulerKey what="вища ціна закладу" />
            </div>
            {above.length > 0 && <Lines lines={above} />}
            <Group title="Звичайні ціни" lines={usual} open={!above.length} />
            <Group title="Нижчі ціни" lines={below} open={!above.length && !usual.length} />
          </>
        ) : (
          <div className="max-w-3xl space-y-3 rounded-xl border bg-card p-6">
            <p className="font-medium">Ціни цього закладу немає з чим порівняти.</p>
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
        <div className="mt-6 max-w-3xl space-y-2 text-sm text-muted-foreground">
          {hidden > 0 && (
            <p>
              Ще {int(hidden)} {plural(hidden, 'ціну', 'ціни', 'цін')} не показуємо: різниця зі звичайною велика, і без звірки з договором це може бути помилка в
              даних.
            </p>
          )}
          <p>
            Усього товарів у закупівлях продуктів за два місяці: {int(total)}. Порівнюємо лише ті, які зі схожим описом купують щонайменше 8
            замовників. З чинним договором звірено ціни з посиланням «Докладніше»; решту взято з даних закупівлі.
          </p>
        </div>
      </Body>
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
    <li className="grid gap-x-10 border-b px-4 py-3.5 last:border-b-0 sm:px-6 md:grid-cols-[minmax(0,1fr)_17rem] md:items-center">
      <div className="min-w-0">
        <p className="font-medium break-words">{l.name}</p>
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
      </div>
      <div className="tabular max-md:mt-1">
        <span className="text-xl font-semibold">{money(l.price)}</span> <span className="text-muted-foreground">грн/{unit}</span>
        <PriceRuler low={l.low} median={l.median} high={l.high} price={l.price} marked={l.level === 'above'} className="mt-1.5" />
        <p className={cn('mt-1 text-sm', l.level === 'above' ? 'font-medium text-primary' : 'text-muted-foreground')}>
          {l.level === 'above' && (ratio >= 1.1 ? `${times(ratio)} вище за ${usual}` : `трохи вище за ${usual}`)}
          {l.level === 'below' && `нижче за ${usual}`}
          {l.level === 'usual' && `більшість платить від ${money(l.low)} до ${money(l.high)} грн`}
        </p>
      </div>
    </li>
  )
}

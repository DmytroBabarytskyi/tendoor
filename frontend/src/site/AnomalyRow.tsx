import { Check, ChevronDown, ExternalLink, Link2, Mail } from 'lucide-react'
import { useState } from 'react'
import { date, int, money, num, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SITE } from './config'
import { UNIT_DOUBT_RATIO, prozorroUrl, scale, type Anomaly } from './data'
import PriceChart from './PriceChart'
import Reasons from './Reasons'

/** Ціна позиції на тлі діапазону, у який потрапляє більшість цін інших замовників на товар з таким самим описом. */
function PriceScale({ a }: { a: Anomaly }) {
  const pos = scale(a)
  const unit = unitShort(a.unit)
  return (
    <div
      className="relative h-3"
      role="img"
      aria-label={`Ціна ${money(a.price)} грн/${unit}, більшість цін у порівнянні від ${money(a.low)} до ${money(a.high)}`}
    >
      <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
      <span
        className="absolute inset-y-0.5 min-w-1 rounded-full bg-foreground/15"
        style={{ left: `${pos(a.low)}%`, width: `${pos(a.high) - pos(a.low)}%` }}
      />
      <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground/60" style={{ left: `${pos(a.median)}%` }} />
      <span
        className="absolute top-1/2 size-3 -translate-1/2 rounded-full bg-primary ring-2 ring-card"
        style={{ left: `${pos(a.price)}%` }}
      />
    </div>
  )
}

export default function AnomalyRow({ a, open, onToggle }: { a: Anomaly; open: boolean; onToggle: () => void }) {
  const unit = unitShort(a.unit)
  return (
    <li id={a.id} className="scroll-mt-4 border-b last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="grid w-full gap-x-8 gap-y-3 px-4 py-4 text-left outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-6 md:grid-cols-[minmax(0,1fr)_17rem]"
      >
        <span className="min-w-0">
          <span className={cn('font-medium break-words', !open && 'line-clamp-2')}>{a.description}</span>
          <span className={cn('mt-1 text-sm break-words text-muted-foreground', open ? 'block' : 'line-clamp-2')}>{a.entity}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {a.region && `${a.region}, `}
            {date(a.date)}
          </span>
        </span>
        <span className="min-w-0">
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-lg font-semibold tabular">
              {money(a.price)} <span className="text-sm font-normal text-muted-foreground">грн/{unit}</span>
            </span>
            <span className="flex items-center gap-1 text-sm font-medium tabular">
              ×{num(a.ratio)} до звичайної
              <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
            </span>
          </span>
          <span className="mt-2 block">
            <PriceScale a={a} />
          </span>
          <span className="mt-1.5 block text-sm text-muted-foreground tabular">звичайна ціна: {money(a.median)}&nbsp;грн, різниця ≈&nbsp;{int(a.diff)}&nbsp;грн</span>
          {a.ratio >= UNIT_DOUBT_RATIO && <span className="mt-1 block text-sm">можлива помилка в одиниці виміру</span>}
        </span>
      </button>
      {open && <Details a={a} unit={unit} />}
    </li>
  )
}

function Details({ a, unit }: { a: Anomaly; unit: string }) {
  return (
    <div className="space-y-5 bg-muted/40 px-4 py-5 text-sm sm:px-6">
      {a.note && (
        <p className="max-w-prose rounded-md border bg-card p-3">
          <strong>Пояснення замовника:</strong> {a.note}
        </p>
      )}
      {a.ratio >= UNIT_DOUBT_RATIO && (
        <p className="max-w-prose rounded-md border bg-card p-3">
          Різниця дуже велика. Можливо, замовник указав ціну за упаковку (наприклад, за каністру олії) як ціну за {unit}. Перевірте договір у
          Prozorro.
        </p>
      )}
      <p className="max-w-prose">
        Різниця зі звичайною ціною – приблизно <span className="tabular">{int(a.diff)} грн</span> на {money(a.quantity)} {unit}. Це не сума
        збитків чи переплати. На ціну можуть впливати якість, фасування, доставка, обсяг і дата.
      </p>
      <p className="max-w-prose text-muted-foreground">
        У порівнянні {a.compared} інших замовників, у яких в описі той самий товар; більшість цін – від {money(a.low)} до {money(a.high)} грн/{unit}{' '}
        {a.vat ? 'з ПДВ' : 'без ПДВ'}.{a.converted && ` Ціну за упаковку перераховано в ціну за ${unit} за фасуванням з опису.`}
      </p>
      <div>
        <h3 className="text-base font-semibold">Ця ціна серед інших</h3>
        <p className="mt-1 mb-3 text-muted-foreground tabular">
          Менше платять {int(a.cheaper)} із {int(a.compared)} замовників у порівнянні.
        </p>
        <PriceChart chart={a.chart} median={a.median} price={a.price} unit={unit} label="ціна в цьому договорі" />
      </div>
      <Reasons score={a.score} factors={a.factors} />
      <Actions a={a} />
      {a.peers.length > 0 && (
        <div>
          <h3 className="text-base font-semibold">Приклади з порівняння</h3>
          <ul className="mt-2 divide-y">
            {a.peers.map((p) => (
              <li key={p.code + p.description} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-2">
                <div className="min-w-0">
                  <a href={prozorroUrl(p.code)} target="_blank" rel="noreferrer" className="line-clamp-2 underline-offset-4 hover:underline">
                    {p.description}
                  </a>
                  <div className="break-words text-muted-foreground">{p.entity}</div>
                </div>
                <div className="text-right whitespace-nowrap tabular">
                  {money(p.price)} грн/{unit}
                  <div className="text-muted-foreground">{date(p.date)}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const actionClass = 'inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline'

function Actions({ a }: { a: Anomaly }) {
  const [copied, setCopied] = useState(false)
  const url = `${location.origin}${location.pathname}#${encodeURIComponent(a.id)}`
  const mail = `mailto:${SITE.contactEmail}?subject=${encodeURIComponent(`Tendoor: ${a.code}`)}&body=${encodeURIComponent(`Запис: ${url}\n\n`)}`
  return (
    <div className="flex flex-wrap gap-x-6">
      <a href={prozorroUrl(a.code)} target="_blank" rel="noreferrer" className={actionClass}>
        <ExternalLink className="size-4" /> Закупівля в Prozorro
      </a>
      <button
        type="button"
        className={actionClass}
        onClick={() => {
          // без дозволу на буфер обміну посилання лишається в рядку браузера
          navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false))
        }}
      >
        {copied ? <Check className="size-4" /> : <Link2 className="size-4" />}
        <span aria-live="polite">{copied ? 'Скопійовано' : 'Скопіювати посилання'}</span>
      </button>
      <a href={mail} className={actionClass}>
        <Mail className="size-4" /> Це ваш заклад? Надіслати пояснення
      </a>
    </div>
  )
}

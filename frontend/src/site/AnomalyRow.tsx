import { Check, ChevronDown, ExternalLink, Link2, Mail } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { date, int, money, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SITE } from './config'
import { UNIT_DOUBT_RATIO, prozorroUrl, times, type Anomaly } from './data'
import PriceChart from './PriceChart'
import Reasons from './Reasons'

const capital = (s: string) => s.charAt(0).toLocaleUpperCase('uk') + s.slice(1)

export default function AnomalyRow({ a, open, onToggle }: { a: Anomaly; open: boolean; onToggle: () => void }) {
  const unit = unitShort(a.unit)
  return (
    <li id={a.id} className="scroll-mt-4 border-b last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-6"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-6">
            <span className={cn('min-w-0 font-medium break-words', !open && 'line-clamp-2')}>{capital(a.description)}</span>
            <span className="tabular">
              <span className="text-lg font-semibold">{money(a.price)}</span> грн/{unit}
            </span>
          </span>
          <span className="mt-0.5 block font-medium text-primary tabular">
            {times(a.ratio)} вище за звичайні {money(a.median)} грн
          </span>
          <span className={cn('mt-0.5 block text-sm text-muted-foreground', open ? 'break-words' : 'truncate')}>{a.entity}</span>
          <span className="block text-sm text-muted-foreground tabular">
            {a.region && `${a.region}, `}
            {date(a.date)}
          </span>
        </span>
        <ChevronDown className={cn('mt-1.5 size-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && <Details a={a} unit={unit} />}
    </li>
  )
}

function More({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="border-t">
      <summary className="flex min-h-12 cursor-pointer items-center font-medium">{title}</summary>
      <div className="pb-4 text-sm">{children}</div>
    </details>
  )
}

function Details({ a, unit }: { a: Anomaly; unit: string }) {
  return (
    <div className="bg-muted/40 px-4 pt-4 pb-2 sm:px-6">
      <div className="max-w-2xl space-y-4">
        {a.note && (
          <p className="rounded-md border bg-card p-3">
            <strong>Пояснення замовника:</strong> {a.note}
          </p>
        )}
        {a.ratio >= UNIT_DOUBT_RATIO && (
          <p className="rounded-md border bg-card p-3">
            Різниця дуже велика. Можливо, замовник указав ціну за упаковку (наприклад, за каністру) як ціну за {unit}.
          </p>
        )}
        <p className="tabular">
          Менше платять {int(a.cheaper)} із {int(a.compared)} замовників, які купували такий самий товар. На {money(a.quantity)} {unit} різниця
          зі звичайною ціною – близько {int(a.diff)} грн.
        </p>
        <PriceChart chart={a.chart} median={a.median} price={a.price} label="цей договір" />
        <p className="text-sm">
          <strong>Наскільки цьому вірити.</strong> Ціну звірено з договором у Prozorro{a.converted && ` й перераховано з упаковки на ${unit}`}. Ми
          порівнюємо лише описи й не знаємо про якість, фасування та умови доставки. Це не доказ порушення чи переплати.
        </p>
        <Actions a={a} />
      </div>
      <More title="Чому запис у списку">
        <Reasons score={a.score} factors={a.factors} />
      </More>
      {a.peers.length > 0 && (
        <More title={`Приклади інших цін (${a.peers.length})`}>
          <ul className="divide-y">
            {a.peers.map((p) => (
              <li key={p.code + p.description} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-2">
                <div className="min-w-0">
                  <a href={prozorroUrl(p.code)} target="_blank" rel="noreferrer" className="line-clamp-2 py-2 underline-offset-4 hover:underline">
                    {capital(p.description)}
                  </a>
                  <div className="truncate text-muted-foreground">{p.entity}</div>
                </div>
                <div className="text-right whitespace-nowrap tabular">
                  {money(p.price)} грн/{unit}
                  <div className="text-muted-foreground">{date(p.date)}</div>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-muted-foreground tabular">
            Більшість цін у порівнянні – від {money(a.low)} до {money(a.high)} грн/{unit} {a.vat ? 'з ПДВ' : 'без ПДВ'}.
          </p>
        </More>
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
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
      <Button asChild className="h-11">
        <a href={prozorroUrl(a.code)} target="_blank" rel="noreferrer">
          Відкрити в Prozorro <ExternalLink />
        </a>
      </Button>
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

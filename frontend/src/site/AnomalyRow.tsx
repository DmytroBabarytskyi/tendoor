import { Building2, ChevronDown, ExternalLink, Link2, Mail } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { date, int, money, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SITE } from './config'
import { buyerHash } from './buyers'
import CopyButton, { actionClass } from './CopyButton'
import { citation, explanations, plural, prozorroUrl, times, type Anomaly } from './data'
import PriceChart from './PriceChart'
import PriceRuler from './PriceRuler'
import Reasons from './Reasons'
import { Back, Body, Stage, TITLE } from './Stage'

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
        <span className="grid min-w-0 flex-1 gap-x-8 md:grid-cols-[minmax(0,1fr)_17rem] md:items-center">
          <span className="min-w-0">
            <span className={cn('block font-medium break-words sm:text-lg', !open && 'line-clamp-2')}>{capital(a.description)}</span>
            <span className={cn('mt-0.5 block text-sm text-muted-foreground', open ? 'break-words' : 'truncate')}>{a.entity}</span>
            <span className="block text-sm text-muted-foreground tabular">
              {a.region && `${a.region}, `}
              {date(a.date)}
            </span>
          </span>
          <span className="block max-md:mt-2 tabular">
            <span className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span>
                <span className="text-2xl font-semibold">{money(a.price)}</span> <span className="text-muted-foreground">грн/{unit}</span>
              </span>
              <span className="font-medium text-primary">{times(a.ratio)} вище</span>
            </span>
            <PriceRuler low={a.low} median={a.median} high={a.high} price={a.price} marked className="mt-1.5" />
            <span className="mt-1 block text-sm text-muted-foreground">звичайна {money(a.median)} грн, {int(a.compared)} {plural(a.compared, 'замовник', 'замовники', 'замовників')}</span>
          </span>
        </span>
        <ChevronDown className={cn('mt-1.5 size-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && <Details a={a} unit={unit} />}
    </li>
  )
}

/** Окремий екран запису: сюди ведуть посилання, якими діляться. */
export function Record({ a }: { a: Anomaly }) {
  const unit = unitShort(a.unit)
  return (
    <>
      <Stage className="sm:pt-6">
        <Back href="#records">Усі вищі ціни</Back>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
          <div className="max-w-2xl min-w-0">
            <h1 className={cn(TITLE, 'break-words', a.description.length > 40 && 'text-2xl sm:text-3xl')}>{capital(a.description)}</h1>
            <p className="mt-3 text-muted-foreground tabular">
              {a.entity}
              {a.region && `. ${a.region}`}, {date(a.date)}
            </p>
          </div>
          <p className="text-muted-foreground tabular">
            <span className="font-serif text-5xl leading-tight font-semibold text-foreground sm:text-6xl">{money(a.price)}</span> грн/{unit}
            <span className="block font-medium text-primary">
              {times(a.ratio)} вище за звичайні {money(a.median)} грн
            </span>
          </p>
        </div>
      </Stage>
      <Body>
        <div className="overflow-hidden rounded-xl border">
          <Details a={a} unit={unit} />
        </div>
      </Body>
    </>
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
      <div className="grid gap-x-12 gap-y-4 pb-4 lg:grid-cols-2">
        <div className="space-y-4">
          {a.note && (
            <p className="rounded-md border bg-card p-3">
              <strong>Пояснення замовника:</strong> {a.note}
            </p>
          )}
          {explanations(a).map((text) => (
            <p key={text} className="rounded-md border bg-card p-3">
              {text}
            </p>
          ))}
          <p className="tabular">
            Менше платять {int(a.cheaper)} із {int(a.compared)} замовників, які купували товар зі схожим описом. На {money(a.quantity)} {unit} різниця
            зі звичайною ціною – близько {int(a.diff)} грн.
          </p>
          <PriceChart chart={a.chart} low={a.low} median={a.median} high={a.high} price={a.price} label="цей договір" />
        </div>
        <div className="space-y-4">
          <p className="text-sm">
            <strong>Наскільки надійне порівняння.</strong> Ціну звірено з договором у Prozorro{a.converted && ` й перераховано з упаковки на ${unit}`}. Ми
            порівнюємо лише описи й не знаємо про якість, фасування та умови доставки. Це не доказ порушення чи переплати.
          </p>
          <p className="text-sm tabular">
            <strong>Як перевірити.</strong> Закупівля {a.code}, завершена {date(a.date)}. {money(a.quantity)} {unit} × {money(a.price)} грн – це близько{' '}
            {int(a.quantity * a.price)} грн {a.vat ? 'з ПДВ' : 'без ПДВ'} за цей товар. Знайдіть у Prozorro його кількість і суму договору
            {a.converted && '; кількість там може бути в упаковках'}. Якщо товарів кілька, сума договору більша.
          </p>
          <Actions a={a} />
        </div>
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

function Actions({ a }: { a: Anomaly }) {
  const url = `${location.origin}${location.pathname}#${encodeURIComponent(a.id)}`
  const mail = `mailto:${SITE.contactEmail}?subject=${encodeURIComponent(`Tendoor: ${a.code}`)}&body=${encodeURIComponent(`Запис: ${url}\n\n`)}`
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
      <Button asChild className="h-11 print:hidden">
        <a href={prozorroUrl(a.code)} target="_blank" rel="noreferrer">
          Відкрити в Prozorro <ExternalLink />
        </a>
      </Button>
      <a href={buyerHash(a.entity, a.region)} className={actionClass}>
        <Building2 className="size-4" /> Усі ціни закладу
      </a>
      <CopyButton text={() => url} icon={<Link2 className="size-4" />}>
        Скопіювати посилання
      </CopyButton>
      <CopyButton text={() => citation(a, url, new Date())}>Скопіювати для цитування</CopyButton>
      <a href={mail} className={actionClass}>
        <Mail className="size-4" /> Це ваш заклад? Надіслати пояснення
      </a>
    </div>
  )
}

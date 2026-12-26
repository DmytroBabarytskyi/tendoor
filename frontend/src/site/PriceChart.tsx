import { int, money } from '@/lib/format'
import { cn } from '@/lib/utils'
import { binOf, place, type Chart } from './data'

/** Скільки замовників платять у кожному проміжку цін, де звичайна ціна і де ціна, яку порівнюємо. */
export default function PriceChart({ chart, median, price, unit, label }: { chart: Chart; median: number; price?: number; unit: string; label: string }) {
  const max = Math.max(1, ...chart.counts)
  const step = (chart.to - chart.from) / chart.counts.length
  const own = price == null ? -1 : binOf(chart, price)
  const beyond = price != null && (price > chart.to || price < chart.from)
  return (
    <figure>
      <div
        className="relative h-28 border-b border-foreground/30"
        role="img"
        aria-label={`Розподіл цін від ${money(chart.from)} до ${money(chart.to)} грн/${unit}. Звичайна ціна ${money(median)}${price == null ? '' : `, ${label} ${money(price)}`}`}
      >
        <div className="flex h-full items-end gap-0.5">
          {chart.counts.map((n, i) => (
            <div key={i} className="flex h-full min-w-0 flex-1 items-end" title={`${money(chart.from + i * step)}–${money(chart.from + (i + 1) * step)} грн: замовників – ${int(n)}`}>
              <div className={cn('w-full rounded-t-xs', i === own ? 'bg-primary/50' : 'bg-foreground/25')} style={{ height: n ? `max(3px, ${(88 * n) / max}%)` : 0 }} />
            </div>
          ))}
        </div>
        <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground/70" style={{ left: `${place(chart, median)}%` }} />
        {price != null && (
          <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary" style={{ left: `${place(chart, price)}%` }}>
            <span className="absolute -top-1 left-1/2 size-3 -translate-x-1/2 rounded-full bg-primary ring-2 ring-card" />
          </span>
        )}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground tabular">
        <span>{money(chart.from)} грн</span>
        <span>{money(chart.to)} грн</span>
      </div>
      <figcaption className="mt-2 text-sm text-muted-foreground">
        <span className="flex flex-wrap gap-x-5 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3.5 w-0.5 bg-foreground/70" /> звичайна ціна
          </span>
          {price != null && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-3 rounded-full bg-primary" /> {label}
              {beyond && ' (за межами графіка)'}
            </span>
          )}
        </span>
        <span className="mt-1 block">
          Що вищий стовпчик, то більше замовників платять таку ціну.
          {chart.outside > 0 && ` Ще ${int(chart.outside)} із дуже відмінною ціною на графіку немає.`}
        </span>
      </figcaption>
    </figure>
  )
}

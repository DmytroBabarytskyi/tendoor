import { int, money } from '@/lib/format'
import { cn } from '@/lib/utils'
import { binOf, place, type Chart } from './data'

/** Підпис біля риски; біля країв графіка не виходить за його межі. */
const at = (p: number) => ({ left: `${p}%`, transform: `translateX(-${p}%)` })

/** Скільки замовників платять у кожному проміжку цін, де звичайна ціна і де ціна, яку порівнюємо. */
export default function PriceChart({ chart, median, price, label }: { chart: Chart; median: number; price?: number; label: string }) {
  const max = Math.max(1, ...chart.counts)
  const step = (chart.to - chart.from) / chart.counts.length
  const own = price == null ? -1 : binOf(chart, price)
  const usual = place(chart, median)
  const mine = price == null ? 0 : place(chart, price)
  return (
    <figure className="text-sm tabular">
      {price != null && (
        <p className="relative h-6" aria-hidden>
          <span className="absolute font-semibold whitespace-nowrap text-primary" style={at(mine)}>
            {label} {money(price)}
          </span>
        </p>
      )}
      <div
        className="relative h-28 border-b border-foreground/60"
        role="img"
        aria-label={`Графік цін. Звичайна ціна ${money(median)} грн${price == null ? '' : `, ${label} ${money(price)} грн`}`}
      >
        <div className="flex h-full items-end gap-0.5">
          {chart.counts.map((n, i) => (
            <div key={i} className="flex h-full min-w-0 flex-1 items-end" title={`${money(chart.from + i * step)}–${money(chart.from + (i + 1) * step)} грн: замовників – ${int(n)}`}>
              <div className={cn('w-full rounded-t-xs', i === own ? 'bg-primary/60' : 'bg-foreground/40')} style={{ height: n ? `max(3px, ${(92 * n) / max}%)` : 0 }} />
            </div>
          ))}
        </div>
        <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: `${usual}%` }} />
        {price != null && <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary" style={{ left: `${mine}%` }} />}
      </div>
      <p className="relative mt-1 h-6" aria-hidden>
        <span className="absolute font-semibold whitespace-nowrap" style={at(usual)}>
          звичайна {money(median)}
        </span>
      </p>
      <figcaption className="text-muted-foreground">Вищий стовпчик – більше замовників платять таку ціну.</figcaption>
    </figure>
  )
}

import { int, money } from '@/lib/format'
import { cn } from '@/lib/utils'
import { binOf, fitChart, place, type Chart } from './data'

/** Підпис біля риски; біля країв графіка не виходить за його межі. */
const at = (p: number) => ({ left: `${p}%`, transform: `translateX(-${p}%)` })

type Props = { chart: Chart; low: number; median: number; high: number; price?: number; label?: string; className?: string; caption?: string }

/** Скільки замовників платять у кожному проміжку цін, де звичайна ціна і де ціна, яку порівнюємо. */
export default function PriceChart({ chart, low, median, high, price, label = '', className = 'h-32', caption = 'Вищий стовпчик – більше замовників платять таку ціну. Темніші – ціни, які платить більшість.' }: Props) {
  const c = fitChart(chart, price)
  const max = Math.max(1, ...c.counts)
  const step = (c.to - c.from) / c.counts.length
  const own = price == null ? -1 : binOf(c, price)
  const usual = place(c, median)
  const mine = price == null ? 0 : place(c, price)
  return (
    <figure className="text-sm tabular">
      {price != null && (
        <p className="relative h-6" aria-hidden>
          <span className="slide absolute font-semibold whitespace-nowrap text-primary" style={at(mine)}>
            {label} {money(price)}
          </span>
        </p>
      )}
      <div
        className={cn('relative border-b border-foreground/60', className)}
        role="img"
        aria-label={`Графік цін. Звичайна ціна ${money(median)} грн${price == null ? '' : `, ${label} ${money(price)} грн`}`}
      >
        <div className="flex h-full items-end gap-0.5 sm:gap-1">
          {c.counts.map((n, i) => {
            const middle = c.from + (i + 0.5) * step
            const common = middle >= low - step / 2 && middle <= high + step / 2
            return (
              <div key={i} className="flex h-full min-w-0 flex-1 items-end" title={`${money(c.from + i * step)}–${money(c.from + (i + 1) * step)} грн: замовників – ${int(n)}`}>
                <div
                  className={cn('bar w-full rounded-t-sm', i === own ? 'bg-primary' : common ? 'bg-bar' : 'bg-bar/40')}
                  style={{ height: n ? `max(3px, ${(94 * n) / max}%)` : 0, animationDelay: `${i * 18}ms` }}
                />
              </div>
            )
          })}
        </div>
        <span className="slide pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: `${usual}%` }} />
        {price != null && <span className="slide pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary" style={{ left: `${mine}%` }} />}
      </div>
      <p className="relative mt-1.5 h-6" aria-hidden>
        <span className="slide absolute font-semibold whitespace-nowrap" style={at(usual)}>
          звичайна {money(median)}
        </span>
      </p>
      {caption && <figcaption className="text-muted-foreground">{caption}</figcaption>}
    </figure>
  )
}

/** Той самий графік розміром із рядок списку. */
export function Spark({ chart, median, className }: { chart: Chart; median: number; className?: string }) {
  const c = fitChart(chart)
  const max = Math.max(1, ...c.counts)
  const w = 100 / c.counts.length
  const bars = c.counts.map((n, i) => (n ? `M${(i * w).toFixed(1)} 28v${(-Math.max(1.5, (26 * n) / max)).toFixed(1)}h${(w * 0.78).toFixed(1)}V28z` : '')).join('')
  const x = place(c, median)
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden className={className}>
      <path d={bars} className="fill-bar/60" />
      <path d={`M${x} 0V28`} className="stroke-primary" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

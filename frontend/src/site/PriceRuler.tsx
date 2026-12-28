import { cn } from '@/lib/utils'

/** Лінійка від нуля: світла смуга – скільки платить більшість, риска – звичайна ціна, крапка – ця ціна. Те саме сказано текстом поруч. */
export default function PriceRuler({ low, median, high, price, marked, className }: { low: number; median: number; high: number; price: number; marked?: boolean; className?: string }) {
  const max = Math.max(price, high) * 1.03
  const at = (v: number) => `${(100 * v) / max}%`
  return (
    <span aria-hidden className={cn('relative block h-3', className)}>
      <span className="absolute inset-x-0 top-1 h-1 rounded-full bg-foreground/10" />
      <span className="absolute top-1 h-1 rounded-full bg-bar/70" style={{ left: at(low), width: at(high - low) }} />
      <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground/70" style={{ left: at(median) }} />
      <span className={cn('absolute top-0 size-3 -translate-x-1/2 rounded-full ring-2 ring-card', marked ? 'bg-primary' : 'bg-foreground')} style={{ left: at(price) }} />
    </span>
  )
}

/** Що означають позначки на лінійці. */
export const RulerKey = ({ what }: { what: string }) => (
  <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted-foreground">
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="h-1 w-6 rounded-full bg-bar/70" /> платить більшість
    </span>
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="h-3 w-0.5 bg-foreground/70" /> звичайна ціна
    </span>
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="size-3 rounded-full bg-primary" /> {what}
    </span>
  </p>
)

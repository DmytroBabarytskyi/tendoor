import { cn } from '@/lib/utils'

/** Знак Tendoor: літера T, ніжка якої — прочинені двері (Ten + door). Той самий знак у public/favicon.svg. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden>
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <rect x="5.5" y="5.5" width="21" height="5" rx="1.2" className="fill-primary-foreground" />
      <path d="M10.7 12.6 21.3 15.2V27H10.7Z" className="fill-primary-foreground" />
      <circle cx="18.2" cy="20.8" r="1.5" className="fill-primary" />
    </svg>
  )
}

export default function Logo({ className, subtitle = true }: { className?: string; subtitle?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark />
      <div className="leading-none">
        <div className="font-serif text-xl font-semibold tracking-tight">Tendoor</div>
        {subtitle && <div className="mt-1 text-[11px] text-muted-foreground">цінові аномалії закупівель</div>}
      </div>
    </div>
  )
}

import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Спільна ширина шапки, вмісту й підвалу. */
export const WRAP = 'mx-auto w-full max-w-6xl px-4 sm:px-6'
export const TITLE = 'text-[2rem] leading-[1.12] font-semibold text-balance sm:text-5xl'

/** Темна смуга з заголовком екрана: продовжує шапку. */
export const Stage = ({ children, className }: { children: ReactNode; className?: string }) => (
  <section className="stage print:bg-transparent print:text-black">
    <div className={cn(WRAP, 'pt-6 pb-8 sm:pt-10 sm:pb-12', className)}>{children}</div>
  </section>
)

export const Lead = ({ children }: { children: ReactNode }) => <p className="mt-3 max-w-2xl text-muted-foreground sm:text-lg">{children}</p>

export const Body = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn(WRAP, 'py-6 sm:py-10', className)}>{children}</div>

export const Back = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} className="-ml-1 inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline print:hidden">
    <ArrowLeft className="size-4" /> {children}
  </a>
)

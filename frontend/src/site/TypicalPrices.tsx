import { ChevronDown, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { int, money, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { findProducts, type Product } from './data'
import PriceCheck from './PriceCheck'

const FIRST = 6
const MORE = 20

/** Довідник звичайних цін і порівняння з власною; замовників тут не названо. */
export default function TypicalPrices({ products }: { products: Product[] }) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(FIRST)
  const [open, setOpen] = useState('')
  const found = useMemo(() => findProducts(products, query), [products, query])
  const visible = found.slice(0, limit)

  return (
    <section aria-labelledby="typical-title" id="typical" className="scroll-mt-4">
      <h2 id="typical-title" className="text-2xl font-semibold">
        Перевірте свою ціну
      </h2>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Знайдіть продукт, впишіть ціну зі свого договору чи пропозиції й побачите її серед цін інших замовників. Вказана тут звичайна ціна –
        серединна: половина замовників платить менше, половина – більше.
      </p>
      <label className="relative mt-4 block">
        <span className="sr-only">Пошук продукту</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(FIRST)
          }}
          placeholder="Наприклад, масло вершкове"
          className="h-11 bg-card pl-9"
        />
      </label>
      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        {visible.length ? (
          <ul>
            {visible.map((p) => (
              <Row key={p.name} p={p} open={open === p.name} onToggle={() => setOpen(open === p.name ? '' : p.name)} />
            ))}
          </ul>
        ) : (
          <p className="p-8 text-center text-muted-foreground">
            Не знайшли. Спробуйте коротше слово, наприклад «молок». Свіжих овочів, фруктів і яєць у довіднику немає.
          </p>
        )}
      </div>
      {visible.length < found.length && (
        <div className="mt-4 text-center">
          <Button variant="outline" className="h-11" onClick={() => setLimit(limit + MORE)}>
            Показати ще
          </Button>
        </div>
      )}
    </section>
  )
}

function Row({ p, open, onToggle }: { p: Product; open: boolean; onToggle: () => void }) {
  return (
    <li className="border-b last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="grid w-full gap-x-8 gap-y-2 px-4 py-4 text-left outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset sm:px-6 md:grid-cols-[minmax(0,1fr)_24rem]"
      >
        <span className="min-w-0">
          <span className="block font-medium break-words">{p.name}</span>
          <span className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-primary">
            {open ? 'Згорнути' : 'Порівняти свою ціну'}
            <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
          </span>
        </span>
        <span className="block space-y-2">
          {p.prices.map((v) => (
            <span key={`${v.unit}${v.vat}`} className="block tabular">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-lg font-semibold">
                  {money(v.median)}{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    грн/{unitShort(v.unit)} {v.vat ? 'з ПДВ' : 'без ПДВ'}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground">замовників: {int(v.buyers)}</span>
              </span>
              <span className="block text-sm text-muted-foreground">
                більшість цін – від {money(v.low)} до {money(v.high)} грн
              </span>
            </span>
          ))}
        </span>
      </button>
      {open && <PriceCheck product={p} />}
    </li>
  )
}

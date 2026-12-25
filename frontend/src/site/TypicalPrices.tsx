import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { int, money, unitShort } from '@/lib/format'
import { findProducts, type Product } from './data'

const FIRST = 6
const MORE = 20

/** Довідник: скільки зазвичай платять за товар, без назв замовників. */
export default function TypicalPrices({ products }: { products: Product[] }) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(FIRST)
  const found = useMemo(() => findProducts(products, query), [products, query])
  const visible = found.slice(0, limit)

  return (
    <section aria-labelledby="typical-title" id="typical" className="scroll-mt-4">
      <h2 id="typical-title" className="text-2xl font-semibold">
        Скільки зазвичай платять
      </h2>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Знайдіть продукт і порівняйте з ціною у своєму договорі: з ПДВ чи без, як у ньому вказано. Половина замовників платить менше за вказану ціну, половина – більше.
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
              <Row key={p.name} p={p} />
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

function Row({ p }: { p: Product }) {
  return (
    <li className="grid gap-x-8 gap-y-2 border-b px-4 py-4 last:border-b-0 sm:px-6 md:grid-cols-[minmax(0,1fr)_24rem]">
      <span className="font-medium break-words">{p.name}</span>
      <ul className="space-y-2">
        {p.prices.map((v) => {
          const unit = unitShort(v.unit)
          return (
            <li key={`${v.unit}${v.vat}`} className="tabular">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-lg font-semibold">
                  {money(v.median)}{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    грн/{unit} {v.vat ? 'з ПДВ' : 'без ПДВ'}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground">замовників: {int(v.buyers)}</span>
              </div>
              <div className="text-sm text-muted-foreground">
                більшість цін – від {money(v.low)} до {money(v.high)} грн
              </div>
            </li>
          )
        })}
      </ul>
    </li>
  )
}

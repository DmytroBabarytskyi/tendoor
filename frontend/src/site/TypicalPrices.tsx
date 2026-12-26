import { ChevronRight, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { money, unitShort } from '@/lib/format'
import { findProducts, mainPrice, plural, productHash, splitPack, type Product } from './data'
import PriceCheck from './PriceCheck'

const FIRST = 8
const MORE = 20

/** Перевірка власної ціни: спершу вибір продукту, потім форма. Замовників тут не названо. */
export default function TypicalPrices({ products, selected }: { products: Product[]; selected?: string }) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(FIRST)
  const { text, pack } = useMemo(() => splitPack(query), [query])
  const found = useMemo(() => findProducts(products, text), [products, text])
  const visible = found.slice(0, limit)
  const product = products.find((p) => p.name === selected)

  if (product) return <PriceCheck key={product.name} product={product} initial={pack} />

  return (
    <>
      <h1 className="text-3xl leading-tight font-semibold text-balance sm:text-4xl">Чи звичайна ця ціна?</h1>
      <p className="mt-2 text-muted-foreground sm:text-lg">Порівняйте ціну продукту з тим, скільки платять школи, садочки й лікарні за відкритими даними Prozorro.</p>
      <label className="relative mt-5 block">
        <span className="sr-only">Що купуєте?</span>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(FIRST)
          }}
          placeholder="Наприклад, масло"
          className="h-14 border-foreground/50 bg-card pl-12 text-lg md:text-lg"
        />
      </label>
      {selected && <p className="mt-4 text-sm">Цього продукту вже немає в списку. Знайдіть схожий.</p>}
      {text && found.length > 2 && <p className="mt-4 text-sm text-muted-foreground">Не знаєте, що вибрати? Беріть продукт, у якого більше замовників.</p>}
      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        {visible.length ? (
          <ul>
            {visible.map((p) => {
              const v = mainPrice(p)
              return (
                <li key={p.name} className="border-b last:border-b-0">
                  <a href={productHash(p.name)} className="flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium break-words">{p.name}</span>
                      <span className="block text-sm text-muted-foreground tabular">
                        {v.vat ? 'з ПДВ' : 'без ПДВ'}, {v.buyers} {plural(v.buyers, 'замовник', 'замовники', 'замовників')}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-muted-foreground tabular">
                      <span className="font-semibold text-foreground">{money(v.median)}</span> грн/{unitShort(v.unit)}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </a>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="p-6 text-muted-foreground">Такого продукту поки немає. Спробуйте іншу назву, наприклад «крупа гречана». Свіжі овочі й фрукти, крім картоплі, та яйця поки не порівнюємо.</p>
        )}
      </div>
      {visible.length < found.length && (
        <Button variant="outline" className="mt-4 h-11 w-full" onClick={() => setLimit(limit + MORE)}>
          Показати ще
        </Button>
      )}
    </>
  )
}

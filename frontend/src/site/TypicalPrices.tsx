import { ArrowRight, ChevronRight, Search } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { money, unitShort } from '@/lib/format'
import { findProducts, mainPrice, plural, productHash, splitPack, type Product, type SiteData } from './data'
import PriceChart, { Spark } from './PriceChart'
import PriceCheck from './PriceCheck'
import { Body, Lead, Stage, TITLE } from './Stage'

const FIRST = 8
const MORE = 20
const EXAMPLE = 'Масло вершкове' // графік на головній, доки нічого не шукали

const FRESH = /яблу|груш|банан|апельсин|мандарин|морк|капуст|цибул|буряк|огір|помідор|перец[ьц]ь? солод|яйц|яєц/i
const NO_FRESH = 'Свіжих овочів і фруктів, крім картоплі, та яєць у порівнянні немає.'

/** Заголовок головної; доки дані завантажуються, місце під пошук і графік уже зайняте, щоб сторінка не стрибала. */
export const CheckIntro = ({ search, chart }: { search?: ReactNode; chart?: ReactNode }) => (
  <Stage className="grid gap-x-16 gap-y-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center lg:pt-14 lg:pb-16">
    <div>
      <h1 className={TITLE}>Чи звичайна ця ціна?</h1>
      <Lead>Порівняйте ціну продукту з тим, скільки платять школи, садочки й лікарні за відкритими даними Prozorro.</Lead>
      <div className="mt-6 h-14">{search}</div>
    </div>
    {chart !== null && <div className="min-h-48 lg:min-h-80">{chart}</div>}
  </Stage>
)

/** Живий графік поруч із пошуком: показує знайдений продукт або той, на який навели. */
function Featured({ product }: { product: Product }) {
  const v = mainPrice(product)
  const unit = unitShort(v.unit)
  return (
    <a href={productHash(product.name)} className="group block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60">
      <span className="flex items-end justify-between gap-6">
        <span className="min-w-0">
          <span className="line-clamp-2 font-medium break-words sm:text-lg">{product.name}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground tabular">
            {v.buyers} {plural(v.buyers, 'замовник', 'замовники', 'замовників')}, ціна {v.vat ? 'з\u00a0ПДВ' : 'без\u00a0ПДВ'}
          </span>
        </span>
        <span className="shrink-0 text-right whitespace-nowrap text-muted-foreground tabular">
          <span className="font-serif text-4xl leading-none font-semibold text-foreground sm:text-5xl">{money(v.median)}</span> грн/{unit}
        </span>
      </span>
      <span className="mt-4 block">
        <PriceChart chart={v.chart} low={v.low} median={v.median} high={v.high} className="h-20 sm:h-32 lg:h-48" caption="" />
      </span>
      <span className="flex items-center justify-between gap-4 text-sm text-muted-foreground tabular">
        <span>
          Більшість платить від {money(v.low)} до {money(v.high)} грн
        </span>
        <ArrowRight className="size-5 shrink-0 text-primary transition-transform group-hover:translate-x-1" />
      </span>
    </a>
  )
}

/** Перевірка власної ціни: спершу вибір продукту, потім форма. Замовників тут не названо. */
export default function TypicalPrices({ products, period, selected, variant, children }: { products: Product[]; period: Pick<SiteData, 'from' | 'to'>; selected?: string; variant?: string; children?: ReactNode }) {
  const [typed, setTyped] = useState<string>()
  const [limit, setLimit] = useState(FIRST)
  const [pointed, setPointed] = useState<Product>()
  const product = products.find((p) => p.name === selected)
  // посилання на товар, який перейменовано чи прибрано: одразу показуємо схожі
  const query = typed ?? (product ? '' : (selected ?? ''))
  const { text, pack } = useMemo(() => splitPack(query), [query])
  const found = useMemo(() => findProducts(products, text), [products, text])
  const visible = found.slice(0, limit)
  // з кількох варіантів назви новачкові підкажемо той, за яким порівняння найнадійніше
  const most = text && found.length > 2 ? Math.max(...found.map((p) => mainPrice(p).buyers)) : 0

  if (product) return <PriceCheck key={product.name + variant} product={product} period={period} initial={pack} variant={variant} />

  // нічого не знайшли – чужий графік поруч лише збиває
  const featured = pointed ?? (text ? found[0] : (products.find((p) => p.name === EXAMPLE) ?? products[0]))

  return (
    <>
      <CheckIntro
        search={
          <label className="relative block">
            <span className="sr-only">Що купуєте?</span>
            <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => {
                setTyped(e.target.value)
                setPointed(undefined)
                setLimit(FIRST)
              }}
              placeholder="Наприклад, масло"
              className="h-14 border-foreground/50 bg-card pl-12 text-lg md:text-lg"
            />
          </label>
        }
        chart={featured ? <Featured product={featured} /> : null}
      />
      <Body>
        {selected && typed === undefined && <p className="mb-4">Цієї назви в списку немає. {visible.length ? 'Ось схожі продукти.' : 'Знайдіть схожий.'}</p>}
        {visible.length > 0 && FRESH.test(text) && <p className="mb-4">{NO_FRESH}</p>}
        {visible.length > 0 ? (
          <>
            <h2 className="text-xl font-semibold sm:text-2xl">
              <span role="status">{text ? `Знайдено: ${found.length}` : 'Купують найчастіше'}</span>
            </h2>
            <ul className="mt-3 grid gap-x-10 border-t lg:grid-cols-2" onPointerLeave={() => setPointed(undefined)}>
              {visible.map((p) => {
                const v = mainPrice(p)
                return (
                  <li key={p.name} className="border-b">
                    <a
                      href={productHash(p.name)}
                      onPointerEnter={(e) => e.pointerType === 'mouse' && setPointed(p)}
                      onFocus={() => setPointed(p)}
                      className="flex h-full min-h-18 items-center gap-3 py-3 outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset sm:gap-5 sm:px-3"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-3 font-medium break-words">{p.name}</span>
                        <span className="block text-sm text-muted-foreground tabular">
                          {v.buyers === most && <strong className="font-medium text-foreground">Найчастіше купують. </strong>}
                          {v.buyers} {plural(v.buyers, 'замовник', 'замовники', 'замовників')}, {v.vat ? 'з\u00a0ПДВ' : 'без\u00a0ПДВ'}
                        </span>
                      </span>
                      <Spark chart={v.chart} median={v.median} className="h-8 w-14 shrink-0 sm:w-28" />
                      <span className="w-20 shrink-0 text-right leading-tight tabular sm:w-24">
                        <span className="block text-lg font-semibold">{money(v.median)}</span>
                        <span className="text-sm text-muted-foreground">грн/{unitShort(v.unit)}</span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground max-sm:hidden" />
                    </a>
                  </li>
                )
              })}
            </ul>
          </>
        ) : (
          <div className="space-y-3 rounded-xl border bg-card p-6">
            <p className="font-medium" role="status">
              Продукту «{text}» у порівнянні немає.
            </p>
            <p className="text-muted-foreground">
              Тут лише продукти, які за останні два місяці можна надійно порівняти. {NO_FRESH} Спробуйте одне коротке слово, наприклад «філе».
            </p>
            <p className="text-muted-foreground">
              Інші джерела:{' '}
              <a className="underline underline-offset-4" href="https://bi.prozorro.org/sense/app/d2a05d5b-1042-4302-afb7-8dc34042bbf5/overview" target="_blank" rel="noreferrer">
                ціни в аналітиці BI Prozorro
              </a>{' '}
              і{' '}
              <a className="underline underline-offset-4" href="https://index.minfin.com.ua/ua/markets/product-prices/" target="_blank" rel="noreferrer">
                середні ціни в магазинах за даними Держстату
              </a>
              .
            </p>
          </div>
        )}
        {visible.length < found.length && (
          <Button variant="outline" className="mt-5 h-11 w-full sm:w-auto sm:px-8" onClick={() => setLimit(limit + MORE)}>
            Показати ще
          </Button>
        )}
        {children}
      </Body>
    </>
  )
}

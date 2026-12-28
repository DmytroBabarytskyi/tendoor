import { ChartScatter, CircleCheck, Link2, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react'
import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { money, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { analysisHash, keyOf } from './analysis'
import CopyButton, { actionClass } from './CopyButton'
import { checkPrice, mainPrice, parseNumber, plural, priceNote, productHash, type Pack, type Product, type SiteData } from './data'
import PriceChart from './PriceChart'
import { Back, Body, Stage, TITLE } from './Stage'

const SMALL: Record<string, string> = { KGM: 'г', LTR: 'мл' }
const PACKS: Record<string, Pack[]> = {
  KGM: [{ size: '1', small: false }, { size: '500', small: true }, { size: '200', small: true }],
  LTR: [{ size: '1', small: false }, { size: '900', small: true }, { size: '500', small: true }],
}
const chip = 'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'

/** Порівняння власної ціни з цінами інших замовників. Усе рахується в браузері, введене нікуди не надсилається. */
export default function PriceCheck({ product, period, initial, variant }: { product: Product; period: Pick<SiteData, 'from' | 'to'>; initial?: Pack; variant?: string }) {
  const id = useId()
  const [index, setIndex] = useState(() => {
    const asked = product.prices.findIndex((p) => `${p.unit}-${p.vat ? 1 : 0}` === variant)
    return asked < 0 ? product.prices.indexOf(mainPrice(product)) : asked
  })
  const [paid, setPaid] = useState('')
  const [pack, setPack] = useState<Pack>(initial ?? { size: '1', small: false })
  const v = product.prices[index]
  const unit = unitShort(v.unit)
  const sameUnit = product.prices.every((p) => p.unit === v.unit)
  const [sum, size] = [parseNumber(paid), parseNumber(pack.size)]
  const url = `${location.origin}${location.pathname}${productHash(product.name, product.prices.length > 1 ? v : undefined)}`
  const price = sum && size ? sum / (pack.small ? size / 1000 : size) : undefined

  return (
    <>
      <Stage className="sm:pt-6">
        <Back href="#check">Усі продукти</Back>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
          <h1 className={cn(TITLE, 'max-w-3xl break-words', product.name.length > 40 && 'text-2xl sm:text-3xl')}>{product.name}</h1>
          <p className="text-muted-foreground tabular">
            <span className="block">Звичайна ціна {v.vat ? 'з ПДВ' : 'без ПДВ'}</span>
            <span className="font-serif text-5xl leading-tight font-semibold text-foreground sm:text-6xl">{money(v.median)}</span> грн/{unit}
          </p>
        </div>
      </Stage>
      <Body className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)] lg:items-start">
        <div className="rounded-xl border bg-card p-4 sm:p-6">
          <div className="flex gap-x-3 sm:gap-x-4">
            <label className="min-w-0 flex-1 sm:max-w-40">
              <span className="mb-1 block font-medium">Ваша ціна, грн</span>
              <Input inputMode="decimal" autoComplete="off" value={paid} onChange={(e) => setPaid(e.target.value)} aria-invalid={(paid.trim() !== '' && !sum) || undefined} className="h-12 border-foreground/50 text-lg md:text-lg" />
            </label>
            <div>
              <label htmlFor={`${id}size`} className="mb-1 block font-medium">
                За скільки?
              </label>
              <div className="flex items-center gap-2">
                <Input id={`${id}size`} inputMode="decimal" autoComplete="off" value={pack.size} onChange={(e) => setPack({ ...pack, size: e.target.value })} aria-invalid={!size || undefined} className="h-12 w-18 border-foreground/50 text-lg md:text-lg" />
                <select aria-label="Одиниця" value={pack.small ? 's' : 'b'} onChange={(e) => setPack({ ...pack, small: e.target.value === 's' })} className="h-12 rounded-md border border-foreground/50 bg-card px-3 text-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  <option value="b">{unit}</option>
                  <option value="s">{SMALL[v.unit]}</option>
                </select>
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {(PACKS[v.unit] ?? []).map((p) => {
              const on = p.size === pack.size && p.small === pack.small
              return (
                <button key={p.size} type="button" aria-pressed={on} onClick={() => setPack(p)} className={cn(chip, on ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent/50')}>
                  {p.size} {p.small ? SMALL[v.unit] : unit}
                </button>
              )
            })}
          </div>
          {product.prices.length > 1 && (
            <fieldset className="mt-3 flex flex-wrap items-center gap-x-5">
              <legend className="sr-only">Яка це ціна</legend>
              {product.prices.map((o, i) => (
                <label key={`${o.unit}${o.vat}`} className="inline-flex min-h-11 items-center gap-2">
                  <input type="radio" name={`${id}vat`} checked={i === index} onChange={() => setIndex(i)} className="size-4 accent-primary" />
                  {!sameUnit && `за ${unitShort(o.unit)} `}
                  {o.vat ? 'з ПДВ' : 'без ПДВ'}
                </label>
              ))}
            </fieldset>
          )}

          <div role="status" className="mt-4 border-t pt-4">
            {price ? <Result price={price} v={v} unit={unit} /> : <p className="text-muted-foreground">{paid.trim() ? 'Впишіть числа, більші за нуль, наприклад 48,50.' : 'Впишіть ціну, і тут з’явиться відповідь.'}</p>}
          </div>
          {product.prices.length > 1 && (
            <p className="mt-3 text-sm text-muted-foreground">Виберіть ПДВ та одиницю, як у вашій пропозиції чи договорі: ці ціни порівнюємо окремо. «Без ПДВ» зазвичай означає повну ціну постачальника, який не є платником ПДВ: додавати 20 % не треба.</p>
          )}
        </div>
        <div className="min-w-0">
          <PriceChart chart={v.chart} low={v.low} median={v.median} high={v.high} price={price} label="ваша" className="h-36 sm:h-56" />
          <p className="mt-4 tabular">
            Більшість платить від {money(v.low)} до {money(v.high)} грн за {unit}. У порівнянні {v.buyers} {plural(v.buyers, 'замовник', 'замовники', 'замовників')} за останні два місяці.
          </p>
          {v.trend && (
            <p className="mt-2 tabular">
              Останні 30 днів – {money(v.trend[1])} грн, попередні 30 – {money(v.trend[0])} грн.{' '}
              <span className="text-muted-foreground">Це не прогноз: замовники в ці місяці могли бути різні.</span>
            </p>
          )}
          <p className="mt-2 text-sm text-muted-foreground">Це орієнтир: якість, доставка й обсяг можуть відрізнятися. Введене залишається у вашому браузері.</p>
          <div className="mt-4 flex flex-wrap gap-x-6 border-t pt-2">
            <CopyButton text={() => priceNote(product, v, period, url, price)}>Скопіювати довідку про ціну</CopyButton>
            <CopyButton text={() => url} icon={<Link2 className="size-4" />}>
              Скопіювати посилання
            </CopyButton>
            <a href={analysisHash({ product: keyOf({ name: product.name, unit: v.unit, vat: v.vat }) })} className={actionClass}>
              <ChartScatter className="size-4" /> Усі закупівлі на графіку
            </a>
          </div>
        </div>
      </Body>
    </>
  )
}

const ANSWER = {
  above: { title: 'Дорожче, ніж зазвичай', color: 'text-primary', Icon: TrendingUp },
  upper: { title: 'У звичайних межах, але ближче до верхньої', color: 'text-success', Icon: CircleCheck },
  usual: { title: 'Ціна звичайна', color: 'text-success', Icon: CircleCheck },
  below: { title: 'Дешевше, ніж зазвичай', color: 'text-info', Icon: TrendingDown },
}
const answerClass = 'answer flex items-start gap-2.5 font-serif text-2xl leading-tight font-semibold'

function Result({ price, v, unit }: { price: number; v: Product['prices'][number]; unit: string }) {
  const r = checkPrice(v, price)
  if (r.level === 'doubt')
    return (
      <>
        <p className={cn(answerClass, 'text-warning')}>
          <TriangleAlert aria-hidden className="mt-0.5 size-6 shrink-0" />
          {unit === 'л' ? 'Перевірте об’єм' : 'Перевірте вагу'}
        </p>
        <p className="mt-2 tabular">
          Виходить {money(price)} грн за {unit}, а зазвичай {money(v.median)}. Можливо, це ціна за упаковку? Тоді виберіть вище, скільки в ній{' '}
          {unit === 'л' ? 'мілілітрів' : 'грамів'}.
        </p>
      </>
    )
  const { title, color, Icon } = ANSWER[r.level]
  return (
    <>
      <p key={r.level} className={cn(answerClass, color)}>
        <Icon aria-hidden className="mt-0.5 size-6 shrink-0" />
        {title}
      </p>
      <p className="mt-2 tabular">
        У вас {money(price)} грн за {unit}. Більшість платить від {money(v.low)} до {money(v.high)}. {r.text}
      </p>
    </>
  )
}

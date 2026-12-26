import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { money, num, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { UNIT_DOUBT_RATIO, checkPrice, parseNumber, type Product } from './data'
import PriceChart from './PriceChart'

const TITLE = { above: 'Вища, ніж зазвичай', usual: 'У звичайних межах', below: 'Нижча, ніж зазвичай' }

/** Порівняння власної ціни з цінами інших замовників. Усе рахується в браузері, введене нікуди не надсилається. */
export default function PriceCheck({ product }: { product: Product }) {
  const id = useId()
  const [index, setIndex] = useState(0)
  const [paid, setPaid] = useState('')
  const [pack, setPack] = useState('1')
  const v = product.prices[index]
  const unit = unitShort(v.unit)
  const [sum, size] = [parseNumber(paid), parseNumber(pack)]
  const price = sum && size ? sum / size : undefined
  const result = price ? checkPrice(v, price) : undefined

  return (
    <div className="space-y-5 bg-muted/40 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-36 text-sm">
          <span className="mb-1 block">Ваша ціна, грн</span>
          <Input inputMode="decimal" autoComplete="off" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder={money(v.median)} aria-invalid={(paid.trim() !== '' && !sum) || undefined} className="h-11 bg-card" />
        </label>
        <label className="w-36 text-sm">
          <span className="mb-1 block">За скільки {unit}</span>
          <Input inputMode="decimal" autoComplete="off" value={pack} onChange={(e) => setPack(e.target.value)} aria-describedby={id} aria-invalid={!size || undefined} className="h-11 bg-card" />
        </label>
        {product.prices.length > 1 ? (
          <fieldset className="flex flex-wrap gap-x-4">
            <legend className="sr-only">Яку ціну порівнюємо</legend>
            {product.prices.map((o, i) => (
              <label key={`${o.unit}${o.vat}`} className="inline-flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name={id + 'v'} checked={i === index} onChange={() => setIndex(i)} className="size-4 accent-primary" />
                грн/{unitShort(o.unit)} {o.vat ? 'з ПДВ' : 'без ПДВ'}
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="flex min-h-11 items-center text-sm">Порівнюємо ціни {v.vat ? 'з ПДВ' : 'без ПДВ'}</p>
        )}
      </div>
      <p id={id} className="text-sm text-muted-foreground">
        Якщо ціна за упаковку, впишіть її вагу чи об’єм: для пачки 200 г це 0,2.
      </p>
      <div role="status">
        {price && result ? (
          <>
            <p className="text-lg font-semibold">{TITLE[result.level]}</p>
            <p className="mt-1 max-w-prose text-sm tabular">
              Ваша ціна – {money(price)} грн/{unit}, звичайна – {money(v.median)} грн/{unit}
              {result.ratio >= 1.1 && ` (ваша вища в ${num(result.ratio)} раза)`}. {result.text}
            </p>
            {(result.ratio >= UNIT_DOUBT_RATIO || result.ratio <= 1 / UNIT_DOUBT_RATIO) && <p className="mt-1 text-sm">Різниця дуже велика. Перевірте, чи правильно вказано вагу або об’єм упаковки.</p>}
          </>
        ) : (
          <p className={cn('text-sm', paid.trim() === '' && 'text-muted-foreground')}>
            {paid.trim() === '' ? 'Впишіть ціну, щоб побачити її серед цін інших замовників.' : 'Впишіть числа, більші за нуль, наприклад 48,50.'}
          </p>
        )}
      </div>
      <PriceChart chart={v.chart} median={v.median} price={price} unit={unit} label="ваша ціна" />
      <p className="max-w-prose text-sm text-muted-foreground">
        Це орієнтир, а не оцінка вашої закупівлі: якість, фасування, доставка й обсяг можуть відрізнятися. Введене залишається у вашому браузері.
      </p>
    </div>
  )
}

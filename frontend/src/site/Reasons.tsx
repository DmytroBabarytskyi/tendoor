import type { Factor } from './data'

const NAMES: Record<string, string> = {
  price: 'Різниця в ціні зі схожими товарами',
  peers: 'Кількість схожих закупівель і розкид їхніх цін',
  text: 'Наскільки опис схожий на інші',
  unit: 'Одиниця виміру, фасування й джерело ціни',
  volume: 'Обсяг і дата закупівлі',
}

/** Бал моделі й те, що його підняло або знизило. */
export default function Reasons({ score, factors }: { score: number; factors: Factor[] }) {
  const max = Math.max(1, ...factors.map((f) => Math.abs(f.points)))
  return (
    <div>
      <p className="max-w-prose">
        Модель оцінила, наскільки ціна виділяється серед схожих: <strong className="tabular">{score} зі 100</strong>. Це не ймовірність порушення.
        Нижче – що підняло (+) або знизило (−) оцінку.
      </p>
      <ul className="mt-3 max-w-xl space-y-2">
        {factors.map((f) => (
          <li key={f.name} className="grid grid-cols-[minmax(0,1fr)_5rem_2.5rem] items-center gap-3">
            <span>{NAMES[f.name] ?? f.name}</span>
            <span className="h-2 rounded-full bg-foreground/10">
              <span className={`block h-full rounded-full ${f.points > 0 ? 'bg-primary' : 'bg-foreground/40'}`} style={{ width: `${(100 * Math.abs(f.points)) / max}%` }} />
            </span>
            <span className="text-right font-medium tabular">
              {f.points > 0 ? '+' : '−'}
              {Math.abs(f.points)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

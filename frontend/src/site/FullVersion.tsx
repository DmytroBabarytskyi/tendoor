import { SITE } from './config'
import analysis from './full/analysis.webp'
import overview from './full/overview.webp'
import review from './full/review.webp'
import verdicts from './full/verdicts.webp'

const STEPS = [
  {
    title: 'База закупівель',
    text: 'Система завантажує закупівлі з Prozorro за вибраний період і зводить ціни за упаковку до ціни за кілограм або літр.',
    image: overview,
    size: [1600, 925],
    alt: 'Екран огляду: кількість закупівель, товарів, замовників і останні аналізи',
  },
  {
    title: 'Аналіз будь-якої категорії',
    text: 'Аналітик обирає товари й період. Система ділить їх на групи схожих і показує ціни, які вибиваються, – і вищі, і нижчі.',
    image: analysis,
    size: [1600, 1139],
    alt: 'Результат аналізу: групи товарів і графік, де незвичні ціни позначено трикутниками',
  },
  {
    title: 'Пояснення кожного сигналу',
    text: 'Для кожної ціни видно, що саме вплинуло на оцінку. Аудитор не мусить вірити моделі на слово.',
    image: review,
    size: [1200, 1090],
    alt: 'Розгляд позиції: перелік чинників і їхній внесок в оцінку',
  },
  {
    title: 'Висновок робить людина',
    text: 'Аудитор переглядає сигнал і записує висновок, інший аудитор його погоджує. Історія змін зберігається, звіт вивантажується в Excel.',
    image: verdicts,
    size: [1600, 1036],
    alt: 'Список перевірок зі станом, висновком і причиною',
  },
] as const

const link = 'text-primary underline-offset-4 hover:underline'

/** Огляд робочого місця аудитора: знімки екрана замість сервера, який довелося б утримувати. */
export default function FullVersion() {
  return (
    <section>
      <h1 className="text-3xl leading-tight font-semibold text-balance sm:text-4xl">Повна версія для аудиторів</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground sm:text-lg">
        Цей сайт – спрощена частина Tendoor. Повна система – робоче місце для тих, хто перевіряє закупівлі: з ролями, висновками й журналом дій.
      </p>
      <ol className="mt-10 space-y-14">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <h2 className="text-xl font-semibold sm:text-2xl">
              {i + 1}. {s.title}
            </h2>
            <p className="mt-2 max-w-2xl text-muted-foreground">{s.text}</p>
            <a href={s.image} target="_blank" rel="noreferrer" className="mt-4 block" aria-label={`${s.title}: відкрити знімок екрана`}>
              <img src={s.image} alt={s.alt} width={s.size[0]} height={s.size[1]} loading={i ? 'lazy' : undefined} className="h-auto w-full rounded-xl border shadow-sm" />
            </a>
          </li>
        ))}
      </ol>
      <h2 className="mt-14 text-xl font-semibold sm:text-2xl">Наскільки точно це працює</h2>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Метод перевірено на 16 103 товарах із Prozorro. Серед перших 100 сигналів 98 % оцінених підтвердила незалежна розмітка; для звичайного
        статистичного правила – 65 %. Розмічали мовні моделі за письмовим протоколом. Подробиці – у{' '}
        <a className={link} href={SITE.paperUrl} target="_blank" rel="noreferrer">
          науковій роботі
        </a>{' '}
        (англійською).
      </p>
      <h2 className="mt-10 text-xl font-semibold sm:text-2xl">Як спробувати</h2>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Код відкритий і безкоштовний: систему можна запустити на власному комп’ютері або сервері за інструкцією на{' '}
        <a className={link} href={SITE.repoUrl} target="_blank" rel="noreferrer">
          GitHub
        </a>
        . Знімки зроблено з навчальними обліковими записами.
      </p>
    </section>
  )
}

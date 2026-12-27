import { SITE } from './config'
import verdicts from './full/verdicts.webp'

const link = 'text-primary underline-offset-4 hover:underline'

/** Чим повна система відрізняється від сайту. Знімок – лише того, що без сервера не показати наживо. */
export default function FullVersion() {
  return (
    <section>
      <h1 className="text-3xl leading-tight font-semibold text-balance sm:text-4xl">Повна версія для аудиторів</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground sm:text-lg">
        Цей сайт – частина Tendoor. Повна система – робоче місце для тих, хто перевіряє закупівлі: з ролями, висновками й журналом дій.
      </p>
      <h2 className="mt-10 text-xl font-semibold sm:text-2xl">Що можна спробувати тут</h2>
      <ul className="mt-2 max-w-2xl list-disc space-y-2 pl-5 text-muted-foreground">
        <li>
          <a className={link} href="#analysis">
            Графік цін
          </a>{' '}
          за продуктом, областю й періодом та огляд бази.
        </li>
        <li>
          <a className={link} href="#records">
            Записи з вищими цінами
          </a>
          : у кожному видно, що вплинуло на оцінку.
        </li>
      </ul>
      <h2 className="mt-10 text-xl font-semibold sm:text-2xl">Що є лише в повній версії</h2>
      <ul className="mt-2 max-w-2xl list-disc space-y-2 pl-5 text-muted-foreground">
        <li>Аналіз будь-якої категорії товарів за вибраний період, а не лише продуктів за 60 днів.</li>
        <li>Висновки: один аудитор переглядає сигнал і записує рішення, інший його погоджує.</li>
        <li>Історія змін і звіти в Excel.</li>
      </ul>
      <a href={verdicts} target="_blank" rel="noreferrer" className="mt-5 block" aria-label="Висновки аудиторів: відкрити знімок екрана">
        <img src={verdicts} alt="Список перевірок зі станом, висновком і причиною" width={1600} height={1036} className="h-auto w-full rounded-xl border shadow-sm" />
      </a>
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
        . Знімок зроблено з навчальними обліковими записами.
      </p>
    </section>
  )
}

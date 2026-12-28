import { SITE } from './config'
import { Body, Lead, Stage, TITLE } from './Stage'

const link = 'text-primary underline underline-offset-4'

export const ACCURACY =
  'Метод перевірено на 16 103 товарах із Prozorro. Серед перших 100 сигналів 98 % оцінених підтвердила незалежна розмітка; для звичайного статистичного правила – 65 %. Розмічали мовні моделі за письмовим протоколом.'

/** Чим повна система відрізняється від сайту. */
export default function FullVersion() {
  return (
    <>
      <Stage>
        <h1 className={TITLE}>Повна версія для аудиторів</h1>
        <Lead>Цей сайт – частина Tendoor. Повна система – робоче місце для тих, хто перевіряє закупівлі: з ролями, висновками й журналом дій.</Lead>
      </Stage>
      <Body className="[&>h2:first-child]:mt-0">
        <h2 className="mt-10 text-xl font-semibold sm:text-2xl">Наскільки точно це працює</h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          {ACCURACY} Подробиці – у{' '}
          <a className={link} href={SITE.paperUrl} target="_blank" rel="noreferrer">
            науковій роботі
          </a>{' '}
          (англійською).
        </p>
        <h2 className="mt-10 text-xl font-semibold sm:text-2xl">Що доступно на цьому сайті</h2>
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
          <li>Аналіз будь-якої категорії товарів за вибраний період, а не лише продуктів харчування.</li>
          <li>Висновки: один аудитор переглядає сигнал і записує рішення, інший його погоджує.</li>
          <li>Історія змін і звіти в Excel.</li>
        </ul>
        <h2 className="mt-10 text-xl font-semibold sm:text-2xl">Як спробувати</h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Код відкритий і безкоштовний: систему можна запустити на власному комп’ютері або сервері за інструкцією на{' '}
          <a className={link} href={SITE.repoUrl} target="_blank" rel="noreferrer">
            GitHub
          </a>
          .
        </p>
      </Body>
    </>
  )
}

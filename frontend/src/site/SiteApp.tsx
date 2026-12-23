import { Heart, Moon, Search, Sun } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Logo from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { date, int } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useTheme } from '@/theme/context'
import AnomalyRow from './AnomalyRow'
import { SITE } from './config'
import { select, staleDays, type Filters, type SiteData, type Sort } from './data'

const PAGE = 25
const selectClass =
  'h-9 rounded-md border border-input bg-card px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm'

const hashId = () => decodeURIComponent(location.hash.slice(1))

export default function SiteApp() {
  const [data, setData] = useState<SiteData | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    // no-cache: браузер щоразу звіряє версію, тож нові дані видно одразу після оновлення
    fetch('./data.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setData)
      .catch(() => setFailed(true))
  }, [])

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6">
      <Header />
      <main>
        <section className="py-8 sm:py-12">
          <h1 className="max-w-3xl text-3xl leading-tight font-semibold text-balance sm:text-4xl">
            Ціни на продукти в публічних закупівлях
          </h1>
          <p className="mt-4 max-w-2xl text-muted-foreground sm:text-lg">
            Tendoor автоматично порівнює ціни на продукти з однаковим описом у договорах із Prozorro. Різниця в ціні не означає порушення: у неї
            може бути звичайна причина, а розрахунок може помилятися.
          </p>
          {data && <Freshness data={data} />}
        </section>
        {failed && <p className="rounded-lg border bg-card p-6">Не вдалося завантажити дані. Оновіть сторінку трохи пізніше.</p>}
        {!data && !failed && (
          <p className="p-6 text-muted-foreground" role="status">
            Завантаження…
          </p>
        )}
        {data && (
          <>
            <Disclaimer className="mb-6" />
            <Browser data={data} />
          </>
        )}
        <About />
      </main>
      <Footer />
    </div>
  )
}

function Header() {
  const { resolved, setTheme } = useTheme()
  const dark = resolved === 'dark'
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b py-4">
      <Logo subtitle={false} />
      <div className="flex items-center gap-1">
        <Button asChild variant="ghost" size="sm">
          <a href="#about">Як це працює</a>
        </Button>
        <Button asChild variant="ghost" size="sm" className="max-sm:hidden">
          <a href="#fix">Повідомити про неточність</a>
        </Button>
        <Button variant="ghost" size="icon" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Світла тема' : 'Темна тема'}>
          {dark ? <Sun /> : <Moon />}
        </Button>
      </div>
    </header>
  )
}

function Freshness({ data }: { data: SiteData }) {
  const [now] = useState(() => new Date())
  const stale = staleDays(data.to, now)
  return (
    <p className="mt-4 text-sm text-muted-foreground tabular">
      {int(data.items)} позицій із закупівель, завершених з {date(data.from)} до {date(data.to)}.
      {stale > 3 && <strong className="ml-1 font-medium text-warning">Дані не оновлювалися {stale} дн.</strong>}
    </p>
  )
}

function Browser({ data }: { data: SiteData }) {
  const linked = useMemo(() => data.anomalies.find((a) => a.id === hashId()), [data])
  const [filters, setFilters] = useState<Filters>({ query: '', region: '', sort: 'date' })
  const [openId, setOpenId] = useState<string | null>(linked?.id ?? null)
  const [limit, setLimit] = useState(PAGE)

  const found = useMemo(() => select(data.anomalies, filters), [data, filters])
  // позиція за посиланням може бути далеко в списку — показуємо його до неї включно
  const linkedIndex = linked ? found.indexOf(linked) : -1
  const visible = found.slice(0, Math.max(limit, linkedIndex + 1))
  const regions = useMemo(() => [...new Set(data.anomalies.map((a) => a.region).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uk')), [data])

  useEffect(() => {
    if (linked) document.getElementById(linked.id)?.scrollIntoView()
  }, [linked])

  const update = (part: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...part }))
    setLimit(PAGE)
  }
  const toggle = (id: string) => {
    const next = openId === id ? null : id
    setOpenId(next)
    history.replaceState(null, '', next ? `#${encodeURIComponent(next)}` : location.pathname + location.search)
  }

  return (
    <section aria-label="Порівняння цін">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Пошук</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={filters.query}
            onChange={(e) => update({ query: e.target.value })}
            placeholder="Продукт, замовник або номер закупівлі"
            className="bg-card pl-9"
          />
        </label>
        <select aria-label="Область" value={filters.region} onChange={(e) => update({ region: e.target.value })} className={cn(selectClass, 'max-w-full')}>
          <option value="">Уся Україна</option>
          {regions.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select aria-label="Сортування" value={filters.sort} onChange={(e) => update({ sort: e.target.value as Sort })} className={selectClass}>
          <option value="date">Спершу нові</option>
          <option value="diff">Різниця в грн</option>
          <option value="ratio">Різниця в разах</option>
        </select>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        {visible.length ? (
          <ul>
            {visible.map((a) => (
              <AnomalyRow key={a.id} a={a} open={openId === a.id} onToggle={() => toggle(a.id)} />
            ))}
          </ul>
        ) : (
          <p className="p-8 text-center text-muted-foreground">Нічого не знайдено. Спробуйте інший запит або область.</p>
        )}
      </div>
      {visible.length < found.length && (
        <div className="mt-4 text-center">
          <Button variant="outline" onClick={() => setLimit(visible.length + PAGE)}>
            Показати ще
          </Button>
        </div>
      )}
    </section>
  )
}

const link = 'text-primary underline-offset-4 hover:underline'

function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cn('max-w-3xl border-l-2 border-primary pl-4 text-sm', className)}>
      Це автоматичне порівняння відкритих даних, кожен запис вручну не перевіряється. Воно не є висновком про порушення, переплату чи чиюсь
      вину. Перш ніж робити висновки або поширювати, перегляньте документи в Prozorro.
    </p>
  )
}

function Topic({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-4">
      <h3 className="text-lg font-semibold">{title}</h3>
      <div className="mt-1.5 space-y-2 text-muted-foreground">{children}</div>
    </div>
  )
}

const External = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className={link} href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
)

function About() {
  const mail = (
    <a className={link} href={`mailto:${SITE.contactEmail}`}>
      {SITE.contactEmail}
    </a>
  )
  return (
    <section id="about" className="scroll-mt-4 py-14">
      <h2 className="text-2xl font-semibold">Як це працює</h2>
      <div className="mt-6 grid gap-x-10 gap-y-7 md:grid-cols-2">
        <Topic title="Звідки дані">
          <p>
            З відкритих даних <External href="https://prozorro.gov.ua">Prozorro</External>: завершені закупівлі продуктів харчування (ДК 021, розділ
            15) за останні 60 днів. Ціну вказано за договором. Подальші зміни договору та фактичну оплату не враховано.
          </p>
          <p>Закупівлі військових не показуємо.</p>
        </Topic>
        <Topic title="Як рахуємо медіану">
          <p>
            Беремо інших замовників із таким самим описом товару, зводимо ціни до кілограма або літра й знаходимо середину: у половини ціна нижча, у
            половини вища. Ціни з ПДВ і без нього не змішуємо.
          </p>
          <p>Показуємо ціни, які в 1,5–5 разів вищі за медіану. Якщо порівняти надійно немає з чим, запису не буде.</p>
        </Topic>
        <Topic title="Чому ціни відрізняються">
          <p>
            Алгоритм бачить лише короткий опис. Він не знає про якість, умови доставки, віддаленість громади чи особливі вимоги, а замовник міг
            помилитися, коли вносив дані.
          </p>
        </Topic>
        <Topic title="Метод і код відкриті">
          <p>
            Основу методу описано в <External href={SITE.paperUrl}>науковому препринті</External>, а код є на{' '}
            <External href={SITE.repoUrl}>GitHub</External>.
          </p>
        </Topic>
        <Topic title="Знайшли неточність?" id="fix">
          <p>
            Напишіть на {mail}: посилання на запис, що не так і, якщо є, документ. На час перевірки ми приховаємо запис і відповімо протягом 5
            робочих днів. Якщо помилка підтвердиться, виправимо або приберемо запис.
          </p>
          <p>Замовник може надіслати коротке пояснення, і ми додамо його до запису.</p>
        </Topic>
        <Topic title="Приватність">
          <p>
            Ми не використовуємо cookie й аналітику. Вибір теми зберігається лише у вашому браузері. Сайт розміщено на GitHub Pages: GitHub записує
            IP-адреси відвідувачів для безпеки.
          </p>
          <p>Якщо в описі закупівлі є ваші персональні дані, напишіть нам, і ми їх приберемо.</p>
        </Topic>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="space-y-6 border-t py-8 text-sm text-muted-foreground">
      <Disclaimer />
      <div className="flex flex-wrap items-center justify-between gap-6">
        <div>
          <p className="text-foreground tabular">Сервер коштував {int(SITE.serverCostTotal)} грн (разом)</p>
          <p className="tabular">{int(SITE.serverCostMonthly)} грн у місяць</p>
        </div>
        <p className="max-w-sm">
          Особистий некомерційний проєкт. Не пов'язаний із Prozorro й не є позицією університету чи співавторів препринта.
        </p>
        {SITE.donateUrl && (
          <Button asChild>
            <a href={SITE.donateUrl} target="_blank" rel="noreferrer">
              <Heart /> Підтримати
            </a>
          </Button>
        )}
      </div>
    </footer>
  )
}

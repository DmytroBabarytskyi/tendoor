import { Download, Heart, Moon, Search, Sun } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Logo from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { date, int, unitShort } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useTheme } from '@/theme/context'
import AnomalyRow from './AnomalyRow'
import { SITE } from './config'
import { CATEGORIES, NO_FILTERS, UNIT_DOUBT_RATIO, isSiteData, select, staleDays, type Filters, type SiteData, type Sort } from './data'
import TypicalPrices from './TypicalPrices'

const PAGE = 25
const selectClass =
  'h-11 min-w-0 rounded-md border border-input bg-card px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm'

const hashId = () => {
  try {
    return decodeURIComponent(location.hash.slice(1))
  } catch {
    return '' // пошкоджене посилання
  }
}

export default function SiteApp() {
  const [data, setData] = useState<SiteData | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    // no-cache: браузер щоразу звіряє версію, тож нові дані видно одразу після оновлення
    fetch('./data.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => (isSiteData(d) ? setData(d) : Promise.reject(new Error('data.json'))))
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
            Дізнайтеся, за скільки школи, лікарні та громади купують продукти. Tendoor автоматично порівнює ціни в договорах із Prozorro.
          </p>
          {data && <Freshness data={data} />}
          {data && (
            <p className="mt-2 flex flex-wrap gap-x-6">
              <a href="#typical" className={cn(link, 'inline-flex min-h-11 items-center font-medium')}>
                Перевірити свою ціну ↓
              </a>
              <a href="#records" className={cn(link, 'inline-flex min-h-11 items-center font-medium')}>
                Знайти свою школу або область ↓
              </a>
              <a href="./tendoor.xlsx" download={`tendoor-${data.to}.xlsx`} className={cn(link, 'inline-flex min-h-11 items-center gap-1.5 font-medium')}>
                <Download className="size-4" /> Завантажити таблицю Excel
              </a>
            </p>
          )}
        </section>
        {failed && <p className="rounded-lg border bg-card p-6">Не вдалося завантажити дані. Оновіть сторінку трохи пізніше.</p>}
        {!data && !failed && (
          <p className="p-6 text-muted-foreground" role="status">
            Завантаження…
          </p>
        )}
        {data && (
          <>
            <TypicalPrices products={data.typical} />
            <h2 id="records" className="mt-14 scroll-mt-4 text-2xl font-semibold">Ціни, помітно вищі за звичайні</h2>
            <Disclaimer className="mt-4 mb-6" />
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
        <Button asChild variant="ghost" size="sm" className="h-11">
          <a href="#about">Як це працює</a>
        </Button>
        <Button asChild variant="ghost" size="sm" className="h-11 max-sm:hidden">
          <a href="#fix">Повідомити про неточність</a>
        </Button>
        <Button variant="ghost" size="icon" className="size-11" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Світла тема' : 'Темна тема'}>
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
      {int(data.items)} товарів у закупівлях, завершених з {date(data.from)} до {date(data.to)}.
      {stale > 3 && <strong className="ml-1 font-medium text-warning">Дані не оновлювалися {stale} дн.</strong>}
    </p>
  )
}

function Browser({ data }: { data: SiteData }) {
  const linked = useMemo(() => data.anomalies.find((a) => a.id === hashId()), [data])
  const [filters, setFilters] = useState(NO_FILTERS)
  const [openId, setOpenId] = useState<string | null>(linked?.id ?? null)
  const [limit, setLimit] = useState(PAGE)

  const all = useMemo(() => select(data.anomalies, filters, data.to), [data, filters])
  const found = all.filter((a) => a.ratio < UNIT_DOUBT_RATIO)
  const doubtful = all.filter((a) => a.ratio >= UNIT_DOUBT_RATIO)
  // позиція за посиланням може бути далеко в списку — показуємо його до неї включно
  const linkedIndex = linked ? found.indexOf(linked) : -1
  const visible = found.slice(0, Math.max(limit, linkedIndex + 1))
  const regions = useMemo(() => [...new Set(data.anomalies.map((a) => a.region).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uk')), [data])

  const categories = useMemo(() => [...new Set(data.anomalies.map((a) => a.category))].sort(), [data])
  const filtered = Boolean(filters.query || filters.region || filters.category || filters.unit || filters.days)

  useEffect(() => {
    // розділи #about і #fix опиняються на місці лише після завантаження даних
    document.getElementById(hashId())?.scrollIntoView()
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
      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center">
        <label className="relative col-span-2 min-w-56 flex-1">
          <span className="sr-only">Пошук</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={filters.query}
            onChange={(e) => update({ query: e.target.value })}
            placeholder="Продукт, заклад або номер"
            className="h-11 bg-card pl-9"
          />
        </label>
        <select aria-label="Область" value={filters.region} onChange={(e) => update({ region: e.target.value })} className={cn(selectClass, 'max-w-full')}>
          <option value="">Уся Україна</option>
          {regions.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select aria-label="Продукти" value={filters.category} onChange={(e) => update({ category: e.target.value })} className={cn(selectClass, 'max-w-full')}>
          <option value="">Усі продукти</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {CATEGORIES[c] ?? `ДК ${c}`}
            </option>
          ))}
        </select>
        <select aria-label="Період" value={filters.days} onChange={(e) => update({ days: Number(e.target.value) })} className={selectClass}>
          <option value={0}>Усі {data.days} днів</option>
          <option value={30}>Останні 30 днів</option>
          <option value={7}>Останні 7 днів</option>
        </select>
        <select aria-label="Одиниця виміру" value={filters.unit} onChange={(e) => update({ unit: e.target.value })} className={selectClass}>
          <option value="">кг і л</option>
          {['KGM', 'LTR'].map((u) => (
            <option key={u} value={u}>
              лише {unitShort(u)}
            </option>
          ))}
        </select>
        <select aria-label="Сортування" value={filters.sort} onChange={(e) => update({ sort: e.target.value as Sort })} className={cn(selectClass, 'max-sm:col-span-2')}>
          <option value="date">Спершу нові</option>
          <option value="diff">Різниця в грн</option>
          <option value="ratio">Різниця в разах</option>
          <option value="score">Бал незвичності</option>
        </select>
      </div>

      <p className="mt-3 text-sm text-muted-foreground tabular" role="status">
        Знайдено: {int(all.length)}.
        {filtered && (
          <button type="button" className={cn(link, 'mx-2 min-h-11 font-medium')} onClick={() => update({ ...NO_FILTERS, sort: filters.sort })}>
            Скинути фільтри
          </button>
        )}{' '}
        На шкалі: сіра смуга – більшість цін, риска – звичайна ціна, крапка – ціна в цьому договорі.
      </p>
      <div className="mt-2 overflow-hidden rounded-xl border bg-card">
        {visible.length ? (
          <ul>
            {visible.map((a) => (
              <AnomalyRow key={a.id} a={a} open={openId === a.id} onToggle={() => toggle(a.id)} />
            ))}
          </ul>
        ) : (
          <p className="p-8 text-center text-muted-foreground">{doubtful.length ? 'Дивіться нижче, у розділі «Можлива помилка в даних». ' : 'У цьому списку такого немає. '}Тут лише ціни, помітно вищі за звичайні, за останні 60 днів. Спробуйте одне слово з назви закладу або села.</p>
        )}
      </div>
      {visible.length < found.length && (
        <div className="mt-4 text-center">
          <Button variant="outline" className="h-11" onClick={() => setLimit(visible.length + PAGE)}>
            Показати ще
          </Button>
        </div>
      )}
      {doubtful.length > 0 && (
        <details className="mt-8" open={(linked && doubtful.includes(linked)) || !found.length || undefined}>
          <summary className="flex min-h-11 cursor-pointer items-center text-lg font-semibold">Можлива помилка в даних: {int(doubtful.length)}</summary>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Тут ціна вища за звичайну від 3 разів. Часто це означає, що замовник указав ціну за упаковку як ціну за кілограм або літр.
          </p>
          <ul className="mt-4 overflow-hidden rounded-xl border bg-card">
            {doubtful.map((a) => (
              <AnomalyRow key={a.id} a={a} open={openId === a.id} onToggle={() => toggle(a.id)} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

const link = 'text-primary underline-offset-4 hover:underline'

function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cn('max-w-3xl border-l-2 border-primary pl-4 text-sm', className)}>
      Це автоматичне порівняння відкритих даних. Ціну в кожному записі звірено з договором у Prozorro, але вручну записи не переглядаються.
      Порівняння не є висновком про порушення, переплату чи чиюсь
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
            15) за останні 60 днів. Ціну вказано за договором. Показані записи звіряємо з чинними договорами під час кожного
            оновлення. Фактичну оплату не враховано.
          </p>
          <p>Не показуємо закупівлі військових, правоохоронців, рятувальників, енергетичних об’єктів і лікарень прифронтових областей.</p>
        </Topic>
        <Topic title="Як рахуємо звичайну ціну">
          <p>
            Беремо замовників із таким самим описом товару, зводимо ціни до кілограма або літра й знаходимо середину: у половини ціна нижча, у
            половини вища. Це медіана. Ціни з ПДВ і без нього не змішуємо.
          </p>
          <p>У список потрапляють ціни, які в 1,5–5 разів вищі за медіану. Різницю від 3 разів показуємо окремо:
            там може бути помилка в даних. Тип продукту у фільтрі – за кодом ДК 021, який указав замовник. Якщо надійно порівняти ні з чим, ціну
            не показуємо.</p>
        </Topic>
        <Topic title="Чому ціни відрізняються">
          <p>
            Алгоритм бачить лише короткий опис. Він не знає про якість, умови доставки, віддаленість громади чи особливі вимоги, а замовник міг
            помилитися, коли вносив дані.
          </p>
        </Topic>
        <Topic title="Метод і код відкриті">
          <p>
            Основу методу описано в <External href={SITE.paperUrl}>науковій роботі</External> (англійською), а код є на{' '}
            <External href={SITE.repoUrl}>GitHub</External>.
          </p>
        </Topic>
        <Topic title="Знайшли неточність?" id="fix">
          <p>
            Напишіть на {mail}: посилання на запис, що не так і, якщо є, документ. Відповімо протягом 5 робочих днів. Якщо пише сам замовник або є документ, на час
            перевірки приховаємо запис. Якщо помилка підтвердиться, виправимо або приберемо запис.
          </p>
          <p>Замовник може надіслати коротке пояснення, і ми додамо його до запису.</p>
        </Topic>
        <Topic title="Приватність">
          <p>
            Ми не використовуємо cookie й аналітику. Вибір теми зберігається лише у вашому браузері. Сайт розміщено на GitHub Pages: GitHub записує
            IP-адреси відвідувачів для безпеки.
          </p>
          <p>Листи використовуємо лише для розгляду звернення.</p>
          <p>Якщо в описі закупівлі є ваші персональні дані, напишіть нам, і ми їх приберемо.</p>
        </Topic>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="space-y-6 border-t py-8 text-sm text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-6">
        <div>
          <p className="text-foreground tabular">Сервер коштував {int(SITE.serverCostTotal)} грн (разом)</p>
          <p className="tabular">{int(SITE.serverCostMonthly)} грн у місяць</p>
        </div>
        <p className="max-w-sm">
          Незалежний некомерційний проєкт. Не пов’язаний із Prozorro чи державними органами.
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

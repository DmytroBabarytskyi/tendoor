import { ArrowRight, Download, Heart, Link2, Moon, Search, Sun } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import Logo from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { date, int } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useTheme } from '@/theme/context'
import AnomalyRow, { Record } from './AnomalyRow'
import { SITE } from './config'
import CopyButton, { actionClass } from './CopyButton'
import { CATEGORIES, NO_FILTERS, explanations, isSiteData, plural, route, recordsHash, select, staleDays, type Filters, type SiteData, type Sort, type View } from './data'
import BuyerPrices from './BuyerPrices'
import FullVersion, { ACCURACY } from './FullVersion'
import { useFile } from './load'
import { ErrorBoundary, LoadFailed } from './LoadFailed'
import { announceScreen, enterScreen } from './screen'
import { RulerKey } from './PriceRuler'
import { Back, Body, Lead, Stage, TITLE, WRAP } from './Stage'
import TypicalPrices, { CheckIntro } from './TypicalPrices'

// графіки важать більше за решту сайту: завантажуємо їх лише для цього екрана
const loadAnalysis = () => import('./AnalysisScreen')
const Analysis = lazy(loadAnalysis)
// за прямим посиланням не чекаємо, доки завантажаться дані
if (location.hash.startsWith('#analysis')) loadAnalysis().catch(() => {})

const PAGE = 25
const selectClass =
  'h-11 w-full min-w-0 rounded-md border border-foreground/50 bg-card px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm'

// рахуємо переходи, а не порівнюємо адреси: фільтри змінюють адресу без переходу
let visits = 0
const opened = Date.now()
const OLD = 6 * 3_600_000 // сайт оновлюється двічі на добу: у давно відкритій вкладці беремо нові дані й код
const getVisits = () => visits
const onVisit = (changed: () => void) => {
  const listen = () => {
    if (Date.now() - opened > OLD && navigator.onLine) return location.reload()
    visits++
    changed()
  }
  addEventListener('hashchange', listen)
  return () => removeEventListener('hashchange', listen)
}

export default function SiteApp() {
  const { data, failed } = useFile('./data.json', isSiteData)
  const visit = useSyncExternalStore(onVisit, getVisits)
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- адресу перечитуємо після кожного переходу
  const { view, id, product, variant, buyer, filters, query } = useMemo(() => route(location.hash), [visit])

  const ready = Boolean(data) || view === 'about' || view === 'full'
  // до малювання: коротший екран сам зсунув би прокрутку, і місце попереднього загубилося б
  useLayoutEffect(() => {
    const target = id && document.getElementById(id)
    if (!ready) return
    enterScreen(target || null)
    announceScreen()
  }, [visit, id, ready])

  return (
    <div className="flex min-h-dvh flex-col">
      <Header view={view} />
      <main className="flex-1">
        {data && view !== 'about' && view !== 'full' && <Stale to={data.to} />}
        {view === 'about' && <About />}
        {view === 'full' && <FullVersion />}
        {!ready && view === 'check' && !product && <CheckIntro />}
        {!ready && !id && !buyer && LOADING[view] && (
          <Stage>
            <h1 className={TITLE}>{LOADING[view]}</h1>
          </Stage>
        )}
        {!ready && <Body>{failed ? <LoadFailed /> : <Loading />}</Body>}
        {data && view === 'check' && (
          <TypicalPrices products={data.typical} period={data} selected={product} variant={variant}>
            <a href="#buyers" className="group mt-10 flex min-h-20 items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4 hover:border-primary">
              <span>
                <span className="block font-serif text-xl font-semibold">Подивитися ціни своєї школи чи садочка</span>
                <span className="mt-1 block text-muted-foreground">Знайдіть заклад за назвою чи містом.</span>
              </span>
              <ArrowRight className="size-6 shrink-0 text-primary transition-transform group-hover:translate-x-1" />
            </a>
            <Freshness data={data} />
          </TypicalPrices>
        )}
        {data && view === 'buyers' && <BuyerPrices anomalies={data.anomalies} selected={buyer} />}
        {data && view === 'analysis' && (
          <>
            <Stage>
              <h1 className={TITLE}>{LOADING.analysis}</h1>
              <Lead>Кожна точка – закупівля. Оберіть продукт, область і період та подивіться, які ціни відрізняються від звичайних.</Lead>
            </Stage>
            <Body className="pt-1 sm:pt-3">
              <ErrorBoundary key={visit} fallback={<LoadFailed />}>
                <Suspense fallback={<Loading />}>
                  <Analysis data={data} query={query ?? ''} />
                </Suspense>
              </ErrorBoundary>
            </Body>
          </>
        )}
        {/* key: кожен перехід читає фільтри з адреси заново */}
        {data && view === 'records' && !id && <Records key={visit} data={data} initial={filters ?? NO_FILTERS} />}
        {data && view === 'records' && id && <LinkedRecord data={data} id={id} />}
      </main>
      <Footer />
    </div>
  )
}

/** Заголовки екранів, видні ще до завантаження даних. */
const LOADING: Partial<Record<View, string>> = {
  records: 'Де ціни вищі за звичайні',
  analysis: 'Аналіз цін',
  buyers: 'Скільки платить ваш заклад?',
}

const Loading = () => (
  <p className="py-6 text-muted-foreground" role="status">
    Завантаження…
  </p>
)

const TABS: { view: View; title: string }[] = [
  { view: 'check', title: 'Моя ціна' },
  { view: 'buyers', title: 'Мій заклад' },
  { view: 'records', title: 'Вищі ціни' },
  { view: 'analysis', title: 'Аналіз' },
  { view: 'about', title: 'Про сайт' },
]

function Header({ view }: { view: View }) {
  const { resolved, setTheme } = useTheme()
  const dark = resolved === 'dark'
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    // на телефоні вкладки не вміщаються: поточна має бути видна (без зсуву самої сторінки)
    const tab = nav.current?.querySelector<HTMLElement>('[aria-current]')
    if (nav.current && tab) nav.current.scrollLeft = tab.offsetLeft - nav.current.offsetLeft - 16
  }, [view])
  return (
    <header className="border-b print:hidden">
      <div className={cn(WRAP, 'flex flex-wrap items-center justify-between gap-x-6 pt-3 sm:items-stretch sm:pt-0')}>
        <a href="#check" className="flex items-center pb-3 sm:py-4" aria-label="Tendoor, на початок">
          <Logo subtitle={false} />
        </a>
        <Button variant="ghost" size="icon" className="-mr-3 mb-3 size-11 sm:order-last sm:my-auto" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Світла тема' : 'Темна тема'}>
          {dark ? <Sun /> : <Moon />}
        </Button>
        <nav ref={nav} aria-label="Розділи" className="-mb-px flex w-full justify-between gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:ml-auto sm:w-auto sm:gap-7">
          {TABS.map((t) => (
            <a
              key={t.view}
              href={`#${t.view}`}
              aria-current={t.view === view ? 'page' : undefined}
              className={cn(
                // на телефоні п’ять вкладок не вміщаються; посилання є й унизу сторінки
                t.view === 'analysis' && view !== 'analysis' && 'max-sm:hidden',
                'flex min-h-12 items-center border-b-2 text-[0.9375rem] font-medium whitespace-nowrap',
                t.view === view ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t.title}
            </a>
          ))}
        </nav>
      </div>
    </header>
  )
}

/** Застарілі дані видно на кожному екрані з цінами: люди приходять і за прямими посиланнями. */
function Stale({ to }: { to: string }) {
  const [now] = useState(() => new Date())
  const days = staleDays(to, now)
  if (days <= 3) return null
  return (
    <p className={cn(WRAP, 'border-b border-warning bg-card py-3 text-sm')} role="status">
      Дані не оновлювалися {days} {plural(days, 'день', 'дні', 'днів')}: показано закупівлі до {date(to)}.
    </p>
  )
}

function Freshness({ data }: { data: SiteData }) {
  return (
    <p className="mt-6 text-sm text-muted-foreground tabular">
      Дані Prozorro: {int(data.items)} товарів у закупівлях з {date(data.from)} до {date(data.to)}.
    </p>
  )
}

function LinkedRecord({ data, id }: { data: SiteData; id: string }) {
  const record = data.anomalies.find((a) => a.id === id)
  if (record) return <Record a={record} />
  return (
    <Stage className="sm:pt-6">
      <Back href="#records">Усі вищі ціни</Back>
      <h1 className={cn(TITLE, 'mt-2')}>Цього запису вже немає</h1>
      <Lead>Можливо, він застарів, договір змінили або запис прибрали.</Lead>
    </Stage>
  )
}

type Saved = { limit?: number; open?: string | null } | null

function Records({ data, initial }: { data: SiteData; initial: Filters }) {
  // «Назад» повертає той самий список: фільтри – в адресі, решта – у записі історії браузера
  const [saved] = useState(() => history.state as Saved)
  const [filters, setFilters] = useState(initial)
  const [openId, setOpenId] = useState<string | null>(saved?.open ?? null)
  const [limit, setLimit] = useState(saved?.limit ?? PAGE)
  useEffect(() => {
    // не на кожну літеру: Safari обмежує кількість змін адреси
    const t = setTimeout(() => history.replaceState({ ...history.state, limit, open: openId }, '', recordsHash(filters)), 200)
    return () => clearTimeout(t)
  }, [filters, limit, openId])

  const all = useMemo(() => select(data.anomalies, filters, data.to), [data, filters])
  const found = all.filter((a) => !explanations(a).length)
  const explained = all.filter((a) => explanations(a).length)
  const visible = found.slice(0, limit)
  const regions = useMemo(() => {
    const count = new Map(data.regions.map((r) => [r, 0]))
    for (const a of data.anomalies) if (a.region && !explanations(a).length) count.set(a.region, (count.get(a.region) ?? 0) + 1)
    return [...count].sort((a, b) => a[0].localeCompare(b[0], 'uk'))
  }, [data])
  const categories = useMemo(() => [...new Set(data.anomalies.map((a) => a.category))].sort(), [data])
  const extra = Number(Boolean(filters.category)) + Number(filters.days > 0)
  const filtered = recordsHash({ ...filters, sort: NO_FILTERS.sort }) !== '#records'

  const update = (part: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...part }))
    setLimit(PAGE)
  }
  const more = useRef<HTMLDetailsElement>(null)
  const showExplained = () => {
    if (!more.current) return
    more.current.open = true
    more.current.scrollIntoView()
    more.current.querySelector('summary')?.focus({ preventScroll: true })
  }
  const toggle = (id: string) => setOpenId(openId === id ? null : id)

  return (
    <>
      <Stage>
        <h1 className={TITLE}>{LOADING.records}</h1>
        <Lead>
          Договори за останні два місяці, де продукт коштує щонайменше в 1,5 раза дорожче, ніж в інших. Вища ціна не є доказом порушення: перш ніж
          робити висновки, перегляньте документи в Prozorro.
        </Lead>
      </Stage>
      <Body>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,1fr)_14rem_12rem]">
          <label className="relative col-span-2 md:col-span-1">
            <span className="sr-only">Пошук</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={filters.query} onChange={(e) => update({ query: e.target.value })} placeholder="Продукт, заклад або місто" className="h-11 border-foreground/50 bg-card pl-9" />
          </label>
          <select aria-label="Область" value={filters.region} onChange={(e) => update({ region: e.target.value })} className={selectClass}>
            <option value="">Уся Україна</option>
            {filters.region && !regions.some(([r]) => r === filters.region) && <option>{filters.region}</option>}
            {regions.map(([r, n]) => (
              <option key={r} value={r}>
                {r}
                {n > 0 && ` (${n})`}
              </option>
            ))}
          </select>
          <select aria-label="Сортування" value={filters.sort} onChange={(e) => update({ sort: e.target.value as Sort })} className={selectClass}>
            <option value="diff">Різниця, грн</option>
            <option value="ratio">Різниця, разів</option>
            <option value="date">Спершу нові</option>
          </select>
        </div>
        <details className="mt-1">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-primary">Більше фільтрів{extra > 0 && ` (${extra})`}</summary>
          <div className="grid grid-cols-1 gap-3 pb-2 sm:grid-cols-[18rem_12rem]">
            <select aria-label="Продукти" value={filters.category} onChange={(e) => update({ category: e.target.value })} className={selectClass}>
              <option value="">Усі продукти</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {CATEGORIES[c] ?? `ДК ${c}`}
                </option>
              ))}
            </select>
            <select aria-label="Період" value={filters.days} onChange={(e) => update({ days: Number(e.target.value) })} className={selectClass}>
              <option value={0}>За весь період</option>
              <option value={30}>За 30 днів</option>
              <option value={7}>За тиждень</option>
            </select>
          </div>
        </details>

        <div className="flex flex-wrap items-center justify-between gap-x-6">
          <p className="text-sm text-muted-foreground tabular" role="status">
            {explained.length ? 'Причину різниці не визначено' : 'Договорів'}: {int(found.length)}.
            {explained.length > 0 && (
              <>
                {' '}
                <button type="button" className={cn(link, 'min-h-11 cursor-pointer')} onClick={showExplained}>
                  З імовірним поясненням: {int(explained.length)}
                </button>
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-x-6 text-sm">
            {filtered && all.length > 0 && (
              <CopyButton text={() => `${location.origin}${location.pathname}${recordsHash(filters)}`} icon={<Link2 className="size-4" />}>
                Посилання на добірку
              </CopyButton>
            )}
            <a href="./tendoor.xlsx" download={`tendoor-${data.to}.xlsx`} className={actionClass}>
              <Download className="size-4" /> {filtered ? 'Завантажити Excel (уся Україна)' : 'Завантажити все в Excel'}
            </a>
          </div>
        </div>

        {visible.length > 0 && (
          <div className="mt-2 mb-3">
            <RulerKey what="цей договір" />
          </div>
        )}
        {visible.length > 0 && (
          <ul className="overflow-hidden rounded-xl border bg-card">
            {visible.map((a) => (
              <AnomalyRow key={a.id} a={a} open={openId === a.id} onToggle={() => toggle(a.id)} />
            ))}
          </ul>
        )}
        {!all.length && (
          <div className="space-y-3 rounded-xl border bg-card p-6">
            <p className="font-medium">{filters.region && !filters.query ? `${filters.region}: таких записів немає.` : 'У списку вищих цін такого немає.'}</p>
            <p className="text-muted-foreground">
              Це не означає, що всі ціни звичайні: тут лише договори, які вдалося надійно порівняти. Решту цін закладу шукайте на екрані{' '}
              <a className={link} href="#buyers">
                «Мій заклад»
              </a>
              .
            </p>
            <Button variant="outline" className="h-11" onClick={() => update({ ...NO_FILTERS, sort: filters.sort })}>
              Показати всі договори
            </Button>
          </div>
        )}
        {visible.length < found.length && (
          <Button variant="outline" className="mt-4 h-11 w-full" onClick={() => setLimit(visible.length + PAGE)}>
            Показати ще
          </Button>
        )}
        {explained.length > 0 && (
          <details ref={more} className="mt-8 scroll-mt-4" open={!found.length || explained.some((a) => a.id === openId) || undefined}>
            <summary className="min-h-11 cursor-pointer content-center text-lg font-semibold text-primary">Записи з імовірним поясненням ({int(explained.length)})</summary>
            <p className="max-w-3xl text-sm text-muted-foreground">
              Наприклад, макарони могли бути з твердих сортів, хоча замовник цього не вказав, або ціну за упаковку записали як ціну за кілограм. Це припущення програми за описом товару й цінами, їх видно в кожному записі.
            </p>
            <ul className="mt-4 overflow-hidden rounded-xl border bg-card">
              {explained.map((a) => (
                <AnomalyRow key={a.id} a={a} open={openId === a.id} onToggle={() => toggle(a.id)} />
              ))}
            </ul>
          </details>
        )}
      </Body>
    </>
  )
}

const link = 'text-primary underline underline-offset-4'

function Topic({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-4">
      <h2 className="text-lg font-semibold">{title}</h2>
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
    <>
      <Stage>
        <h1 className={TITLE}>Як це працює</h1>
        <Lead>
          Це автоматичне порівняння відкритих даних. Ціну в кожному записі звірено з договором у Prozorro, але вручну записи не переглядаються.
          Порівняння не є висновком про порушення, переплату чи чиюсь вину.
        </Lead>
      </Stage>
      <Body>
        <div className="grid gap-x-10 gap-y-7 md:grid-cols-2">
          <Topic title="Звідки дані">
            <p>
              З відкритих даних <External href="https://prozorro.gov.ua">Prozorro</External>: завершені закупівлі продуктів харчування (ДК 021, розділ
              15) за останні 60 днів. Ціну вказано за договором. Показані записи під час кожного оновлення автоматично звіряємо з чинними договорами: чи та сама в них ціна, товар і одиниця виміру. Фактичну оплату не враховано.
            </p>
            <p>Автоматично приховуємо закупівлі військових, правоохоронців, рятувальників, енергетичних і водопровідних підприємств, залізниці, приватних компаній, а також лікарень Донецької, Запорізької, Луганської, Харківської, Херсонської областей і окремих прикордонних громад. Помітили пропущене – напишіть, приберемо.</p>
          </Topic>
          <Topic title="Як рахуємо звичайну ціну">
            <p>
              Беремо замовників зі схожим описом товару (різні написання однієї назви об’єднуємо), зводимо ціни до кілограма або літра й знаходимо середину: у половини ціна нижча, у
              половини вища. Це медіана. Ціни з ПДВ і без нього не змішуємо.
            </p>
            <p>Враховуємо лише закупівлі за останні 60 днів і щодня відкидаємо найстаріші, тож звичайна ціна змінюється разом із цінами в договорах.</p>
            <p>У список потрапляють ціни, які в 1,5–5 разів вищі за медіану. Окремо показуємо записи з імовірним поясненням: дорожчий різновид товару, середня ціна
              кількох товарів в одному рядку чи помилка в одиниці виміру. Тип продукту у фільтрі – за кодом ДК 021, який указав замовник. Якщо надійно порівняти ні з чим, ціну
              не показуємо.</p>
          </Topic>
          <Topic title="Ціни одного закладу">
            <p>
              На екрані «Мій заклад» видно всі ціни, які можна порівняти: звичайні, вищі й нижчі. Ціни, що відрізняються від звичайних у 1,5 раза й більше, показуємо там
              лише після звірки з чинним договором. Заклади розрізняємо за назвою та областю, а в новіших закупівлях – за кодом ЄДРПОУ.
            </p>
          </Topic>
          <Topic title="Чим це відрізняється від BI Prozorro">
            <p>
              Аналітика <External href="https://bi.prozorro.org/sense/app/d2a05d5b-1042-4302-afb7-8dc34042bbf5/overview">BI Prozorro</External> теж показує медіанні ціни, має
              більше товарів і фільтрів, зокрема свіжі овочі та яйця. Tendoor порівнює товари за описами в закупівлях, одразу каже, чи звичайна ваша ціна, і показує ціни
              окремого закладу.
            </p>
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
          <Topic title="Наскільки точно це працює">
            <p>{ACCURACY}</p>
            <p>
              <a className={link} href="#full">
                Повна версія для аудиторів
              </a>
            </p>
          </Topic>
          <Topic title="Знайшли неточність?" id="fix">
            <p>
              Напишіть на {mail}: посилання на запис, що не так і, якщо є, документ. Відповімо протягом 5 робочих днів. Якщо ви замовник, пишіть з офіційної адреси закладу або додайте документ: на час перевірки приховаємо запис. Якщо помилка підтвердиться, виправимо або приберемо запис.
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
            <p>
              <a className={link} href="./umovy.html">
                Умови використання й політика конфіденційності
              </a>
            </p>
          </Topic>
        </div>
      </Body>
    </>
  )
}

function Footer() {
  return (
    <footer className="border-t print:hidden">
      <div className={cn(WRAP, 'grid gap-x-12 gap-y-8 py-10 text-sm text-muted-foreground md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_auto]')}>
        <div>
          <Logo subtitle={false} className="text-foreground" />
          <p className="mt-4 max-w-xs">Незалежний некомерційний проєкт. Не пов’язаний із Prozorro чи державними органами.</p>
        </div>
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {[
            ['./tsiny/', 'Ціни на всі продукти'],
            ['#analysis', 'Аналіз цін'],
            ['#fix', 'Повідомити про неточність'],
            ['#full', 'Повна версія'],
            ['./umovy.html', 'Умови використання'],
            ['./umovy.html#pryvatnist', 'Приватність'],
          ].map(([href, title]) => (
            <li key={href}>
              <a href={href} className="inline-flex min-h-11 items-center text-foreground underline-offset-4 hover:underline">
                {title}
              </a>
            </li>
          ))}
        </ul>
        {(SITE.serverCostTotal > 0 || SITE.donateUrl) && (
          <div>
            {SITE.serverCostTotal > 0 && (
              <>
                <p className="text-foreground tabular">Сервер коштував {int(SITE.serverCostTotal)} грн (разом)</p>
                <p className="tabular">{int(SITE.serverCostMonthly)} грн у місяць</p>
              </>
            )}
            {SITE.donateUrl && (
              <Button asChild className="mt-4">
                <a href={SITE.donateUrl} target="_blank" rel="noreferrer">
                  <Heart /> Підтримати
                </a>
              </Button>
            )}
          </div>
        )}
      </div>
    </footer>
  )
}

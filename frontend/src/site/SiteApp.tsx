import { ArrowRight, Download, Heart, Moon, Search, Sun } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import Logo from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { date, int } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useTheme } from '@/theme/context'
import AnomalyRow from './AnomalyRow'
import { SITE } from './config'
import { CATEGORIES, NO_FILTERS, UNIT_DOUBT_RATIO, isSiteData, route, select, staleDays, type Filters, type SiteData, type Sort, type View } from './data'
import BuyerPrices from './BuyerPrices'
import FullVersion from './FullVersion'
import { announceScreen } from './screen'
import TypicalPrices from './TypicalPrices'

const PAGE = 25
const selectClass =
  'h-11 w-full min-w-0 rounded-md border border-foreground/50 bg-card px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm'

const getHash = () => location.hash
const onHash = (changed: () => void) => {
  addEventListener('hashchange', changed)
  return () => removeEventListener('hashchange', changed)
}

export default function SiteApp() {
  const [data, setData] = useState<SiteData | null>(null)
  const [failed, setFailed] = useState(false)
  const hash = useSyncExternalStore(onHash, getHash)
  const { view, id, product, buyer } = useMemo(() => route(hash), [hash])

  useEffect(() => {
    // no-cache: браузер щоразу звіряє версію, тож нові дані видно одразу після оновлення
    fetch('./data.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => (isSiteData(d) ? setData(d) : Promise.reject(new Error('data.json'))))
      .catch(() => setFailed(true))
  }, [])

  const ready = Boolean(data) || view === 'about' || view === 'full'
  useEffect(() => {
    const target = id && document.getElementById(id)
    if (target) target.scrollIntoView()
    else scrollTo(0, 0)
    if (ready && !target) announceScreen()
  }, [view, id, product, buyer, ready])

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 sm:px-6">
      <Header view={view} />
      <main className="flex-1 py-6 sm:py-10">
        {view === 'about' && <About />}
        {view === 'full' && <FullVersion />}
        {!ready && failed && <p className="rounded-lg border bg-card p-6">Не вдалося завантажити дані. Оновіть сторінку трохи пізніше.</p>}
        {!ready && !failed && (
          <p className="p-6 text-muted-foreground" role="status">
            Завантаження…
          </p>
        )}
        {data && view === 'check' && (
          <div className="mx-auto max-w-2xl">
            <TypicalPrices products={data.typical} selected={product} />
            {!product && (
              <a href="#buyers" className="mt-8 flex min-h-14 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 font-medium hover:bg-accent/40">
                Подивитися ціни своєї школи чи садочка
                <ArrowRight className="size-5 shrink-0 text-primary" />
              </a>
            )}
            <Freshness data={data} />
          </div>
        )}
        {data && view === 'buyers' && (
          <div className="mx-auto max-w-2xl">
            <BuyerPrices anomalies={data.anomalies} days={data.days} selected={buyer} />
          </div>
        )}
        {/* key: посилання на інший запис відкриває його в новому списку */}
        {data && view === 'records' && <Records key={id ?? ''} data={data} linkedId={id} />}
      </main>
      <Footer />
    </div>
  )
}

const TABS: { view: View; title: string }[] = [
  { view: 'check', title: 'Моя ціна' },
  { view: 'buyers', title: 'Мій заклад' },
  { view: 'records', title: 'Вищі ціни' },
  { view: 'about', title: 'Про сайт' },
  { view: 'full', title: 'Повна версія' },
]

function Header({ view }: { view: View }) {
  const { resolved, setTheme } = useTheme()
  const dark = resolved === 'dark'
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 border-b pt-3">
      <a href="#check" className="pb-3" aria-label="Tendoor, на початок">
        <Logo subtitle={false} />
      </a>
      <Button variant="ghost" size="icon" className="mb-3 size-11 sm:order-last" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Світла тема' : 'Темна тема'}>
        {dark ? <Sun /> : <Moon />}
      </Button>
      <nav aria-label="Розділи" className="-mb-px flex w-full justify-between gap-3 overflow-x-auto sm:ml-auto sm:w-auto sm:gap-7">
        {TABS.map((t) => (
          <a
            key={t.view}
            href={`#${t.view}`}
            aria-current={t.view === view ? 'page' : undefined}
            className={cn(
              // на телефоні п’ять вкладок не вміщаються; посилання є й унизу сторінки
              t.view === 'full' && 'max-sm:hidden',
              'flex min-h-12 items-center border-b-2 text-[0.9375rem] font-medium whitespace-nowrap',
              t.view === view ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.title}
          </a>
        ))}
      </nav>
    </header>
  )
}

function Freshness({ data }: { data: SiteData }) {
  const [now] = useState(() => new Date())
  const stale = staleDays(data.to, now)
  return (
    <p className="mt-6 text-sm text-muted-foreground tabular">
      Дані Prozorro: {int(data.items)} товарів у закупівлях з {date(data.from)} до {date(data.to)}.
      {stale > 3 && <strong className="ml-1 font-medium text-warning">Дані не оновлювалися {stale} дн.</strong>}
    </p>
  )
}

function Records({ data, linkedId }: { data: SiteData; linkedId?: string }) {
  const linked = useMemo(() => data.anomalies.find((a) => a.id === linkedId), [data, linkedId])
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
  const extra = Number(Boolean(filters.category)) + Number(filters.days > 0)

  const update = (part: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...part }))
    setLimit(PAGE)
  }
  const toggle = (id: string) => {
    const next = openId === id ? null : id
    setOpenId(next)
    history.replaceState(null, '', next ? `#${encodeURIComponent(next)}` : '#records')
  }

  return (
    <>
      <h1 className="text-3xl leading-tight font-semibold text-balance sm:text-4xl">Де ціни вищі за звичайні</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Договори за {data.days} днів, де продукт коштує щонайменше в 1,5 раза дорожче, ніж в інших. Вища ціна не є доказом порушення: перш ніж
        робити висновки, перегляньте документи в Prozorro.
      </p>
      {linkedId && !linked && <p className="mt-4 rounded-lg border bg-card p-4">Цього запису вже немає: він старший за {data.days} днів або його прибрано.</p>}

      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,1fr)_14rem_12rem]">
        <label className="relative col-span-2 md:col-span-1">
          <span className="sr-only">Пошук</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={filters.query} onChange={(e) => update({ query: e.target.value })} placeholder="Продукт, заклад або місто" className="h-11 border-foreground/50 bg-card pl-9" />
        </label>
        <select aria-label="Область" value={filters.region} onChange={(e) => update({ region: e.target.value })} className={selectClass}>
          <option value="">Уся Україна</option>
          {regions.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select aria-label="Сортування" value={filters.sort} onChange={(e) => update({ sort: e.target.value as Sort })} className={selectClass}>
          <option value="diff">Різниця, грн</option>
          <option value="ratio">Різниця, разів</option>
          <option value="date">Спершу нові</option>
        </select>
      </div>
      <details className="mt-1">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-primary">Ще фільтри{extra > 0 && ` (${extra})`}</summary>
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
            <option value={0}>Усі {data.days} днів</option>
            <option value={30}>Останні 30 днів</option>
            <option value={7}>Останні 7 днів</option>
          </select>
        </div>
      </details>

      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <p className="text-sm text-muted-foreground tabular" role="status">
          Договорів: {int(found.length)}
          {doubtful.length > 0 && `. Ще ${int(doubtful.length)} з можливою помилкою в даних – унизу`}
        </p>
        <a href="./tendoor.xlsx" download={`tendoor-${data.to}.xlsx`} className={cn(link, 'inline-flex min-h-11 items-center gap-1.5 text-sm font-medium')}>
          <Download className="size-4" /> Завантажити все в Excel
        </a>
      </div>

      {visible.length > 0 && (
        <ul className="overflow-hidden rounded-xl border bg-card">
          {visible.map((a) => (
            <AnomalyRow key={a.id} a={a} open={openId === a.id} onToggle={() => toggle(a.id)} />
          ))}
        </ul>
      )}
      {!all.length && (
        <div className="space-y-3 rounded-xl border bg-card p-6">
          <p className="font-medium">У списку вищих цін такого немає.</p>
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
    </>
  )
}

const link = 'text-primary underline-offset-4 hover:underline'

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
    <section>
      <h1 className="text-3xl leading-tight font-semibold sm:text-4xl">Як це працює</h1>
      <p className="mt-4 max-w-3xl border-l-2 border-primary pl-4">
        Це автоматичне порівняння відкритих даних. Ціну в кожному записі звірено з договором у Prozorro, але вручну записи не переглядаються.
        Порівняння не є висновком про порушення, переплату чи чиюсь вину.
      </p>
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
        <Topic title="Ціни одного закладу">
          <p>
            На екрані «Мій заклад» видно всі ціни, які можна порівняти: звичайні, вищі й нижчі. Ціни, що відрізняються від звичайних у 1,5 раза й більше, показуємо там
            лише після звірки з чинним договором. Заклади розрізняємо за назвою та областю.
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
        <div className="max-w-sm">
          <p>Незалежний некомерційний проєкт. Не пов’язаний із Prozorro чи державними органами.</p>
          <p className="flex flex-wrap gap-x-6">
            <a href="#fix" className={cn(link, 'inline-flex min-h-11 items-center')}>
              Повідомити про неточність
            </a>
            <a href="#full" className={cn(link, 'inline-flex min-h-11 items-center')}>
              Повна версія
            </a>
          </p>
        </div>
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

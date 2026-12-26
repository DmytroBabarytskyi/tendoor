const NAME = 'Tendoor'
const START_TITLE = document.title
let first = true

/** Після переходу на інший екран: заголовок вкладки й фокус на заголовку, щоб зчитувач екрана його озвучив. */
export function announceScreen() {
  const h1 = document.querySelector<HTMLElement>('main h1')
  if (first) {
    first = false
    // перше відкриття без адреси екрана: фокус лишаємо браузеру
    if (!location.hash) return
  }
  document.title = h1?.textContent ? `${h1.textContent} – ${NAME}` : START_TITLE
  if (!h1 || h1.contains(document.activeElement)) return
  h1.tabIndex = -1
  h1.style.outline = 'none'
  h1.focus({ preventScroll: true })
}

/** Де було прокручено кожен відвіданий екран; номер екрана браузер зберігає разом з його адресою. */
const places = new Map<string, number>()
let current = ''
history.scrollRestoration = 'manual'
// popstate приходить, поки на екрані ще попередній вміст
addEventListener('popstate', () => current && places.set(current, scrollY))

/** «Назад» повертає на те саме місце списку, а новий екран відкривається згори. */
export function enterScreen(target: HTMLElement | null) {
  const visited = (history.state as { screen?: string } | null)?.screen
  current = visited ?? `${Date.now()}-${places.size}`
  if (!visited) history.replaceState({ ...history.state, screen: current }, '')
  const place = places.get(current)
  if (target && place === undefined) target.scrollIntoView()
  else scrollTo(0, place ?? 0)
}

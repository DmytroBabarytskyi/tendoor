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

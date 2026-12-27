import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@/theme/ThemeProvider'
import { ErrorBoundary } from './LoadFailed'
import SiteApp from './SiteApp'
import './site.css'

// згорнуті «звичайні ціни» мають потрапити й на папір, інакше видно самі вищі
let opened: HTMLDetailsElement[] = []
addEventListener('beforeprint', () => {
  opened = [...document.querySelectorAll<HTMLDetailsElement>('main details:not([open])')]
  for (const d of opened) d.open = true
})
addEventListener('afterprint', () => {
  for (const d of opened) d.open = false
})

// вкладку відкрито до оновлення сайту, і частини старого коду вже немає: один раз беремо нову версію
addEventListener('vite:preloadError', () => {
  try {
    if (Date.now() - Number(sessionStorage.getItem('reloaded')) < 60_000) return
    sessionStorage.setItem('reloaded', String(Date.now()))
    location.reload()
  } catch {
    /* сховище недоступне – лишається кнопка «Спробувати ще раз» */
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ErrorBoundary>
        <SiteApp />
      </ErrorBoundary>
    </ThemeProvider>
  </StrictMode>,
)

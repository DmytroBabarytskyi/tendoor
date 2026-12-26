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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ErrorBoundary>
        <SiteApp />
      </ErrorBoundary>
    </ThemeProvider>
  </StrictMode>,
)

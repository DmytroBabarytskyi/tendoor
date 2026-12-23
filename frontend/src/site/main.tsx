import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@/theme/ThemeProvider'
import SiteApp from './SiteApp'
import './site.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <SiteApp />
    </ThemeProvider>
  </StrictMode>,
)

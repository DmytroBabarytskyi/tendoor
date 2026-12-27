import { Component, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { SITE } from './config'

function Problem({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="space-y-3 rounded-xl border bg-card p-6" role="alert">
      <p className="font-medium">{title}</p>
      {children}
      <Button variant="outline" className="h-11" onClick={() => location.reload()}>
        Спробувати ще раз
      </Button>
    </div>
  )
}

export const LoadFailed = () => <Problem title="Не вдалося завантажити дані. Перевірте з’єднання з інтернетом." />

/** Несподіваний запис у даних не повинен лишати порожню сторінку. */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    if (this.props.fallback) return this.props.fallback
    return (
      <main className="mx-auto max-w-2xl p-4 sm:p-6">
        <Problem title="Сторінка не відкрилася через помилку.">
          <p className="text-muted-foreground">
            Якщо це повторюється, напишіть на{' '}
            <a className="text-primary underline" href={`mailto:${SITE.contactEmail}`}>
              {SITE.contactEmail}
            </a>
            .
          </p>
        </Problem>
      </main>
    )
  }
}

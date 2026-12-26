import { Check, Copy } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'

export const actionClass = 'inline-flex min-h-11 items-center gap-1.5 text-left font-medium text-primary underline-offset-4 hover:underline print:hidden'

/** Копіює текст; `text` рахуємо в момент натискання, щоб узяти поточну адресу й дату. */
export default function CopyButton({ text, icon = <Copy className="size-4" />, children }: { text: () => string; icon?: ReactNode; children: ReactNode }) {
  const [state, setState] = useState<'' | 'done' | 'failed'>('')
  useEffect(() => {
    if (!state) return
    const t = setTimeout(() => setState(''), 3000)
    return () => clearTimeout(t)
  }, [state])
  const copy = () => {
    const write = navigator.clipboard?.writeText(text()) ?? Promise.reject(new Error('clipboard'))
    write.then(() => setState('done'), () => setState('failed'))
  }
  return (
    <button type="button" className={actionClass} onClick={copy}>
      {state === 'done' ? <Check className="size-4" /> : icon}
      <span aria-live="polite">{state === 'done' ? 'Скопійовано' : state === 'failed' ? 'Браузер не дозволив скопіювати' : children}</span>
    </button>
  )
}

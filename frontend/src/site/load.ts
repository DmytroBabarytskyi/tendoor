import { useEffect, useState } from 'react'

const loaded = new Map<string, unknown>()

/** no-cache: браузер щоразу звіряє версію. Потрібне першому екрану вже просить index.html, до завантаження програми. */
async function get(url: string): Promise<unknown> {
  const { early } = window as { early?: Record<string, Promise<Response>> }
  const started = early?.[url]
  if (started) delete early[url]
  const r = await (started ?? fetch(url, { cache: 'no-cache' }))
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return r.json()
}

/** Файл із даними (needed = false – поки не потрібен). Після першого завантаження – одразу, тож «Назад» повертає на те саме місце сторінки. */
export function useFile<T>(url: string, valid: (d: unknown) => d is T, needed = true): { data: T | null; failed: boolean } {
  const [data, setData] = useState<T | null>(() => (loaded.get(url) as T | undefined) ?? null)
  const [failed, setFailed] = useState(false)
  const missing = needed && !data
  useEffect(() => {
    if (!missing) return
    get(url)
      .then((d) => {
        if (!valid(d)) throw new Error(url)
        loaded.set(url, d)
        setData(() => d)
      })
      .catch(() => setFailed(true))
  }, [url, valid, missing])
  return { data, failed }
}

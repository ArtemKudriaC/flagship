import { useSyncExternalStore } from 'react'

export interface Route {
  path: string
  query: Record<string, string>
}

let lastHash = ''
let last: Route = { path: '/', query: {} }

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '') || '/'
  const [path, qs = ''] = raw.split('?')
  const query: Record<string, string> = {}
  for (const [k, v] of new URLSearchParams(qs)) query[k] = v
  return { path: path || '/', query }
}

function snapshot(): Route {
  if (location.hash !== lastHash) {
    lastHash = location.hash
    last = parseHash(lastHash)
  }
  return last
}

function subscribe(cb: () => void): () => void {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export const useRoute = (): Route => useSyncExternalStore(subscribe, snapshot)

export const getRoute = snapshot

export function href(path: string, query?: Record<string, string | null | undefined>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) if (v != null && v !== '') qs.set(k, v)
  const s = qs.toString()
  return `#${path}${s ? `?${s}` : ''}`
}

const e2e = typeof window !== 'undefined' && (window as unknown as { flagship?: { e2e?: boolean } }).flagship?.e2e

function go(hash: string, replace = false): void {
  if (hash === location.hash) return
  const apply = () => {
    if (replace) location.replace(hash)
    else location.hash = hash
  }
  const first = (h: string) => h.replace(/^#\/?/, '').split(/[/?]/)[0]
  const vt = (document as unknown as { startViewTransition?: (cb: () => Promise<void>) => unknown }).startViewTransition
  if (!e2e && vt && first(hash) !== first(location.hash)) {
    vt.call(document, () => {
      apply()
      return new Promise<void>((r) => requestAnimationFrame(() => r()))
    })
  } else apply()
}

export function navigate(path: string, query?: Record<string, string | null | undefined>): void {
  go(href(path, query))
}

export function setQuery(patch: Record<string, string | null | undefined>, replace = false): void {
  const r = snapshot()
  const merged: Record<string, string | null | undefined> = { ...r.query, ...patch }
  go(href(r.path, merged), replace)
}

export function closeTop(): boolean {
  const q = snapshot().query
  for (const k of ['menu', 'm', 'o']) {
    if (q[k]) {
      setQuery({ [k]: null })
      return true
    }
  }
  return false
}

export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean)
  const b = path.split('/').filter(Boolean)
  if (a.length !== b.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i])
    else if (a[i] !== b[i]) return null
  }
  return params
}

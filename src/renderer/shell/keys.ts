import { useEffect } from 'react'
import { closeTop, getRoute, navigate, setQuery } from '../router'

export const SEARCH_EVENT = 'flagship:search'

export function useSearchKey(cb: () => void): void {
  useEffect(() => {
    window.addEventListener(SEARCH_EVENT, cb)
    return () => window.removeEventListener(SEARCH_EVENT, cb)
  }, [cb])
}

export function useGlobalKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (closeTop()) e.preventDefault()
        return
      }
      if (!e.metaKey || e.altKey || e.ctrlKey) return
      const k = e.key.toLowerCase()
      if (k === 'k') {
        e.preventDefault()
        setQuery({ o: getRoute().query.o?.startsWith('chief') ? null : 'chief' })
      } else if (k === 'f') {
        e.preventDefault()
        window.dispatchEvent(new Event(SEARCH_EVENT))
      } else if (k === 'n') {
        e.preventDefault()
        navigate('/cards/new')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

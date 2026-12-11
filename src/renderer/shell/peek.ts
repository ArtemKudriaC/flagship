import { getRoute, setQuery } from '../router'

let timer: ReturnType<typeof setTimeout> | undefined
let byHover = false

export function peekLimits(on: boolean): void {
  clearTimeout(timer)
  timer = setTimeout(
    () => {
      const r = getRoute()
      if (on) {
        if (r.path === '/limits' || r.query.o || r.query.m || r.query.menu) return
        byHover = true
        setQuery({ o: 'limits' }, true)
      } else if (byHover) {
        byHover = false
        if (r.query.o === 'limits') setQuery({ o: null }, true)
      }
    },
    on ? 120 : 250,
  )
}

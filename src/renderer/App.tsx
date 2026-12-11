import { useEffect, useRef } from 'react'
import { matchPath, navigate, useRoute } from './router'
import { modals, overlays, routes } from './registry'
import { dispatch, useStore } from './store'
import { Gallery } from './shell/Gallery'
import { useGlobalKeys } from './shell/keys'
import { Rail } from './shell/Rail'
import { Placeholder } from './shell/Placeholder'
import { Toasts } from './ui'

function Overlays({ o, m }: { o?: string; m?: string }) {
  const split = (v?: string) => {
    if (!v) return null
    const i = v.indexOf(':')
    return i < 0 ? [v, ''] : [v.slice(0, i), v.slice(i + 1)]
  }
  const po = split(o)
  const pm = split(m)
  return (
    <>
      {po && overlays[po[0]]?.(po[1])}
      {pm && modals[pm[0]]?.(pm[1])}
    </>
  )
}

export function App() {
  const route = useRoute()
  const firstRun = useStore((s) => s.snap.settings.firstRun)
  const connected = useStore((s) => s.connected)
  const applied = useRef<string | null>(null)
  useGlobalKeys()

  useEffect(() => {
    if (route.path === '/') navigate(firstRun ? '/welcome' : '/projects')
  }, [route.path, firstRun])

  useEffect(() => {
    const s = route.query.scenario
    if (!s || !connected || applied.current === s) return
    applied.current = s
    void dispatch('test.setScenario', { name: s })
  }, [route.query.scenario, connected])

  let body: React.ReactNode = null
  if (route.path === '/dev/components') body = <Gallery />
  else {
    for (const r of routes) {
      const params = matchPath(r.path, route.path)
      if (params) {
        body = r.render({ params, query: route.query })
        break
      }
    }
    if (!body && route.path !== '/') body = <Placeholder title="Not found" boards={route.path} />
  }
  return (
    <div className="app" data-testid="app" data-route={route.path}>
      <Rail />
      {body}
      <Overlays o={route.query.o} m={route.query.m} />
      <Toasts />
    </div>
  )
}

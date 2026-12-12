import { useVirtualizer } from '@tanstack/react-virtual'
import { useMemo, useRef } from 'react'
import type { Attachment, ChiefMessage } from '../../../shared/contract'
import { useRoute } from '../../router'
import { Screen } from '../../shell/Screen'
import { useStore } from '../../store'
import { ChatScroller, ChiefMark } from '../../ui'
import { ChiefComposer, ChiefLine } from './Drawer'
import { Spinner } from './parts'

export function ChiefScreen() {
  const route = useRoute()
  const chief = useStore((s) => s.snap.chief)
  const { items, latest } = useMemo(() => {
    const all: { conv: string; msg: ChiefMessage }[] = []
    for (const c of Object.values(chief)) for (const msg of Object.values(c.messages ?? {})) all.push({ conv: c.id, msg })
    all.sort((a, b) => a.msg.ts.localeCompare(b.msg.ts) || (a.conv === b.conv ? a.msg.n - b.msg.n : a.conv.localeCompare(b.conv)))
    const seen = new Set<string>()
    const unique = all.filter(({ msg }) => {
      const k = `${msg.author}\u0000${msg.text}\u0000${msg.ts.slice(0, 10)}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    const newest = Object.values(chief).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    return { items: unique, latest: newest?.id }
  }, [chief])
  const preset: Attachment[] = route.query.att ? [{ id: 'preset', name: route.query.att, kind: 'image', size: '1 KB' }] : []
  const last = items[items.length - 1]
  const parent = useRef<HTMLDivElement>(null)
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => parent.current,
    estimateSize: () => 120,
    overscan: 6,
    paddingStart: 28,
    paddingEnd: 28,
    getItemKey: (i) => (items[i] ? `${items[i].conv}/${items[i].msg.id}` : i),
  })
  return (
    <Screen header={null}>
      <header className="header ic-header chief__screenhead" data-testid="header">
        <ChiefMark size={22} />
        <h1>Chief</h1>
      </header>
      <ChatScroller
        count={items.length}
        ownLast={last?.msg.author === 'owner'}
        className="ic-msgs"
        contentClassName="ic-col"
        testid="chief-log"
        scrollRef={parent}
        tail={last?.msg.author === 'owner' ? <div className="chief__chiefmsg chief__thinking" style={{ padding: '28px 28px 0' }} data-testid="chief-thinking"><ChiefMark size={22} /><span className="chief__pending"><Spinner />Thinking</span></div> : null}
      >
        <div style={{ height: v.getTotalSize(), position: 'relative', width: '100%' }}>
          {v.getVirtualItems().filter((r) => r.index < items.length).map((r) => (
            <div key={r.key} ref={v.measureElement} data-index={r.index} className="ic-vrow" style={{ transform: `translateY(${r.start}px)`, padding: `0 28px ${r.index < items.length - 1 ? 28 : 0}px` }}>
              <ChiefLine conv={items[r.index].conv} msg={items[r.index].msg} />
            </div>
          ))}
        </div>
      </ChatScroller>
      <div className="ic-gcomposer">
        <ChiefComposer conv={latest} preset={preset} />
      </div>
    </Screen>
  )
}

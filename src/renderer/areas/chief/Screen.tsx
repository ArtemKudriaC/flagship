import { useMemo } from 'react'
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
    const newest = Object.values(chief).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    return { items: all, latest: newest?.id }
  }, [chief])
  const preset: Attachment[] = route.query.att ? [{ id: 'preset', name: route.query.att, kind: 'image', size: '1 KB' }] : []
  const last = items[items.length - 1]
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
        contentClassName="chief__log ic-col chief__log--wide"
        testid="chief-log"
        tail={last?.msg.author === 'owner' ? <div className="chief__thinking" data-testid="chief-thinking"><span className="chief__pending"><Spinner />Thinking</span></div> : null}
      >
        {items.map(({ conv, msg }) => (
          <ChiefLine key={`${conv}/${msg.id}`} conv={conv} msg={msg} />
        ))}
      </ChatScroller>
      <div className="ic-gcomposer">
        <ChiefComposer conv={latest} preset={preset} />
      </div>
    </Screen>
  )
}

import type { Attachment } from '../../../shared/contract'
import { href, setQuery } from '../../router'
import { Screen } from '../../shell/Screen'
import { ChiefMark } from '../../ui'
import { ChiefComposer, ChiefLog, newConversation, useConversation } from './Drawer'

export function ChiefScreen() {
  const { route, chief, conv, messages } = useConversation()
  const list = Object.values(chief).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const preset: Attachment[] = route.query.att ? [{ id: 'preset', name: route.query.att, kind: 'image', size: '1 KB' }] : []
  const sidebar = (
    <aside className="sidebar ic-side" data-testid="sidebar">
      <div className="ic-side__head">
        <span className="sidebar__title" style={{ margin: 0 }}>Chief</span>
        <button type="button" className="ic-new" aria-label="New conversation" onClick={() => setQuery({ c: newConversation() })} data-testid="chief-new">+</button>
      </div>
      <div className="ic-section">Conversations</div>
      {list.map((c) => (
        <div key={c.id} className="ic-trow" aria-current={c.id === conv?.id ? 'page' : undefined} data-testid={`chief-conv-${c.id}`}>
          <a className="ic-trow__link" href={href('/chief', { c: c.id })} data-testid={`chief-history-${c.id}`}>
            <span className="ic-trow__title" title={c.title}>{c.title}</span>
          </a>
        </div>
      ))}
    </aside>
  )
  return (
    <Screen sidebar={sidebar} header={null}>
      <header className="header ic-header chief__screenhead" data-testid="header">
        <ChiefMark size={22} />
        <h1 title={conv?.title}>{conv?.title ?? 'Chief'}</h1>
      </header>
      <ChiefLog conv={conv?.id} messages={messages} className="ic-msgs" />
      <div className="ic-gcomposer">
        <ChiefComposer conv={conv?.id} preset={preset} />
      </div>
    </Screen>
  )
}

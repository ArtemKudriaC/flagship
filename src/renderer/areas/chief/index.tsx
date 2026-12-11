import { useMemo } from 'react'
import { setQuery } from '../../router'
import { dispatch, useStore } from '../../store'
import { ChiefMark, Composer, Drawer, IconButton } from '../../ui'
import type { AreaModule } from '../types'
import './chief.css'

function ChiefDrawer() {
  const chief = useStore((s) => s.snap.chief)
  const leads = useStore((s) => s.snap.leads)
  const conv = useMemo(() => Object.values(chief).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0], [chief])
  const messages = useMemo(() => Object.values(conv?.messages ?? {}).sort((a, b) => a.n - b.n), [conv])
  const models = useMemo(() => [...new Set(Object.values(leads).map((l) => l.model).filter(Boolean))], [leads])
  const close = () => setQuery({ o: null })
  return (
    <Drawer label="Chief" width={460} onClose={close}>
      <header className="chief__head">
        <ChiefMark size={24} />
        <b style={{ fontSize: 14 }}>Chief</b>
        <span style={{ color: 'var(--text-2)', marginLeft: 4 }}>{conv?.title}</span>
        <span className="grow" />
        <IconButton icon="close" label="Close" size="s" onClick={close} data-testid="chief-close" />
      </header>
      <div className="chief__log" data-testid="chief-log">
        {messages.map((m) => (
          <div key={m.id} className={m.author === 'owner' ? 'msg-owner' : undefined} style={m.author === 'owner' ? undefined : { lineHeight: 1.5 }}>
            {m.author === 'owner' ? <div className="msg-bubble">{m.text}</div> : m.text}
          </div>
        ))}
      </div>
      <Composer
        placeholder="Ask the chief, or tell a lead"
        testid="chief-composer"
        pills={{ model: models[0] ?? '', effort: 'high', models }}
        onSend={(text) => void dispatch('chief.send', { conversation: conv?.id, text })}
      />
    </Drawer>
  )
}

export const area: AreaModule = {
  name: 'chief',
  routes: [],
  overlays: { chief: () => <ChiefDrawer /> },
  modals: {},
}

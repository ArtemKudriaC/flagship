import { useMemo, useState } from 'react'
import type { Machine } from '../../../shared/contract'
import { setQuery } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Icon, Popover } from '../../ui'
import './projects.css'

const nameOf = (m: Machine) => (m.kind === 'mac' ? 'This Mac' : m.name)

export function MachinesPopover() {
  const machines = useStore((s) => s.snap.machines)
  const current = useStore((s) => s.snap.machine)
  const [connecting, setConnecting] = useState(false)
  const [host, setHost] = useState('')
  const list = useMemo(() => Object.values(machines).sort((a, b) => Number(b.kind === 'mac') - Number(a.kind === 'mac') || Number(b.online) - Number(a.online)), [machines])
  const close = () => setQuery({ o: null })

  const pick = (m: Machine) => {
    void dispatch('machine.switch', { id: m.id }, (snap) => [
      set(['machine'], m.id),
      ...Object.keys(snap.machines).map((id) => set(['machines', id, 'current'], id === m.id)),
    ])
    close()
  }

  const connect = () => {
    const h = host.trim()
    if (!h) return
    const at = h.lastIndexOf('@')
    void dispatch('machine.connect', at > 0 ? { host: h.slice(at + 1), user: h.slice(0, at) } : { host: h })
    setHost('')
    setConnecting(false)
  }

  return (
    <Popover label="Where squad runs" onClose={close} style={{ left: 62, top: 38, width: 330, padding: '10px 8px 8px' }}>
      <h2 className="mpop__title">Squad runs on</h2>
      {list.map((m) => {
        const cur = m.id === current
        return (
          <button
            key={m.id}
            type="button"
            className={cur ? 'mrow mrow--cur' : 'mrow'}
            disabled={!m.online}
            onClick={() => pick(m)}
            data-testid={`machine-${m.id}`}
          >
            <span className="mrow__icon"><Icon name={m.kind === 'mac' ? 'mac' : 'server'} size={16} /></span>
            <span className="mrow__txt">
              <b>{nameOf(m)}</b>
              <br />
              <span className="mrow__sub">{m.detail}</span>
            </span>
            {cur && <Icon name="check" size={14} />}
          </button>
        )
      })}
      <div className="mfoot">
        {connecting ? (
          <input
            className="finput"
            autoFocus
            value={host}
            placeholder="Server address"
            aria-label="Server address"
            onChange={(e) => setHost(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && connect()}
            data-testid="machine-host"
          />
        ) : (
          <button type="button" onClick={() => setConnecting(true)} data-testid="machine-connect">+ Connect a server</button>
        )}
      </div>
    </Popover>
  )
}

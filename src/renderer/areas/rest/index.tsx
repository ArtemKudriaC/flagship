import { setQuery } from '../../router'
import { dispatch, useStore } from '../../store'
import { Icon, Popover } from '../../ui'
import { ProjectsScreen } from '../projects/ProjectsScreen'
import type { AreaModule } from '../types'
import { ArchiveScreen } from './ArchiveScreen'
import { ImproveScreen } from './ImproveScreen'
import { LimitsPanel } from './LimitsPanel'
import { SettingsScreen, settingsModals } from './SettingsScreen'
import { TroubleScreen } from './Trouble'
import { WelcomeScreen } from './WelcomeScreen'
import './rest.css'

function MachinesPopover() {
  const machines = useStore((s) => s.snap.machines)
  const current = useStore((s) => s.snap.machine)
  const close = () => setQuery({ o: null })
  return (
    <Popover label="Where squad runs" onClose={close} style={{ left: 62, top: 38, width: 330, padding: '10px 8px 8px' }}>
      <h2 className="machines__title">Squad runs on</h2>
      {Object.values(machines).map((m) => (
        <button
          key={m.id}
          type="button"
          className="machines__row"
          data-current={m.id === current}
          disabled={!m.online}
          data-testid={`machine-${m.id}`}
          onClick={() => {
            void dispatch('machine.switch', { id: m.id }, () => [{ p: ['machine'], v: m.id }])
            close()
          }}
        >
          <span className="machines__icon"><Icon name={m.kind === 'server' ? 'server' : 'mac'} size={16} /></span>
          <span style={{ flex: 1, lineHeight: 1.35, textAlign: 'left' }}>
            <b style={{ fontWeight: 600 }}>{m.name}</b>
            <br />
            <span style={{ color: 'var(--text-2)', fontSize: 'var(--fs-meta)' }}>{m.detail}</span>
          </span>
          {m.id === current && <Icon name="check" size={14} />}
        </button>
      ))}
    </Popover>
  )
}

export const area: AreaModule = {
  name: 'rest',
  routes: [
    { path: '/settings', render: () => <SettingsScreen /> },
    {
      path: '/limits',
      render: () => (
        <>
          <ProjectsScreen />
          <LimitsPanel asRoute />
        </>
      ),
    },
    { path: '/archive', render: () => <ArchiveScreen /> },
    { path: '/improve', render: () => <ImproveScreen /> },
    { path: '/welcome', render: () => <WelcomeScreen /> },
    { path: '/trouble/signin', render: () => <TroubleScreen kind="signin" /> },
    { path: '/trouble/limit', render: () => <TroubleScreen kind="limit" /> },
  ],
  overlays: { machines: () => <MachinesPopover />, limits: () => <LimitsPanel /> },
  modals: settingsModals,
}

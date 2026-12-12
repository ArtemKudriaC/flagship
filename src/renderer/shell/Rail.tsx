import { href, useRoute } from '../router'
import { useStore } from '../store'
import { Avatar, Battery, ChiefMark, Icon, type IconName } from '../ui'
import { cx } from '../ui'

interface Item { id: string; label: string; icon: IconName; to: string; testid: string }

import { peekLimits } from './peek'
const ITEMS: Item[] = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox', to: '/inbox', testid: 'rail-inbox' },
  { id: 'projects', label: 'Projects', icon: 'projects', to: '/projects', testid: 'rail-projects' },
  { id: 'cards', label: 'Cards', icon: 'cards', to: '/cards', testid: 'rail-cards' },
  { id: 'team', label: 'Team', icon: 'team', to: '/team', testid: 'rail-team' },
  { id: 'chat', label: 'Chat', icon: 'chat', to: '/chat', testid: 'rail-chat' },
]

const ACTIVE_ALIAS: Record<string, string> = { archive: 'cards', settings: '', limits: 'projects', improve: '', trouble: '', welcome: '' }

const windowAction = (a: 'close' | 'minimize' | 'zoom'): void => (window as unknown as { flagship?: { windowAction?: (a: string) => void } }).flagship?.windowAction?.(a)

export function Rail() {
  const route = useRoute()
  const segment = route.path.split('/')[1] ?? ''
  const active = segment in ACTIVE_ALIAS ? ACTIVE_ALIAS[segment] : segment
  const asks = useStore((s) => s.snap.asks)
  const machine = useStore((s) => s.snap.machines[s.snap.machine])
  const limits = useStore((s) => s.snap.limits)
  const open = Object.values(asks).filter((a) => a.status === 'open').length
  const withO = (o: string) => href(route.path, { ...route.query, o })
  const tile = (id: string) => cx('rail__item', active === id && 'rail__item--active')
  return (
    <nav className="rail" aria-label="Sections" data-testid="rail">
      <div className="rail__lights" data-testid="traffic-lights">
        <button type="button" aria-label="Close window" data-light="close" style={{ background: 'var(--light-red)' }} onClick={() => windowAction('close')} />
        <button type="button" aria-label="Minimize window" data-light="minimize" style={{ background: 'var(--light-yellow)' }} onClick={() => windowAction('minimize')} />
        <button type="button" aria-label="Full screen" data-light="zoom" style={{ background: 'var(--light-green)' }} onClick={() => windowAction('zoom')} />
      </div>
      <a className="rail__machine" href={withO('machines')} aria-label={`Squad runs on ${machine?.name ?? 'this Mac'}. Switch machine`} data-testid="rail-machine">
        <span className="rail__logo">S</span>
        <span className="rail__mlabel">
          <Icon name={machine?.kind === 'server' ? 'server' : 'mac'} size={11} />
          <span className="rail__mname">{machine?.name ?? 'Mac'}</span>
        </span>
      </a>
      <a className="rail__item rail__chief" href={href('/chief')} aria-current={segment === 'chief' ? 'page' : undefined} aria-keyshortcuts="Meta+K" data-testid="rail-chief">
        <ChiefMark />
        Chief
        <span className="rail__tip" role="tooltip" data-testid="rail-chief-tip">Ask the chief<kbd>⌘K</kbd></span>
      </a>
      {ITEMS.map((it) => (
        <a key={it.id} className={tile(it.id)} href={href(it.to)} aria-current={active === it.id ? 'page' : undefined} data-testid={it.testid}>
          <Icon name={it.icon} size={18} />
          {it.label}
          {it.id === 'inbox' && open > 0 && <span className="rail__badge" data-testid="inbox-badge">{open}</span>}
        </a>
      ))}
      <div style={{ flex: 1 }} />
      <a className={cx('rail__item', 'rail__battery', active === 'limits' && 'rail__item--active')} href={href('/limits')} aria-label={limits.unknown ? 'Limits' : `Limits, ${limits.percentLeft}% left`} onMouseEnter={() => peekLimits(true)} onMouseLeave={() => peekLimits(false)} data-testid="rail-limits">
        <Battery percent={limits.unknown ? undefined : limits.percentLeft} />
      </a>
      <a className={tile('settings')} href={href('/settings')} style={{ marginBottom: 8 }} aria-current={active === 'settings' ? 'page' : undefined} data-testid="rail-settings">
        <Icon name="settings" size={18} />
        Settings
      </a>
      <Avatar initials="AK" me />
    </nav>
  )
}

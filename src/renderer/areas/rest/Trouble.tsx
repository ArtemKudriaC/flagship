import { useMemo } from 'react'
import type { Connection } from '../../../shared/contract'
import { href } from '../../router'
import { BannerContext } from '../../shell/Screen'
import { dispatch, set, useStore } from '../../store'
import { Button } from '../../ui'
import { ProjectsScreen } from '../projects/ProjectsScreen'
import { refillTime } from './format'

const ORDER = ['github', 'gitlab', 'jira', 'claude'] as const

const NAMES: Record<string, { name: string; source: string; cannot: string }> = {
  github: { name: 'GitHub', source: 'GitHub', cannot: 'open or update pull requests' },
  gitlab: { name: 'GitLab', source: 'GitLab', cannot: 'open or update merge requests' },
  jira: { name: 'Jira', source: 'Jira', cannot: 'read or update issues' },
  claude: { name: 'Claude Code', source: 'ClaudeCode', cannot: 'run' },
}

const AlertIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none' }}>
    <path d="M12 2.5L22.5 21h-21Z" fill="var(--ink)" />
    <path d="M12 9.5v5M12 17.6v.1" stroke="var(--on-ink)" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
)

const join = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

function SigninBanner() {
  const connections = useStore((s) => s.snap.settings.connections)
  const leads = useStore((s) => s.snap.leads)
  const projects = useStore((s) => s.snap.projects)
  const kind = ORDER.find((k) => connections[k]?.state === 'expired')
  const affected = useMemo(
    () => (kind ? Object.values(leads).filter((l) => !projects[l.project]?.archived && l.sources.includes(NAMES[kind].source)).map((l) => l.project) : []),
    [kind, leads, projects],
  )
  if (!kind) return null
  const n = NAMES[kind]
  const conn = connections[kind] as Connection
  return (
    <div role="alert" className="rbanner" data-testid="banner">
      <AlertIcon />
      <span className="rbanner__text">
        <b>{n.name} sign-in expired.</b> {affected.length ? `Leads in ${join(affected)}` : 'Leads'} cannot {n.cannot}.
      </span>
      <Button
        variant="primary"
        data-testid="banner-signin"
        onClick={() => void dispatch('connection.signin', { kind }, () => [set(['settings', 'connections', kind], { ...conn, state: 'connected' })])}
      >
        Sign in again
      </Button>
    </div>
  )
}

function LimitBanner() {
  const limits = useStore((s) => s.snap.limits)
  if (limits.state !== 'used') return null
  const until = refillTime(limits.refill)
  return (
    <div role="alert" className="rbanner" data-testid="banner">
      <AlertIcon />
      <span className="rbanner__text">
        <b>The Claude Code limit is used up.</b> Running cards finish, nothing new starts{until ? ` until ${until}` : ''}.
      </span>
      <Button href={href('/limits')} data-testid="banner-limits">See limits</Button>
    </div>
  )
}

function OfflineBanner() {
  const remote = useStore((s) => s.snap.settings.remote)
  if (!remote?.offline) return null
  return (
    <div role="alert" className="rbanner" data-testid="banner-offline">
      <AlertIcon />
      <span className="rbanner__text">
        <b>Cannot reach {remote.host}.</b> What you see is the last data from the server. It updates when the connection is back.
      </span>
    </div>
  )
}

export function TroubleBanner() {
  const signedOut = useStore((s) => Object.values(s.snap.settings.connections).some((c) => c?.state === 'expired'))
  const offline = useStore((s) => s.snap.settings.remote?.offline ?? false)
  return offline ? <OfflineBanner /> : signedOut ? <SigninBanner /> : <LimitBanner />
}

export function TroubleScreen({ kind }: { kind: 'signin' | 'limit' }) {
  return (
    <BannerContext.Provider value={kind === 'signin' ? <SigninBanner /> : <LimitBanner />}>
      <ProjectsScreen id="ai-core" />
    </BannerContext.Provider>
  )
}

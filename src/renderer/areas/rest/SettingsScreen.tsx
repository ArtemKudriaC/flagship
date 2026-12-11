import { useEffect, useMemo, useState } from 'react'
import type { Connection } from '../../../shared/contract'
import type { RestSettings } from '../../../shared/contract-rest'
import { href, setQuery } from '../../router'
import { Screen } from '../../shell/Screen'
import { dispatch, set, useStore } from '../../store'
import { Avatar, Button, ConfirmModal, Modal, Segmented, Switch } from '../../ui'
import { BrandIcon, type BrandKind } from './brands'
import { Chevron, RestHeader } from './common'
import { JIRA_CONNECT_MODAL, JiraConnectModal } from './JiraConnect'
import { ChiefSection } from './SettingsChief'
import { RemoteSection } from './SettingsRemote'
import { ProjectsSection } from './SettingsProjects'
import { VoiceSection } from './SettingsVoice'
import { checkForUpdates, installUpdate, updateValue, useUpdates, wireUpdates } from './updates'

const KINDS: { kind: BrandKind; name: string; connected: string; none: string }[] = [
  { kind: 'claude', name: 'Claude Code', connected: 'signed in, runs leads and workers', none: 'runs leads and workers' },
  { kind: 'github', name: 'GitHub', connected: '', none: 'issues and pull requests' },
  { kind: 'gitlab', name: 'GitLab', connected: '', none: 'issues and merge requests' },
  { kind: 'jira', name: 'Jira', connected: '', none: 'issues become cards' },
]

const ARCHIVE_OPTIONS = [
  { id: '1', label: 'After 1 day', testid: 'archive-after-1' },
  { id: '7', label: 'After 7 days', testid: 'archive-after-7' },
  { id: '0', label: 'Never', testid: 'archive-after-never' },
]

function ConnectionRow({ kind, name, connected, none }: (typeof KINDS)[number]) {
  const conn = useStore((s) => s.snap.settings.connections[kind]) as Connection | undefined
  const state = conn?.state ?? 'none'
  const sub = state === 'expired' ? 'sign-in expired' : state === 'connected' ? connected || conn?.account || 'connected' : none
  const claude = kind === 'claude'
  const next = (to: Connection['state']) => [set(['settings', 'connections', kind], { kind, account: conn?.account ?? '', required: claude, state: to })]
  return (
    <div className="rrow rrow--56" data-testid={`connection-${kind}`}>
      <span className="rtile"><BrandIcon kind={kind} /></span>
      <span className="rtext">
        <span className="rtext__title">{name}</span>
        <br />
        <span className="rsub">{sub}</span>
      </span>
      {state === 'connected' ? (
        <Button href={href('/settings', { m: `manage:${kind}` })} data-testid={`manage-${kind}`}>Manage</Button>
      ) : state === 'expired' ? (
        <Button variant="primary" data-testid={`signin-${kind}`} onClick={() => void dispatch('connection.signin', { kind }, () => next('connected'))}>
          Sign in again
        </Button>
      ) : kind === 'jira' ? (
        <Button href={href('/settings', { m: JIRA_CONNECT_MODAL })} data-testid="connect-jira">Connect</Button>
      ) : (
        <Button
          variant={claude ? 'primary' : 'ghost'}
          className={claude ? 'btn--wide' : undefined}
          data-testid={`connect-${kind}`}
          onClick={() => void dispatch('connection.connect', { kind }, () => next('connected'))}
        >
          Connect
        </Button>
      )}
    </div>
  )
}

function ManageJira() {
  const conn = useStore((s) => s.snap.settings.connections.jira) as Connection | undefined
  const [confirming, setConfirming] = useState(false)
  const close = () => setQuery({ m: null })
  const disconnect = () => {
    void dispatch('connection.disconnect', { kind: 'jira' }, () => [set(['settings', 'connections', 'jira'], { kind: 'jira', state: 'none', account: '', required: false })])
    close()
  }
  return (
    <>
      <Modal
        title="Jira"
        onClose={close}
        footer={
          <>
            <Button data-testid="manage-close" onClick={close}>Close</Button>
            <Button href={href('/settings', { m: JIRA_CONNECT_MODAL })} data-testid="manage-change">Change</Button>
            <Button variant="primary" data-testid="manage-disconnect" onClick={() => setConfirming(true)}>Disconnect</Button>
          </>
        }
      >
        <div className="rrow rrow--first rrow--44">
          <span className="rrow__label">Site</span>
          <span data-testid="manage-site">{conn?.account}</span>
        </div>
        <div className="rrow rrow--44">
          <span className="rrow__label">Email</span>
          <span data-testid="manage-email">{conn?.email}</span>
        </div>
      </Modal>
      {confirming && (
        <ConfirmModal
          title="Disconnect Jira"
          body="The token is removed from the Keychain and Jira issues stop loading. You can connect again later."
          confirmLabel="Disconnect"
          onCancel={() => setConfirming(false)}
          onConfirm={disconnect}
        />
      )}
    </>
  )
}

function ManageModal({ kind }: { kind: string }) {
  const meta = KINDS.find((k) => k.kind === kind)
  const conn = useStore((s) => s.snap.settings.connections[kind]) as Connection | undefined
  const close = () => setQuery({ m: null })
  if (!meta) return null
  if (kind === 'jira') return <ManageJira />
  return (
    <Modal
      title={meta.name}
      onClose={close}
      footer={
        <>
          <Button data-testid="manage-close" onClick={close}>Close</Button>
          <Button data-testid="manage-check" onClick={() => void dispatch('connection.signin', { kind })}>Check again</Button>
          {!conn?.required && (
            <Button
              variant="primary"
              data-testid="manage-disconnect"
              onClick={() => {
                void dispatch('connection.disconnect', { kind }, () => [set(['settings', 'connections', kind, 'state'], 'none')])
                close()
              }}
            >
              Disconnect
            </Button>
          )}
        </>
      }
    >
      <div className="rsub">{conn?.account || meta.connected || 'connected'}</div>
    </Modal>
  )
}

function InviteModal() {
  const [name, setName] = useState('')
  const close = () => setQuery({ m: null })
  const send = () => {
    const n = name.trim()
    if (!n) return
    const id = n.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const initials = n.split(/\s+/).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
    void dispatch('team.invite', { name: n }, () => [set(['settings', 'team', id], { id, name: n, initials, role: 'Invited' })])
    close()
  }
  return (
    <Modal
      title="Invite"
      onClose={close}
      footer={
        <>
          <Button data-testid="invite-close" onClick={close}>Close</Button>
          <Button variant="primary" data-testid="invite-send" onClick={send}>Invite</Button>
        </>
      }
    >
      <input
        className="rsearch"
        style={{ width: '100%' }}
        value={name}
        placeholder="Name"
        autoFocus
        data-testid="invite-name"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && send()}
      />
    </Modal>
  )
}

function TeamSection() {
  const team = useStore((s) => s.snap.settings.team)
  const members = useMemo(() => Object.values(team).filter((m) => m.role !== 'Owner'), [team])
  return (
    <section className="surface" data-testid="team-section">
      <h2 className="rsec__h">
        Team
        <span style={{ flex: 1 }} />
        <Button className="rinvite" href={href('/settings', { m: 'invite' })} data-testid="invite">Invite</Button>
      </h2>
      <div className="rrow rrow--56">
        <Avatar initials="AK" me />
        <span className="rrow__main">You</span>
        <span style={{ color: 'var(--text-2)' }}>Owner, approves merges</span>
      </div>
      {members.map((m) => (
        <div key={m.id} className="rrow rrow--56" data-testid={`member-${m.id}`}>
          <span className="ravatar">{m.initials}</span>
          <span className="rrow__main">{m.name}</span>
          <span style={{ color: 'var(--text-2)' }}>{m.role}</span>
        </div>
      ))}
    </section>
  )
}

function UpdatesRow() {
  const u = useUpdates()
  useEffect(wireUpdates, [])
  const busy = u.status === 'checking' || u.status === 'available' || u.status === 'downloading'
  return (
    <div className="rrow" data-testid="updates-row">
      <span className="rrow__label">Updates</span>
      <span style={{ flex: 1 }} data-testid="updates-value" data-state={u.status}>{updateValue(u)}</span>
      {u.status === 'ready' ? (
        <Button variant="primary" data-testid="updates-restart" onClick={installUpdate}>Restart to update</Button>
      ) : (
        <Button data-testid="updates-check" disabled={busy} onClick={checkForUpdates}>{u.status === 'checking' ? 'Checking' : 'Check for updates'}</Button>
      )}
    </div>
  )
}

function ThisMac() {
  const mac = useStore((s) => s.snap.settings.thisMac)
  const days = useStore((s) => s.snap.settings.archiveAfterDays)
  const push = useStore((s) => (s.snap.settings as RestSettings).pushToPhone ?? false)
  const workers = mac.workers
  const bump = (n: number) => {
    const to = Math.min(16, Math.max(1, workers + n))
    if (to === workers) return
    const value = { ...mac, workers: to }
    void dispatch('settings.set', { key: 'thisMac', value }, () => [set(['settings', 'thisMac'], value)])
  }
  return (
    <section className="surface" data-testid="this-mac">
      <h2 className="rsec__h">This Mac</h2>
      <div className="rrow">
        <span className="rrow__label">Workers in all</span>
        <span className="rstep">
          <button type="button" aria-label="Fewer workers" data-testid="workers-minus" onClick={() => bump(-1)}>−</button>
          <b data-testid="workers-count">{workers}</b>
          <button type="button" aria-label="More workers" data-testid="workers-plus" onClick={() => bump(1)}>+</button>
        </span>
      </div>
      <div className="rrow">
        <span className="rrow__label">Archive done cards</span>
        <Segmented
          value={String(days)}
          options={ARCHIVE_OPTIONS}
          onChange={(id) => void dispatch('settings.set', { key: 'archiveAfterDays', value: Number(id) }, () => [set(['settings', 'archiveAfterDays'], Number(id))])}
        />
      </div>
      <div className="rrow">
        <span className="rrow__label">Push to my phone</span>
        <span style={{ flex: 1 }}>when something waits for you</span>
        <Switch
          checked={push}
          label="Push to my phone"
          testid="push-switch"
          onChange={(v) => void dispatch('settings.set', { key: 'pushToPhone', value: v }, () => [set(['settings', 'pushToPhone'], v)])}
        />
      </div>
      <UpdatesRow />
    </section>
  )
}

function Links() {
  const proposals = useStore((s) => s.snap.proposals)
  const machines = useStore((s) => s.snap.machines)
  const open = useMemo(() => Object.values(proposals).filter((p) => p.status === 'open').length, [proposals])
  const servers = useMemo(() => Object.values(machines).filter((m) => m.kind === 'server').length, [machines])
  const where = servers === 0 ? 'this Mac only' : `this Mac and ${servers} ${servers === 1 ? 'server' : 'servers'}`
  return (
    <section className="surface">
      <a className="rrow rrow--56 rrow--first rrow--link" href={href('/improve')} data-testid="settings-improve">
        <span className="rrow__main">Improvements</span>
        {open > 0 && <span className="rblue">{open} proposed</span>}
        <Chevron />
      </a>
      <a className="rrow rrow--56 rrow--link" href={href('/settings', { o: 'machines' })} data-testid="settings-machines">
        <span className="rrow__main">Where squad runs</span>
        <span className="rmuted">{where}</span>
        <Chevron />
      </a>
    </section>
  )
}

export function SettingsScreen() {
  return (
    <Screen header={<RestHeader title="Settings" />}>
      <div className="rpage" data-testid="settings">
        <div className="rcol">
          <section className="surface" data-testid="connections">
            <h2 className="rsec__h">Connections</h2>
            {KINDS.map((k) => <ConnectionRow key={k.kind} {...k} />)}
          </section>
          <TeamSection />
          <ThisMac />
          <RemoteSection />
          <Links />
          <ChiefSection />
          <ProjectsSection />
          <VoiceSection />
        </div>
      </div>
    </Screen>
  )
}

export const settingsModals = {
  manage: (arg: string) => <ManageModal kind={arg} />,
  invite: () => <InviteModal />,
  [JIRA_CONNECT_MODAL]: () => <JiraConnectModal />,
}

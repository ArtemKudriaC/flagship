import type { Connection } from '../../../shared/contract'
import { href, navigate } from '../../router'
import { Screen } from '../../shell/Screen'
import { dispatch, set, useStore } from '../../store'
import { Button } from '../../ui'
import { JIRA_CONNECT_MODAL } from './JiraConnect'

const pickFolder = (): Promise<string | null> | null => {
  const fl = (window as unknown as { flagship?: { chooseFolder?: () => Promise<string | null> } }).flagship
  return fl?.chooseFolder ? fl.chooseFolder() : null
}

const Dot = ({ kind, n }: { kind: 'done' | 'now' | 'later'; n?: number }) => (
  <span className={`rdot rdot--${kind}`}>
    {kind === 'done' && (
      <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="var(--on-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )}
    {kind === 'now' && n}
  </span>
)

function Step({ dot, title, sub, children, testid }: { dot: React.ReactNode; title: string; sub: string; children?: React.ReactNode; testid: string }) {
  return (
    <div className="rstepper" data-testid={testid}>
      {dot}
      <span className="rstepper__text">
        <b>{title}</b>
        <br />
        <span>{sub}</span>
      </span>
      {children}
    </div>
  )
}

export function WelcomeScreen() {
  const claude = useStore((s) => s.snap.settings.connections.claude) as Connection | undefined
  const signedIn = claude?.state === 'connected'
  const connect = (kind: string) => {
    const conn = { kind, state: 'connected', account: '', required: kind === 'claude' }
    void dispatch('connection.connect', { kind }, () => [set(['settings', 'connections', kind], conn)])
  }
  const choose = async () => {
    const picked = pickFolder()
    if (!picked) return navigate('/projects/new')
    const path = await picked
    if (!path) return
    void dispatch('project.add', { path })
    void dispatch('settings.set', { key: 'firstRun', value: false }, () => [set(['settings', 'firstRun'], false)])
    navigate('/projects')
  }
  return (
    <Screen header={null}>
      <div className="rwelcome" data-testid="welcome">
        <div className="rwelcome__col">
          <h1>Set up squad</h1>
          <p className="rwelcome__lede">Two steps, then it runs on this Mac.</p>
          <section className="surface">
            {signedIn ? (
              <Step testid="step-claude" dot={<Dot kind="done" />} title="Claude Code" sub="Signed in. It runs the leads and their workers." />
            ) : (
              <Step testid="step-claude" dot={<Dot kind="now" n={1} />} title="Claude Code" sub="It runs the leads and their workers.">
                <Button size="s" variant="primary" data-testid="connect-claude" onClick={() => connect('claude')}>Connect</Button>
              </Step>
            )}
            <Step testid="step-project" dot={<Dot kind="now" n={2} />} title="Your first project" sub="Pick a folder with a git repo; squad creates its lead.">
              <Button size="s" variant="primary" data-testid="choose-folder" onClick={() => void choose()}>Choose a folder</Button>
            </Step>
          </section>
          <h2>Later, if you want</h2>
          <section className="surface">
            <Step testid="step-forge" dot={<Dot kind="later" />} title="GitHub or GitLab" sub="Without it, leads merge into a local branch.">
              <Button size="s" data-testid="connect-github" onClick={() => connect('github')}>Connect GitHub</Button>
              <Button size="s" data-testid="connect-gitlab" onClick={() => connect('gitlab')}>Connect GitLab</Button>
            </Step>
            <Step testid="step-jira" dot={<Dot kind="later" />} title="Jira" sub="Issues can become cards.">
              <Button size="s" href={href('/welcome', { m: JIRA_CONNECT_MODAL })} data-testid="connect-jira">Connect</Button>
            </Step>
          </section>
        </div>
      </div>
    </Screen>
  )
}

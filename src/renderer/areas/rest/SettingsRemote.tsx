import { useState } from 'react'
import { dispatch, useStore } from '../../store'
import { Button } from '../../ui'

const COPIED_MS = 1500

function PairCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard.writeText(command).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), COPIED_MS)
      },
      () => undefined,
    )
  }
  return (
    <div className="rblock" data-testid="remote-pair-block">
      <span className="rtext">
        <span className="rsub">Run this line on the server to finish pairing.</span>
      </span>
      <div className="rarea">
        <textarea value={command} rows={2} readOnly aria-label="Pairing command" data-testid="remote-command" />
      </div>
      <div className="rblock__actions">
        <span style={{ flex: 1 }} />
        <Button data-testid="remote-copy" onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
      </div>
    </div>
  )
}

export function RemoteSection() {
  const remote = useStore((s) => s.snap.settings.remote)
  const name = useStore((s) => s.snap.settings.thisMac.name)
  if (!remote?.on) return null
  return (
    <section className="surface" data-testid="remote-section">
      <h2 className="rsec__h">Remote</h2>
      <div className="rrow rrow--44" data-testid="remote-host">
        <span className="rrow__label">Server</span>
        <span style={{ flex: 1 }}>{remote.host}</span>
      </div>
      <div className="rrow rrow--44" data-testid="remote-user">
        <span className="rrow__label">User</span>
        <span style={{ flex: 1 }}>{remote.user}</span>
      </div>
      <div className="rrow" data-testid="remote-paired" data-state={remote.paired ? 'yes' : 'no'}>
        <span className="rrow__label">Paired</span>
        <span style={{ flex: 1 }}>{remote.paired ? 'Yes' : 'No'}</span>
        {!remote.paired && (
          <Button variant="primary" data-testid="remote-pair" onClick={() => void dispatch('remote.pair', { name })}>
            Pair this Mac
          </Button>
        )}
      </div>
      {remote.pairCommand && <PairCommand command={remote.pairCommand} />}
    </section>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { Connection } from '../../../shared/contract'
import { jiraTokenProblem } from '../../../shared/contract'
import { jiraEmailProblem, normaliseJiraSite } from '../../../shared/jira-site'
import { setQuery } from '../../router'
import { errorText, send, useStore } from '../../store'
import { Button, Modal } from '../../ui'

const TOKENS_URL = 'https://id.atlassian.com/manage-profile/security/api-tokens'
const SITE_HINT = 'Use a site like yourteam.atlassian.net'
const EMAIL_HINT = 'Enter the email you sign in to Atlassian with'

export const JIRA_CONNECT_MODAL = 'jira-connect'

export function JiraConnectModal() {
  const conn = useStore((s) => s.snap.settings.connections.jira) as Connection | undefined
  const [site, setSite] = useState(conn?.account ?? '')
  const [email, setEmail] = useState(conn?.email ?? '')
  const [tokenOk, setTokenOk] = useState(false)
  const [tokenNote, setTokenNote] = useState('')
  const [touched, setTouched] = useState({ site: false, email: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const token = useRef<HTMLInputElement>(null)
  const first = useRef<HTMLInputElement>(null)

  const siteValid = normaliseJiraSite(site) !== null
  const emailValid = jiraEmailProblem(email) === null
  const ready = siteValid && emailValid && tokenOk && !busy
  const close = () => setQuery({ m: null })

  useEffect(() => {
    first.current?.focus()
    return () => {
      if (token.current) token.current.value = ''
    }
  }, [])

  const clearToken = () => {
    if (token.current) token.current.value = ''
    setTokenOk(false)
    setTokenNote('')
  }

  const submit = async () => {
    const value = token.current?.value ?? ''
    const origin = normaliseJiraSite(site)
    if (!ready || !origin || !value) return
    setBusy(true)
    setError('')
    const result = await send({ name: 'connection.connect', args: { kind: 'jira', site: origin, email: email.trim(), token: value } })
    clearToken()
    if (result.ok) return close()
    setBusy(false)
    setError(errorText(result.error))
    requestAnimationFrame(() => token.current?.focus())
  }

  const onToken = (value: string) => {
    setTokenOk(value.length > 0 && jiraTokenProblem(value) === null)
    setTokenNote(value.length > 0 ? (jiraTokenProblem(value) ?? '') : '')
  }

  return (
    <Modal
      title="Connect Jira"
      onClose={close}
      footer={
        <>
          <Button data-testid="jira-cancel" onClick={close}>Cancel</Button>
          <Button variant="primary" className="btn--wide" disabled={!ready} onClick={() => void submit()} data-testid="jira-connect" data-busy={busy}>
            {busy ? 'Connecting' : 'Connect'}
          </Button>
        </>
      }
    >
      <form
        className="jconn"
        autoComplete="off"
        onSubmit={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void submit()
          }
        }}
        data-testid="jira-form"
      >
        <label className="jconn__k" htmlFor="jira-site">Site</label>
        <input
          ref={first}
          id="jira-site"
          className="finput"
          type="text"
          value={site}
          placeholder="yourteam.atlassian.net"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          onChange={(e) => setSite(e.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, site: true }))}
          data-testid="jira-site"
        />
        {touched.site && site && !siteValid && <div className="jconn__note" data-testid="jira-site-error">{SITE_HINT}</div>}
        <label className="jconn__k" htmlFor="jira-email">Email</label>
        <input
          id="jira-email"
          className="finput"
          type="text"
          inputMode="email"
          value={email}
          placeholder="you@company.com"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, email: true }))}
          data-testid="jira-email"
        />
        {touched.email && email && !emailValid && <div className="jconn__note" data-testid="jira-email-error">{EMAIL_HINT}</div>}
        <label className="jconn__k" htmlFor="jira-token">API token</label>
        <input
          ref={token}
          id="jira-token"
          className="finput"
          type="password"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          onChange={(e) => onToken(e.target.value)}
          data-testid="jira-token"
        />
        {tokenNote && <div className="jconn__note" data-testid="jira-token-error">{tokenNote}</div>}
        <a className="jconn__link" href={TOKENS_URL} target="_blank" rel="noreferrer" data-testid="jira-token-link">Create a token at id.atlassian.com</a>
        {error && <div className="jconn__error" role="alert" data-testid="jira-error">{error}</div>}
      </form>
    </Modal>
  )
}

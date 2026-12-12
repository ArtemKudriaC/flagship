import { useRef, useState } from 'react'
import { Markdown } from './Markdown'
import { isMarkdown } from './mdparse'
import type { Attachment, Message, Project } from '../../shared/contract'
import { href, useRoute } from '../router'
import { toast, useRemoteOn, useStore } from '../store'
import { Button, DropdownPill, IconButton } from './controls'
import { Icon } from './icons'
import { JiraMark, ProjectMark } from './marks'
import { cap, cx, EFFORTS, hhmm } from './util'
import { useVoice } from './voice'
import { VoiceMic } from './voice-mic'
import { pastedFiles, pickFiles, usePreview } from './files'

interface ComposerProps {
  placeholder: string
  onSend: (text: string, attachments: Attachment[]) => void
  line?: boolean
  compact?: boolean
  pills?: { model: string; effort: string; models: string[]; onModel?: (v: string) => void; onEffort?: (v: string) => void }
  testid?: string
  initialAttachments?: Attachment[]
  micTone?: 'plain' | 'ring'
}

export function Composer({ placeholder, onSend, line, compact, pills, testid = 'composer', initialAttachments = [], micTone = 'plain' }: ComposerProps) {
  const [text, setText] = useState('')
  const remote = useRemoteOn()
  const voice = useVoice((t) => setText((cur) => (cur ? `${cur} ${t}` : t)))
  const [files, setFiles] = useState<Attachment[]>(initialAttachments)
  const input = useRef<HTMLInputElement>(null)
  const send = () => {
    const t = text.trim()
    if (!t && !files.length) return
    onSend(t, files)
    setText('')
    setFiles([])
  }
  const pick = (list: Iterable<File> | null) => void pickFiles(list).then((added) => setFiles((cur) => [...cur, ...added]))
  const tools = (
    <>
      <input ref={input} type="file" multiple hidden onChange={(e) => pick(e.target.files)} data-testid={`${testid}-file`} />
      {!remote && <IconButton icon="attach" label="Attach a file" onClick={() => input.current?.click()} data-testid={`${testid}-attach`} />}
      <VoiceMic voice={voice} className={micTone === 'ring' ? 'ibtn--ring' : undefined} testid={`${testid}-mic`} />
      <button type="button" className={cx('ibtn', 'ibtn--ink', compact && 'ibtn--compact')} aria-label="Send" onClick={send} data-testid={`${testid}-send`}>
        <Icon name="send" size={14} />
      </button>
    </>
  )
  const field = (
    <textarea
      className="composer__input"
      rows={1}
      value={text}
      placeholder={voice.hint(placeholder)}
      aria-label={placeholder}
      data-testid={`${testid}-input`}
      style={{ fieldSizing: 'content', maxHeight: 120 } as React.CSSProperties}
      onChange={(e) => setText(e.target.value)}
      onPaste={(e) => {
        const pasted = pastedFiles(e)
        if (!pasted.length || remote) return
        e.preventDefault()
        pick(pasted)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault()
          send()
        }
      }}
    />
  )
  const chips = files.length > 0 && (
    <div className="composer__chips">
      {files.map((f) => (
        <FileChip key={f.id} f={f} onRemove={() => setFiles((c) => c.filter((x) => x.id !== f.id))} />
      ))}
    </div>
  )
  if (line || compact) {
    return (
      <div className={cx('composer', 'composer--line', compact && 'composer--compact')} data-testid={testid}>
        {chips}
        {field}
        {tools}
      </div>
    )
  }
  return (
    <div className="composer" data-testid={testid}>
      {chips}
      {field}
      <div className="composer__bar">
        {pills && (
          <>
            {pills.models.length > 0 && <DropdownPill label="Model" value={pills.model} options={pills.models} onChange={pills.onModel} testid={`${testid}-model`} />}
            <DropdownPill label="Effort" value={cap(pills.effort)} options={EFFORTS.map(cap)} onChange={pills.onEffort} testid={`${testid}-effort`} />
          </>
        )}
        <span className="composer__grow" />
        {tools}
      </div>
    </div>
  )
}

function FileChip({ f, onRemove }: { f: Attachment; onRemove: () => void }) {
  const src = usePreview(f)
  if (f.kind === 'image' && src) {
    return (
      <span className="ic-chip ic-chip--image" title={`${f.name}, ${f.size}`} data-testid="attachment-chip">
        <img src={src} alt={f.name} data-testid="attachment-chip-image" />
        <button type="button" className="ic-chip__x" aria-label="Remove" onClick={onRemove}>✕</button>
      </span>
    )
  }
  return (
    <span className="chip" data-testid="attachment-chip">
      <Icon name="file" size={12} />
      {f.name}
      <button type="button" className="chip__x" aria-label="Remove" onClick={onRemove}>✕</button>
    </span>
  )
}

export function AttachmentPreview({ a }: { a: Attachment }) {
  const src = usePreview(a)
  if (a.kind === 'image' && src) {
    return (
      <span aria-label={a.name} style={{ display: 'block', width: 340, borderRadius: 'var(--r-12)', overflow: 'hidden', boxShadow: 'var(--shadow-ring-inset)', background: 'var(--surface)', color: 'var(--ink)' }} data-testid="attachment-image">
        <span style={{ height: 130, background: 'var(--fill)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <img className="att-img" src={src} alt={a.name} />
        </span>
        <span style={{ display: 'flex', gap: 8, padding: '8px 12px', fontSize: 12 }}>
          <span style={{ flex: 1 }}>{a.name}</span>
          <span style={{ color: 'var(--text-3)' }}>{a.size}</span>
        </span>
      </span>
    )
  }
  if (a.kind === 'image') {
    return (
      <a href="#" aria-label={`Open ${a.name}`} style={{ display: 'block', width: 340, borderRadius: 'var(--r-12)', overflow: 'hidden', boxShadow: 'var(--shadow-ring-inset)', background: 'var(--surface)', textDecoration: 'none', color: 'var(--ink)' }}>
        <div style={{ height: 130, background: 'var(--fill)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: 170, padding: 14, borderRadius: 'var(--r-8)', background: 'var(--surface)', boxShadow: 'var(--shadow-chip)', display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span className="skeleton" style={{ height: 8, width: '60%', background: 'var(--ink-strong-2)' }} />
            <span className="skeleton" style={{ height: 6, width: '100%' }} />
            <span className="skeleton" style={{ height: 6, width: '85%' }} />
            <span className="skeleton" style={{ height: 14, width: '40%', background: 'var(--ink)' }} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, padding: '8px 12px', fontSize: 12 }}>
          <span style={{ flex: 1 }}>{a.name}</span>
          <span style={{ color: 'var(--text-3)' }}>{a.size}</span>
        </div>
      </a>
    )
  }
  if (a.kind === 'pdf') {
    return (
      <a href="#" aria-label={`Open ${a.name}`} style={{ display: 'flex', gap: 12, alignItems: 'center', width: 340, boxSizing: 'border-box', padding: 10, borderRadius: 'var(--r-12)', boxShadow: 'var(--shadow-ring-inset)', background: 'var(--surface)', textDecoration: 'none', color: 'var(--ink)' }}>
        <div style={{ width: 54, height: 70, flex: 'none', borderRadius: 4, background: 'var(--surface)', boxShadow: '0 0 0 1px var(--fill-avatar)', padding: '7px 6px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="skeleton" style={{ height: 4, width: '70%', background: 'var(--text-3)' }} />
          <span className="skeleton" style={{ height: 3, width: '100%' }} />
          <span className="skeleton" style={{ height: 3, width: '80%' }} />
          <span className="skeleton" style={{ height: 3, width: '60%' }} />
        </div>
        <div style={{ lineHeight: 1.4, minWidth: 0 }}>
          <b style={{ fontWeight: 600 }}>{a.name}</b>
          <br />
          <span style={{ color: 'var(--text-2)', fontSize: 12 }}>PDF, {a.pages ?? 1} pages, {a.size}</span>
        </div>
      </a>
    )
  }
  return (
    <div style={{ width: 340, boxSizing: 'border-box', borderRadius: 'var(--r-12)', boxShadow: 'var(--shadow-ring-inset)', background: 'var(--surface)', overflow: 'hidden' }}>
      <div style={{ fontFamily: 'var(--mono)', fontSize: 11.5, padding: '8px 12px', background: 'var(--fill)' }}>
        {(a.rows ?? []).slice(0, 4).map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: 12, fontWeight: i === 0 ? 600 : 400 }}>
            {r.map((c, j) => <span key={j} style={{ flex: 1 }}>{c}</span>)}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', fontSize: 12 }}>
        <span style={{ flex: 1 }}>{a.name}</span>
        <Button size="s" onClick={() => toast('Download is not wired yet')}>Download</Button>
      </div>
    </div>
  )
}

export function MiniCard({ cardKey }: { cardKey: string }) {
  const card = useStore((s) => s.snap.cards[cardKey])
  const route = useRoute()
  if (!card) return null
  return (
    <a className="mini" href={href(route.path, { ...route.query, o: `card:${cardKey}` })} data-testid={`mini-card-${cardKey}`}>
      {card.jira && <JiraMark />}
      <span className="mini__key" title={card.key}>{card.key}</span>
      <span className="mini__title" title={card.title}>{card.title}</span>
    </a>
  )
}

export function ChatMessage({ msg, project, leadName, variant }: { msg: Message; project?: Project; leadName?: string; variant?: 'panel' }) {
  if (msg.author === 'owner') {
    return (
      <div className="msg-owner" data-testid={`msg-${msg.id}`}>
        <span className="msg-time">{hhmm(msg.ts)}</span>
        {msg.attachments.map((a) => <AttachmentPreview key={a.id} a={a} />)}
        {msg.text && <div className="msg-bubble">{msg.text}</div>}
      </div>
    )
  }
  if (variant === 'panel') {
    return (
      <div data-testid={`msg-${msg.id}`}>
        <div className="msg-head">
          <b>{leadName ?? msg.author}</b>
          <span className="msg-time">{hhmm(msg.ts)}</span>
        </div>
        <div style={{ marginTop: 2, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{msg.text}</div>
        {msg.cards.map((k) => <MiniCard key={k} cardKey={k} />)}
        {msg.attachments.map((a) => <AttachmentPreview key={a.id} a={a} />)}
      </div>
    )
  }
  return (
    <div className="msg-lead" data-testid={`msg-${msg.id}`}>
      {project ? <ProjectMark mark={project.mark} size={30} state="dots" /> : <span />}
      <div>
        <div className="msg-head">
          <b>{leadName ?? (project ? `${project.name} lead` : msg.author)}</b>
          <span className="msg-time">{hhmm(msg.ts)}</span>
        </div>
        {!msg.question && isMarkdown(msg.text) ? <Markdown text={msg.text} className="msg-text" /> : <div className={cx('msg-text', msg.question && 'msg-question')}>{msg.text}</div>}
        {msg.cards.map((k) => <MiniCard key={k} cardKey={k} />)}
        {msg.attachments.map((a) => <AttachmentPreview key={a.id} a={a} />)}
      </div>
    </div>
  )
}

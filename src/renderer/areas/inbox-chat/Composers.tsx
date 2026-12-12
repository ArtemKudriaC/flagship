import { useRef, useState } from 'react'
import type { AttachmentX } from '../../../shared/contract-inbox'
import { useRoute } from '../../router'
import { useRemoteOn } from '../../store'
import { Icon, IconButton, pastedFiles, pickFiles, usePreview, useVoice, VoiceMic } from '../../ui'
import { LeadMark, SendArrow } from './parts'
import type { Shape } from '../../../shared/contract'

export interface MentionOption { id: string; label: string; mark?: { shape: Shape }; all?: boolean }

function useDraft(seedText: string, seedFiles: AttachmentX[]) {
  const [text, setText] = useState(seedText)
  const [files, setFiles] = useState<AttachmentX[]>(seedFiles)
  const input = useRef<HTMLInputElement>(null)
  const voice = useVoice((t) => setText((cur) => (cur ? `${cur} ${t}` : t)))
  const pick = (list: Iterable<File> | null) => void pickFiles(list).then((added) => setFiles((cur) => [...cur, ...(added as AttachmentX[])]))
  const remote = useRemoteOn()
  const paste = (e: { clipboardData: DataTransfer | null; preventDefault: () => void }) => {
    const pasted = pastedFiles(e)
    if (!pasted.length || remote) return
    e.preventDefault()
    pick(pasted)
  }
  const take = (): { text: string; files: AttachmentX[] } | null => {
    const t = text.trim()
    if (!t && !files.length) return null
    const out = { text: t, files }
    setText('')
    setFiles([])
    return out
  }
  return { text, setText, files, setFiles, input, pick, paste, take, voice }
}

function Tools({ draft }: { draft: ReturnType<typeof useDraft> }) {
  const remote = useRemoteOn()
  return (
    <>
      <input ref={draft.input} type="file" multiple hidden onChange={(e) => draft.pick(e.target.files)} data-testid="composer-file" />
      {!remote && <IconButton icon="attach" label="Attach a file" iconSize={15} onClick={() => draft.input.current?.click()} data-testid="composer-attach" />}
      <VoiceMic voice={draft.voice} testid="composer-mic" />
    </>
  )
}

function ImageChip({ f, onRemove, children }: { f: AttachmentX; onRemove: () => void; children: React.ReactNode }) {
  const src = usePreview(f)
  if (f.kind !== 'image' || !src) return <>{children}</>
  return (
    <span className="ic-chip ic-chip--image" title={`${f.name}, ${f.size}`} data-testid="attachment-chip">
      <img src={src} alt={f.name} data-testid="attachment-chip-image" />
      <button type="button" className="ic-chip__x" aria-label="Remove" onClick={onRemove} data-testid="attachment-remove">
        ✕
      </button>
    </span>
  )
}

function PendingChips({ draft }: { draft: ReturnType<typeof useDraft> }) {
  if (!draft.files.length) return null
  return (
    <div className="ic-chips">
      {draft.files.map((f) => (
        <ImageChip key={f.id} f={f} onRemove={() => draft.setFiles((c) => c.filter((x) => x.id !== f.id))}>
        <span className="ic-chip" data-testid="attachment-chip">
          <span className="ic-chip__thumb">
            <span className="ic-chip__page" />
          </span>
          <span style={{ lineHeight: 1.3 }}>
            {f.name}
            <br />
            <span style={{ color: 'var(--text-3)' }}>{f.size}</span>
          </span>
          <button type="button" className="ic-chip__x" aria-label="Remove" onClick={() => draft.setFiles((c) => c.filter((x) => x.id !== f.id))} data-testid="attachment-remove">
            ✕
          </button>
        </span>
        </ImageChip>
      ))}
    </div>
  )
}

export function ChatComposer({ label, placeholder, seedFiles, onSend }: { label: string; placeholder: string; seedFiles: AttachmentX[]; onSend: (text: string, files: AttachmentX[]) => void }) {
  const draft = useDraft('', seedFiles)
  const send = () => {
    const out = draft.take()
    if (out) onSend(out.text, out.files)
  }
  return (
    <div className="ic-composer" data-testid="composer">
      <PendingChips draft={draft} />
      <textarea
        className="ic-composer__input"
        rows={1}
        value={draft.text}
        placeholder={draft.voice.hint(placeholder)}
        aria-label={label}
        data-testid="composer-input"
        onChange={(e) => draft.setText(e.target.value)}
        onPaste={(e) => draft.paste(e)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            send()
          }
        }}
      />
      <div className="ic-composer__bar">
        <div style={{ flex: 1 }} />
        <Tools draft={draft} />
        <button type="button" className="ic-gsend ic-gsend--round" aria-label="Send" onClick={send} data-testid="composer-send">
          <Icon name="send" size={14} />
        </button>
      </div>
    </div>
  )
}

const mentionQuery = (text: string): string | null => {
  const m = text.match(/(?:^|\s)@([\w-]*)$/)
  return m ? m[1] : null
}

export function GroupComposer({ seed, options, onSend }: { seed: string; options: MentionOption[]; onSend: (text: string, files: AttachmentX[]) => void }) {
  const draft = useDraft(seed, [])
  const [index, setIndex] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const q = mentionQuery(draft.text)
  const modalOpen = !!useRoute().query.m
  const shown = q === null || dismissed || modalOpen ? [] : options.filter((o) => o.id.startsWith(q.toLowerCase()) || o.label.startsWith(q.toLowerCase()))
  const pickOption = (o: MentionOption) => {
    const handle = o.all ? '@all ' : `@${o.id} lead `
    draft.setText(draft.text.replace(/@[\w-]*$/, handle))
    setIndex(0)
  }
  const send = () => {
    const out = draft.take()
    if (out) onSend(out.text, out.files)
  }
  return (
    <div className="ic-gcomposer" data-testid="composer">
      {shown.length > 0 && (
        <div className="ic-mlist" role="listbox" aria-label="Mention a lead" data-testid="mention-list">
          {shown.map((o, i) => (
            <div
              key={o.id}
              role="option"
              aria-selected={i === index}
              className="ic-mopt"
              onMouseDown={(e) => {
                e.preventDefault()
                pickOption(o)
              }}
              data-testid={`mention-${o.id}`}
            >
              {o.all ? <span className="ic-mopt__all">@</span> : o.mark && <LeadMark shape={o.mark.shape} size={16} fill="var(--fill-avatar)" eye={{ w: 2, h: 5, gap: 2 }} />}
              {o.label}
            </div>
          ))}
        </div>
      )}
      <PendingChips draft={draft} />
      <label className="ic-grow">
        <textarea
          rows={1}
          className="ic-ginput"
          value={draft.text}
          placeholder={draft.voice.hint('Message the group')}
          aria-label="Message the group"
          data-testid="composer-input"
          onChange={(e) => {
            draft.setText(e.target.value)
            setDismissed(false)
            setIndex(0)
          }}
          onPaste={(e) => draft.paste(e)}
          onKeyDown={(e) => {
            if (shown.length > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setIndex((i) => (i + 1) % shown.length)
                return
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                setIndex((i) => (i + shown.length - 1) % shown.length)
                return
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                pickOption(shown[Math.min(index, shown.length - 1)])
                return
              }
              if (e.key === 'Escape') {
                e.stopPropagation()
                setDismissed(true)
                return
              }
            }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <Tools draft={draft} />
        <button type="button" className="ic-gsend" aria-label="Send" onClick={send} data-testid="composer-send">
          <SendArrow />
        </button>
      </label>
    </div>
  )
}

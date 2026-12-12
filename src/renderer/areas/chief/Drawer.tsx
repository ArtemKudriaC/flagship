import { useEffect, useMemo, useRef, useState } from 'react'
import type { Attachment, ChiefMessage } from '../../../shared/contract'
import { href, setQuery, useRoute } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Button, ChatScroller, ChiefMark, Composer, Drawer, Markdown, Menu, VirtualChatRows } from '../../ui'
import { isMarkdown } from '../../ui/mdparse'
import { ActionRows, Spinner, Steps } from './parts'
import { sendToChief, sortedMessages } from './send'

const clock = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

const names = (to: string[]) => (to.length < 2 ? to.join('') : `${to.slice(0, -1).join(', ')} and ${to[to.length - 1]}`)


function Draft({ conv, msg }: { conv: string; msg: ChiefMessage }) {
  const draft = msg.draft!
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(draft.text)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (editing) field.current?.focus()
  }, [editing])
  const send = () => {
    const text = body.trim() || draft.text
    const sentText = `Sent to ${draft.to.length} ${draft.to.length === 1 ? 'lead' : 'leads'} at ${clock(new Date().toISOString())}.`
    void dispatch('chief.confirm', editing ? { conversation: conv, draft: draft.id, text } : { conversation: conv, draft: draft.id }, () => [
      set(['chief', conv, 'messages', msg.id], { ...msg, text: sentText, muted: true, draft: undefined }),
    ])
  }
  return (
    <>
      <div className="chief__draft" data-testid="chief-draft">
        <div className="chief__draftto">To {names(draft.to)} {draft.to.length === 1 ? 'lead' : 'leads'}</div>
        {editing ? (
          <textarea ref={field} className="chief__draftedit" value={body} onChange={(e) => setBody(e.target.value)} data-testid="chief-draft-field" />
        ) : (
          draft.text
        )}
      </div>
      <div className="chief__draftbar">
        <Button size="s" variant="primary" onClick={send} data-testid="chief-draft-send">Send</Button>
        <Button size="s" onClick={() => setEditing(true)} data-testid="chief-draft-edit">Edit</Button>
      </div>
    </>
  )
}

export function ChiefLine({ conv, msg }: { conv: string; msg: ChiefMessage }) {
  if (msg.author === 'owner') {
    return (
      <div className="chief__owner" data-testid={`chief-msg-${msg.id}`}>
        <span className="chief__time">{clock(msg.ts)}</span>
        <div className="chief__bubble">{msg.text}</div>
      </div>
    )
  }
  return (
    <div className="chief__chiefmsg" data-testid={`chief-msg-${msg.id}`}>
      <ChiefMark size={22} />
      <div className="chief__chiefbody">
        {msg.pending ? (
          <span className="chief__pending"><Spinner />{msg.text}</span>
        ) : msg.muted ? (
          <span style={{ color: 'var(--text-2)' }}>{msg.text}</span>
        ) : (
          <>
            <Steps steps={msg.steps} small />
            {isMarkdown(msg.text) ? <Markdown text={msg.text} /> : msg.text}
            <ActionRows actions={msg.actions.filter((a) => a.text)} />
            {msg.draft && <Draft conv={conv} msg={msg} />}
          </>
        )}
      </div>
    </div>
  )
}

export function newConversation(): string {
  const id = `chief-${Date.now().toString(36)}`
  const now = new Date().toISOString()
  void dispatch('chief.new', { id }, () => [set(['chief', id], { id, title: 'New conversation', updatedAt: now, messages: {} })])
  return id
}

export function useConversation() {
  const route = useRoute()
  const chief = useStore((s) => s.snap.chief)
  const conv = useMemo(() => {
    const given = route.query.c ? chief[route.query.c] : undefined
    return given ?? Object.values(chief).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  }, [chief, route.query.c])
  const messages = useMemo(() => sortedMessages(conv?.messages), [conv])
  return { route, chief, conv, messages }
}

export function ChiefComposer({ conv, preset }: { conv?: string; preset: Attachment[] }) {
  const leads = useStore((s) => s.snap.leads)
  const models = useMemo(() => [...new Set(Object.values(leads).map((l) => l.model).filter(Boolean))], [leads])
  const [model, setModel] = useState<string | undefined>()
  const commonEffort = useMemo(() => {
    const n = new Map<string, number>()
    for (const l of Object.values(leads)) n.set(l.effort, (n.get(l.effort) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'high'
  }, [leads])
  const [picked, setEffort] = useState<string | undefined>()
  const effort = picked ?? commonEffort
  const canPick = useStore((s) => s.snap.settings.chief?.canPickModel === true)
  return (
    <Composer
      key={`${conv}-${preset[0]?.name ?? ''}`}
      placeholder="Ask the chief, or tell a lead"
      testid="chief-composer"
      micTone="ring"
      initialAttachments={preset}
      pills={canPick ? { model: model ?? models[0] ?? '', effort, models, onModel: setModel, onEffort: (v) => setEffort(v.toLowerCase()) } : undefined}
      onSend={(text, files) => sendToChief(conv, text, canPick ? { model: model ?? models[0], effort, attachments: files } : { attachments: files })}
    />
  )
}

export function ChiefLog({ conv, messages }: { conv?: string; messages: ChiefMessage[] }) {
  const scroll = useRef<HTMLDivElement>(null)
  return (
    <ChatScroller
      count={messages.length}
      ownLast={messages[messages.length - 1]?.author === 'owner'}
      resetKey={conv}
      testid="chief-log"
      scrollRef={scroll}
      tail={
        messages.length > 0 && messages[messages.length - 1].author === 'owner' ? (
          <div className="chief__thinking" data-testid="chief-thinking"><span className="chief__pending"><Spinner />Thinking</span></div>
        ) : null
      }
    >
      <VirtualChatRows items={messages} keyOf={(m) => m.id} render={(m) => <ChiefLine conv={conv!} msg={m} />} scrollRef={scroll} padX={16} padY={16} gap={16} />
    </ChatScroller>
  )
}

export function ChiefDrawer() {
  const { route, chief, conv, messages } = useConversation()
  const [history, setHistory] = useState(false)
  const close = () => setQuery({ o: null, c: null, att: null })
  const preset: Attachment[] = route.query.att ? [{ id: 'preset', name: route.query.att, kind: 'image', size: '1 KB' }] : []

  return (
    <Drawer label="Chief" width={460} onClose={close}>
      <header className="chief__head">
        <ChiefMark size={24} />
        <b style={{ fontSize: 14 }}>Chief</b>
        <span className="chief__title" title={conv?.title}>{conv?.title}</span>
        <span style={{ flex: 1 }} />
        <span style={{ position: 'relative' }}>
          <Button size="s" onClick={() => setHistory((h) => !h)} data-testid="chief-history">History</Button>
          {history && (
            <Menu
              testid="chief-history-menu"
              onClose={() => setHistory(false)}
              style={{ top: 34, right: 0 }}
              items={Object.values(chief)
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                .map((c) => ({ id: c.id, label: c.title, icon: 'chat' as const, testid: `chief-history-${c.id}`, onSelect: () => setQuery({ c: c.id }) }))}
            />
          )}
        </span>
        <Button size="s" onClick={() => setQuery({ c: newConversation() })} data-testid="chief-new">New</Button>
        <a className="chief__x" href={href(route.path, { ...route.query, o: null, c: null, att: null })} aria-label="Close" data-testid="chief-close">✕</a>
      </header>
      <ChiefLog conv={conv?.id} messages={messages} />
      <ChiefComposer conv={conv?.id} preset={preset} />
    </Drawer>
  )
}

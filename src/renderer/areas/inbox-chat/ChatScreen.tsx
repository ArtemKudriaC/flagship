import { useEffect, useMemo, useRef } from 'react'
import type { Snapshot, Thread } from '../../../shared/contract'
import type { AttachmentX } from '../../../shared/contract-inbox'
import { href, setQuery, useRoute } from '../../router'
import { Screen } from '../../shell/Screen'
import { applyOps, dispatch, send, set, toast, useStore } from '../../store'
import { Button, Menu, isOpenCard, plural, type MenuItem } from '../../ui'
import { ChatSidebar } from './ChatSidebar'
import { ChatComposer, GroupComposer, type MentionOption } from './Composers'
import { MessageList } from './Messages'
import { LeadMark } from './parts'
import { lastN, leadName, useThreadGroups } from './threads'

function useOpenCards(project?: string): number {
  return useStore((s) => {
    let n = 0
    for (const c of Object.values(s.snap.cards)) if (c.project === project && isOpenCard(c)) n++
    return n
  })
}

function LeadHeader({ thread }: { thread: Thread }) {
  const project = thread.project ?? ''
  const mark = useStore((s) => s.snap.projects[project]?.mark)
  const status = useStore((s) => s.snap.leads[project]?.status.text)
  const open = useOpenCards(project)
  const isLead = thread.kind === 'lead'
  return (
    <header className="header ic-header" data-testid="header">
      {isLead && mark && <LeadMark shape={mark.shape} size={18} fill={mark.color} eye={{ w: 2, h: 5, gap: 3 }} />}
      <h1># {thread.title}</h1>
      <span style={{ color: 'var(--text-2)' }}>{isLead ? `${status ?? 'Idle'} · ${plural(open, 'open card', 'open cards')}` : project}</span>
      <div className="grow" />
      {project && (
        <Button href={href('/cards', { project })} data-testid="chat-cards">
          Cards
        </Button>
      )}
    </header>
  )
}

function GroupHeader({ thread }: { thread: Thread }) {
  const route = useRoute()
  const projects = useStore((s) => s.snap.projects)
  const menu = route.query.menu
  const members = thread.members
  const responder = thread.defaultResponder ?? members[0] ?? ''
  const candidates = Object.values(projects).filter((p) => !p.archived && !members.includes(p.id))
  const close = () => setQuery({ menu: null })
  const answers: MenuItem[] = [
    ...members.map((p) => ({
      id: `resp-${p}`,
      label: leadName(p),
      icon: 'check' as const,
      checked: thread.defaultResponder === p,
      onSelect: () => void dispatch('thread.setResponder', { id: thread.id, project: p }, () => [set(['threads', thread.id, 'defaultResponder'], p)]),
    })),
    {
      id: 'resp-all',
      label: 'All leads',
      icon: 'check' as const,
      checked: thread.defaultResponder === 'all',
      onSelect: () => void dispatch('thread.setResponder', { id: thread.id, project: 'all' }, () => [set(['threads', thread.id, 'defaultResponder'], 'all')]),
    },
  ]
  const additions: MenuItem[] = candidates.map((p) => ({
    id: `add-${p.id}`,
    label: leadName(p.id),
    icon: 'link' as const,
    onSelect: () => void dispatch('thread.addLead', { id: thread.id, project: p.id }, () => [set(['threads', thread.id, 'members'], [...members, p.id])]),
  }))
  return (
    <header className="header ic-header" data-testid="header">
      <h1># {thread.title}</h1>
      <span className="ic-stack" data-testid="group-marks">
        {members.map((p, i) => {
          const mark = projects[p]?.mark
          return (
            <span key={p} style={{ marginLeft: i ? -5 : 0, display: 'inline-flex' }}>
              {mark && <LeadMark shape={mark.shape} size={18} fill="var(--fill-avatar)" eye={{ w: 2, h: 6, gap: 3 }} ring />}
            </span>
          )
        })}
      </span>
      <span style={{ color: 'var(--text-2)' }}>{members.length} {members.length === 1 ? 'lead' : 'leads'}</span>
      <div className="grow" />
      <span className="ic-pop">
        <Button onClick={() => setQuery({ menu: menu === 'answers' ? null : 'answers' })} data-testid="group-answers">
          <span className="ic-dim">Answers</span> {responder === 'all' ? 'all leads' : leadName(responder)} <span className="ic-caret">▾</span>
        </Button>
        {menu === 'answers' && <Menu items={answers} onClose={close} style={{ width: 200, top: 34, right: 0 }} testid="answers-menu" />}
      </span>
      <span className="ic-pop">
        <Button
          onClick={() => {
            if (!candidates.length) toast('Every lead is in this group already')
            else setQuery({ menu: menu === 'addlead' ? null : 'addlead' })
          }}
          data-testid="group-add-lead"
        >
          Add a lead
        </Button>
        {menu === 'addlead' && <Menu items={additions} onClose={close} style={{ width: 200, top: 34, right: 0 }} testid="addlead-menu" />}
      </span>
    </header>
  )
}

const mentionTarget = (text: string, fallback?: string): string | undefined => {
  const m = text.match(/@(all\b|([\w-]+) lead\b)/)
  if (!m) return fallback
  return m[1] === 'all' ? 'all' : m[2]
}

function ThreadView({ thread }: { thread: Thread }) {
  const route = useRoute()
  const projects = useStore((s) => s.snap.projects)
  const group = thread.kind === 'group'
  const readFor = useRef<string | null>(null)
  useEffect(() => {
    if (thread.unread <= 0 || readFor.current === thread.id) return
    const timer = setTimeout(() => {
      readFor.current = thread.id
      useStore.setState((s) => ({ snap: applyOps(s.snap, [set(['threads', thread.id, 'unread'], 0)]) }))
      void send({ name: 'thread.read', args: { id: thread.id } })
    }, 2500)
    return () => clearTimeout(timer)
  }, [thread.id, thread.unread])

  const post = (text: string, files: AttachmentX[]) => {
    const pid = `pending-${Date.now()}`
    const optimistic = (snap: Snapshot) => [
      set(['messages', thread.id, pid], { id: pid, n: lastN(snap.messages[thread.id]) + 1, ts: new Date().toISOString(), author: 'owner', text, attachments: files, cards: [] }),
    ]
    if (thread.kind === 'lead' && thread.project && !files.length) void dispatch('lead.tell', { project: thread.project, text }, optimistic)
    else {
      const to = group ? mentionTarget(text, thread.defaultResponder) : undefined
      void dispatch('thread.post', { thread: thread.id, text, attachments: files, ...(to ? { to } : {}) }, optimistic)
    }
  }

  const options = useMemo<MentionOption[]>(
    () => [
      ...thread.members.map((p) => ({ id: p, label: leadName(p), mark: projects[p] ? { shape: projects[p].mark.shape } : undefined })),
      { id: 'all', label: 'all leads', all: true },
    ],
    [thread.members, projects],
  )
  const pending = route.query.pending
  const seedFiles = useMemo<AttachmentX[]>(() => {
    if (!pending) return []
    const [name, size] = pending.split('|')
    return [{ id: 'seed-1', name, kind: 'image', size: size ?? '' }]
  }, [pending])
  const label = thread.kind === 'lead' ? `Message the ${thread.project} lead` : `Message # ${thread.title}`
  const placeholder = thread.kind === 'lead' ? `Message # ${thread.title}, or describe a task` : `Message # ${thread.title}`

  return (
    <>
      {group ? <GroupHeader thread={thread} /> : <LeadHeader thread={thread} />}
      <MessageList key={thread.id} thread={thread} variant={group ? 'group' : 'chat'} />
      {group ? (
        <GroupComposer key={`${thread.id}:${route.query.draft ?? ''}`} seed={route.query.draft ?? ''} options={options} onSend={post} />
      ) : (
        <ChatComposer key={`${thread.id}:${pending ?? ''}`} label={label} placeholder={placeholder} seedFiles={seedFiles} onSend={post} />
      )}
    </>
  )
}

export function ChatScreen({ id }: { id?: string }) {
  const { leads } = useThreadGroups()
  const found = useStore((s) => (id ? s.snap.threads[id] : undefined))
  const thread = found ?? (id ? undefined : leads[0])
  return (
    <Screen sidebar={<ChatSidebar activeId={thread?.id} />} header={null}>
      {thread ? (
        <ThreadView thread={thread} />
      ) : (
        <>
          <header className="header ic-header" data-testid="header">
            <h1>Chat</h1>
          </header>
          <div className="ib-empty" data-testid="chat-empty">
            <div>
              <div className="ib-empty__title">{id ? 'This chat is gone' : 'No chats yet'}</div>
              <div style={{ color: 'var(--text-2)' }}>Pick a lead on the left, or start a group with +.</div>
            </div>
          </div>
        </>
      )}
    </Screen>
  )
}

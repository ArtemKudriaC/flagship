import { useVirtualizer } from '@tanstack/react-virtual'
import { Fragment, memo, useMemo, useRef, type ReactNode } from 'react'
import type { Card, Thread } from '../../../shared/contract'
import { authorProject, leadAuthor, type MessageX } from '../../../shared/contract-inbox'
import { href, useRoute } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Answering, Button, ChatScroller, JiraMark, Markdown } from '../../ui'
import { isMarkdown } from '../../ui/mdparse'
import { hhmm } from '../../ui/util'
import { AttachmentView, eyeFor, LeadMark } from './parts'
import { leadName, mergeMessages, responders } from './threads'

type Variant = 'chat' | 'group'

const STATE_WORD: Record<Card['state'], string> = {
  queued: 'Queued',
  running: 'Running',
  checks: 'Checks running',
  waiting: 'Waits for you',
  review: 'In review',
  done: 'Done',
  failed: 'Failed',
  held: 'On hold',
  archived: 'Archived',
}

function MiniCardLink({ cardKey }: { cardKey: string }) {
  const card = useStore((s) => s.snap.cards[cardKey])
  const route = useRoute()
  if (!card) return null
  const word = card.state === 'running' && card.worker ? `Running, ${card.worker}` : STATE_WORD[card.state]
  return (
    <a className="ic-mini" href={href(route.path, { ...route.query, o: `card:${cardKey}` })} data-testid={`mini-card-${cardKey}`}>
      <span className="ic-mini__key">
        {card.jira && <JiraMark />}
        {card.key}
      </span>
      <b>{card.title}</b>
      <span className="ic-mini__state">{word}</span>
    </a>
  )
}

function boldKey(text: string, key?: string): ReactNode {
  if (!key || !text.startsWith(key)) return text
  return (
    <>
      <b>{key}</b>
      {text.slice(key.length)}
    </>
  )
}

function QuestionBlock({ m }: { m: MessageX }) {
  const key = m.cards[0]
  const ask = useStore((s) => {
    for (const a of Object.values(s.snap.asks)) if (a.card === key && a.status === 'open') return a
    return undefined
  })
  return (
    <div className="ic-qblock" data-testid={`question-${m.id}`}>
      <p>{boldKey(m.text, key)}</p>
      {ask && (
        <div className="ic-qblock__actions">
          <Button
            variant="primary"
            size="l"
            onClick={() => void dispatch('ask.decide', { id: ask.id, decision: 'approve' }, () => [set(['asks', ask.id, 'status'], 'approved')])}
            data-testid="chat-approve"
          >
            Approve and merge
          </Button>
          <Button size="l" href={href('/inbox', { ask: ask.id })} data-testid="chat-open-inbox">
            Open in Inbox
          </Button>
        </div>
      )}
    </div>
  )
}

function Mentions({ text }: { text: string }) {
  const parts = text.split(/(@all\b|@[\w-]+ lead\b)/)
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <span key={i} className="ic-mention">{p}</span> : <Fragment key={i}>{p}</Fragment>))}
    </>
  )
}

const MessageRow = memo(function MessageRow({ m, variant, thread }: { m: MessageX; variant: Variant; thread: Thread }) {
  const project = authorProject(m.author)
  const mark = useStore((s) => (project ? s.snap.projects[project]?.mark : undefined))
  if (!project) {
    return (
      <div className={m.attachments.length ? 'msg-owner msg-owner--att' : 'msg-owner'} data-testid={`msg-${m.id}`}>
        <span className="msg-time">{hhmm(m.ts)}</span>
        {m.attachments.map((a) => (
          <AttachmentView key={a.id} a={a} thread={thread.id} />
        ))}
        {m.text && <div className="msg-bubble">{variant === 'group' ? <Mentions text={m.text} /> : m.text}</div>}
      </div>
    )
  }
  const name = leadName(project)
  if (variant === 'group') {
    return (
      <div className="ic-lead ic-lead--group" data-testid={`msg-${m.id}`}>
        <span className="ic-lead__mark">
          {mark && <LeadMark shape={mark.shape} size={28} fill="var(--fill-avatar)" eye={{ w: 2, h: 9, gap: 4 }} />}
        </span>
        <div>
          <div className="ic-lead__head ic-lead__head--group">
            <b>{name}</b>
            <span className="msg-time">{hhmm(m.ts)}</span>
          </div>
          {isMarkdown(m.text) ? <Markdown text={m.text} className="ic-lead__md" /> : <div className="ic-lead__plain">{m.text}</div>}
        </div>
      </div>
    )
  }
  const paragraphs = m.text.split('\n')
  return (
    <div className="ic-lead" data-testid={`msg-${m.id}`}>
      {mark ? <LeadMark shape={mark.shape} size={30} fill={mark.color} eye={eyeFor(m.mark ?? 'dots', 30)} /> : <span />}
      <div>
        <div className="ic-lead__head">
          <b>{name}</b>
          <span className="msg-time">{hhmm(m.ts)}</span>
        </div>
        {m.question ? (
          <QuestionBlock m={m} />
        ) : (
          <>
            {isMarkdown(m.text) ? (
              <Markdown text={m.text} className="ic-lead__md" />
            ) : (
              paragraphs.map((p, i) => (
                <p key={i} className="ic-lead__p">{p}</p>
              ))
            )}
            {m.cards.map((k) => (
              <MiniCardLink key={k} cardKey={k} />
            ))}
          </>
        )}
        {m.attachments.map((a) => (
          <div key={a.id} style={{ marginTop: 8 }}>
            <AttachmentView a={a} thread={thread.id} />
          </div>
        ))}
      </div>
    </div>
  )
})

function ThreadAnswer({ project, list, variant, pad }: { project: string; list: MessageX[]; variant: Variant; pad: { x: number; y: number } }) {
  const lead = useStore((s) => s.snap.leads[project])
  const mark = useStore((s) => s.snap.projects[project]?.mark)
  const group = variant === 'group'
  const avatar = mark ? <LeadMark shape={mark.shape} size={group ? 28 : 30} fill={group ? 'var(--fill-avatar)' : mark.color} eye={group ? { w: 2, h: 9, gap: 4 } : eyeFor('dots', 30)} /> : null
  return <Answering lead={lead} messages={list} author={leadAuthor(project)} name={leadName(project)} avatar={avatar} variant={variant} style={{ margin: `0 ${pad.x}px ${pad.y}px` }} />
}

export function MessageList({ thread, variant }: { thread: Thread; variant: Variant }) {
  const messages = useStore((s) => s.snap.messages[thread.id])
  const list = useMemo(() => mergeMessages(messages), [messages])
  const parent = useRef<HTMLDivElement>(null)
  const group = variant === 'group'
  const padX = group ? 22 : 28
  const padY = group ? 18 : 20
  const gap = group ? 16 : 18
  const v = useVirtualizer({
    count: list.length,
    getScrollElement: () => parent.current,
    estimateSize: () => 80,
    overscan: 6,
    paddingStart: padY,
    paddingEnd: padY,
    getItemKey: (i) => list[i]?.id ?? i,
  })
  const count = list.length
  const who = useMemo(() => responders(thread, list), [thread, list])
  const tail = who.map((p) => <ThreadAnswer key={p} project={p} list={list} variant={variant} pad={{ x: padX, y: padY }} />)
  return (
    <ChatScroller
      count={count}
      ownLast={list[count - 1]?.author === 'owner'}
      resetKey={thread.id}
      className={group ? 'ic-msgs ic-msgs--group' : 'ic-msgs'}
      testid="message-list"
      scrollRef={parent}
      tail={tail}
    >
      <div style={{ height: v.getTotalSize(), position: 'relative', width: '100%' }}>
        {v.getVirtualItems().filter((r) => r.index < count).map((r) => (
          <div
            key={r.key}
            ref={v.measureElement}
            data-index={r.index}
            className="ic-vrow"
            style={{ transform: `translateY(${r.start}px)`, padding: `0 ${padX}px ${r.index < count - 1 ? gap : 0}px` }}
          >
            <MessageRow m={list[r.index]} variant={variant} thread={thread} />
          </div>
        ))}
      </div>
    </ChatScroller>
  )
}

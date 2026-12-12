import { useMemo, useRef } from 'react'
import type { Lead, Project } from '../../../shared/contract'
import { dispatch, set, useStore } from '../../store'
import { leadAuthor } from '../../../shared/contract-inbox'
import { mergeMessages } from '../inbox-chat/threads'
import { Answering, ChatMessage, ChatScroller, Composer, VirtualChatRows } from '../../ui'

export function LeadPanel({ project, lead }: { project: Project; lead: Lead }) {
  const thread = `lead-${project.id}`
  const messages = useStore((s) => s.snap.messages[thread])
  const list = useMemo(() => mergeMessages(messages), [messages])
  const stopped = lead.state === 'stopped'
  const scroll = useRef<HTMLDivElement>(null)
  const name = lead.name ?? `${project.name} lead`
  return (
    <section className="lead" aria-label={`Talk to the ${name}`} data-testid="lead-panel">
      <div className="lead__head">
        <b>{name}</b>
        {stopped ? (
          <span style={{ fontSize: 'var(--fs-meta)', color: 'var(--text-2)' }}>Does nothing until you start it</span>
        ) : lead.now ? (
          <span style={{ fontSize: 'var(--fs-meta)', color: 'var(--ink-strong-2)' }} data-testid="lead-now">
            <span className="lead__dot" />
            Now: {lead.now}
          </span>
        ) : null}
      </div>
      <ChatScroller
        key={project.id}
        count={list.length}
        ownLast={list[list.length - 1]?.author === 'owner'}
        resetKey={project.id}
        scrollClassName="lead__log"
        testid="lead-log"
        scrollRef={scroll}
        tail={<Answering project={project.id} lead={lead} messages={list} author={leadAuthor(project.id)} name={name} variant="panel" />}
      >
        <VirtualChatRows items={list} keyOf={(m) => m.id} render={(m) => <ChatMessage msg={m} variant="panel" leadName={name} />} scrollRef={scroll} padX={0} padY={0} gap={14} />
      </ChatScroller>
      <div className="lead__compose">
        <Composer
          compact
          placeholder={`Tell the ${project.name} lead`}
          testid="lead-composer"
          onSend={(text, attachments) => {
            const n = list.length + 1
            void dispatch('lead.tell', { project: project.id, text, attachments }, () => [
              set(['messages', thread, `pending-${n}`], { id: `pending-${n}`, n, ts: new Date().toISOString(), author: 'owner', text, attachments, cards: [] }),
            ])
          }}
        />
      </div>
    </section>
  )
}

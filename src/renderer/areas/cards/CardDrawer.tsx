import { Fragment, type ReactNode } from 'react'
import type { Card, Project } from '../../../shared/contract'
import { setQuery } from '../../router'
import { cardActions } from './actions'
import { dispatch, set, useStore } from '../../store'
import { Answering, Button, ChatScroller, Composer, Drawer, Icon, IconButton, JiraMark, Markdown, Menu, ProjectMark, hhmm } from '../../ui'
import { Anchor, useMenu } from './menus'
import { badgeText, checkSummary, firstInLine, initials, jiraUrl, riskLabel, STATE_LABEL } from './model'
import { hasShot, Shot } from './Shot'

const GITLAB =
  'm23.6004 9.5927-.0337-.0862L20.3.9814a.851.851 0 0 0-.3362-.405.8748.8748 0 0 0-.9997.0539.8748.8748 0 0 0-.29.4399l-2.2055 6.748H7.5375l-2.2057-6.748a.8573.8573 0 0 0-.29-.4412.8748.8748 0 0 0-.9997-.0537.8585.8585 0 0 0-.3362.4049L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 0 0 2.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 0 0 1.2197 0l1.4995-1.1321 2.4619-1.8633 5.006-3.7489.0125-.01a6.0682 6.0682 0 0 0 2.0094-7.003z'

const round = { strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const CheckDone = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="11" fill="var(--ink)" />
    <path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="var(--on-ink)" strokeWidth="2.6" {...round} />
  </svg>
)

const CheckFailed = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="none" stroke="var(--ink)" strokeWidth="2.2" />
    <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)

const Clock = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="var(--text-2)" />
    <path d="M12 6.5V12l3.5 2" stroke="var(--on-ink)" strokeWidth="2.4" fill="none" strokeLinecap="round" />
  </svg>
)

const Fixed = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="var(--ink)" />
    <path d="M7.5 12.5l3 3 6-6" fill="none" stroke="var(--on-ink)" strokeWidth="2.4" {...round} />
  </svg>
)

const Fixing = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="var(--fill-avatar)" strokeWidth="3" />
    <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
  </svg>
)

function CheckMark({ state, legacy, failed }: { state: 'met' | 'partial' | 'open'; legacy: boolean; failed: boolean }) {
  if (state === 'met') return legacy ? <span className="cards-ck cards-ck--met" /> : <CheckDone />
  if (state === 'partial') return <span className="cards-ck cards-ck--half" />
  return failed ? <CheckFailed /> : <span className="cards-ck cards-ck--open" />
}

function Activity({ card, project, legacy }: { card: Card; project: Project; legacy: boolean }) {
  const icon = (who: string): ReactNode => {
    if (who === 'You') return <span className="cards-act-ico cards-act-ico--me">AK</span>
    if (who === 'Daily job') return <span className="cards-act-ico cards-act-ico--sq"><Clock /></span>
    const w = who.match(/^Worker (\d+)$/)
    if (w) return <span className="cards-act-ico cards-act-ico--sq">W{w[1]}</span>
    if (who.endsWith(' lead')) return <span className="cards-act-ico" style={{ background: project.mark.color }} />
    return <span className="cards-act-ico">{initials(who)}</span>
  }
  return (
    <>
      <h2 className={legacy ? 'cards-h2 cards-h2--legacy cards-h2--activity' : 'cards-h2'}>Activity</h2>
      <div className={legacy ? 'cards-act-list cards-act-list--legacy' : 'cards-act-list'} data-testid="card-activity">
        {card.activity.map((a, i) => (
          <Fragment key={i}>
            {icon(a.who)}
            <span>
              <b>{a.who}</b> <span className="cards-mute">{a.text}</span>
              {a.code && (
                <>
                  <br />
                  <span className="cards-code">{a.code.split('\n').map((l, j) => <Fragment key={j}>{j > 0 && <br />}{l}</Fragment>)}</span>
                </>
              )}
              {a.say && (
                <>
                  <br />
                  <span className="cards-say">{a.say}</span>
                </>
              )}
            </span>
            <time>{hhmm(a.ts)}</time>
          </Fragment>
        ))}
      </div>
    </>
  )
}

function Checks({ card, legacy }: { card: Card; legacy: boolean }) {
  if (!card.checks.length) return null
  const { met, total } = checkSummary(card)
  const meta = !legacy && met === 0 && card.state === 'queued' ? `${total} conditions` : `${met} of ${total} met`
  return (
    <>
      <h2 className={legacy ? 'cards-h2 cards-h2--legacy' : 'cards-h2'}>
        {legacy ? 'Checks' : 'Done when'} <span className="cards-h2__meta">{meta}</span>
      </h2>
      <div className={legacy ? 'cards-checks cards-checks--legacy' : 'cards-checks'} data-testid="card-checks">
        {card.checks.map((c, i) => (
          <Fragment key={i}>
            <CheckMark state={c.state} legacy={legacy} failed={card.state === 'failed'} />
            <span>{c.text}</span>
            {legacy && <span className="cards-checks__note">{c.note ?? ''}</span>}
          </Fragment>
        ))}
      </div>
    </>
  )
}

function ReviewSections({ card, project }: { card: Card; project: Project }) {
  const review = card.review!
  const first = review.reviewer.split(' ')[0]
  return (
    <>
      <div className="cards-panel cards-panel--row" data-testid="card-mr-panel">
        {review.mr.url.includes('gitlab') ? (
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="var(--ink)"><path d={GITLAB} /></svg>
        ) : (
          <Icon name="link" size={14} />
        )}
        <a className="cards-panel__link" style={{ marginLeft: 0, whiteSpace: 'nowrap', fontWeight: 600 }} href={review.mr.url} target="_blank" rel="noreferrer" data-testid="card-mr-link">{review.mr.id} ↗</a>
        {review.reviewer && (
          <>
            <span className="cards-mute">Reviewer</span>
            <span className="cards-act-ico">{initials(review.reviewer)}</span>
            <b style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>{review.reviewer}</b>
          </>
        )}
        {review.mergeNote && <span className="cards-mute" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{review.mergeNote}</span>}
      </div>
      <h2 className="cards-h2">
        Merge request
        <a className="cards-h2__right" href={review.mr.url} target="_blank" rel="noreferrer" data-testid="card-description-link">Full description ↗</a>
      </h2>
      <Markdown text={review.mr.description} className="cards-mrdesc" />
      {(hasShot(review.mr.before) || hasShot(review.mr.after)) && <div className="cards-shots">
        {(['before', 'after'] as const).map((side) => (
          <figure key={side}>
            <button type="button" className="cards-shot" onClick={() => setQuery({ m: `shot:${card.key}:${side}` })} data-testid={`shot-${side}`}>
              <Shot id={review.mr[side] ?? ''} label={side === 'before' ? 'Before' : 'After'} />
            </button>
            <figcaption>{side === 'before' ? 'Before' : 'After'}</figcaption>
          </figure>
        ))}
      </div>}
      <h2 className="cards-h2">
        Review comments<span className="cards-h2__meta">{review.comments.length}</span>
        {review.maxRounds > 0 && <span className="cards-rounds">
          {Array.from({ length: review.maxRounds }, (_, i) => <span key={i} className={i < review.round ? undefined : 'cards-rounds__off'} />)}
          <span>Round {review.round} of {review.maxRounds}</span>
        </span>}
      </h2>
      <div className="cards-comments" data-testid="card-comments">
        {review.comments.map((c) => (
          <div key={c.id} className="cards-comment">
            <span className="cards-act-ico">{initials(c.author)}</span>
            <div>
              <div className="cards-comment__head">
                <b>{c.author}</b>
                {c.file && <span className="cards-comment__file">{c.file}</span>}
                {c.at && <span className="cards-comment__at">{c.at}</span>}
              </div>
              <div className="cards-comment__text">{c.text}</div>
              <div>
                {c.resolved ? (
                  <span className="cards-comment__fix"><Fixed />{c.fix ?? 'Fixed by the lead'}</span>
                ) : (
                  <span className="cards-comment__fix" style={{ fontWeight: 500 }}><Fixing />The lead is fixing it, round {review.round}</span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      {review.reviewer && review.maxRounds > 0 && <div className="cards-note">If {first} asks for more after round {review.maxRounds}, the lead stops and the card comes to you.</div>}
      <Activity card={card} project={project} legacy={false} />
    </>
  )
}

function Panel({ card, queue, cards }: { card: Card; queue: string[] | undefined; cards: Record<string, Card> }) {
  const key = card.key
  const close = () => setQuery({ o: null, menu: null })
  if (card.state === 'queued' || card.state === 'held') {
    const first = firstInLine(card, queue, cards)
    const goesFirst = (queue ?? []).filter((k) => cards[k]?.state === 'queued').indexOf(key)
    const hold = () => void dispatch('card.hold', { key }, () => [set(['cards', key, 'state'], 'held')])
    const toEnd = () => {
      const order = [...(queue ?? []).filter((k) => k !== key), key]
      void dispatch('card.moveToEnd', { key }, () => [set(['queue', card.project], order)])
    }
    const release = () => void dispatch('card.release', { key }, () => [set(['cards', key, 'state'], 'queued')])
    return (
      <div className="cards-panel" data-testid="card-panel">
        {card.state === 'held' ? (
          <><b>On hold</b>, it does not start until you release it.</>
        ) : first ? (
          <><b>Starts next</b>{card.detail?.eta ? `, when a worker frees, ${card.detail.eta}.` : '.'}</>
        ) : (
          <><b>Waits in line</b>, {goesFirst} {goesFirst === 1 ? 'card goes' : 'cards go'} first.</>
        )}
        <div className="cards-panel__btns">
          {card.state === 'held' ? (
            <Button onClick={release} data-testid="card-release">Release it</Button>
          ) : (
            <Button onClick={hold} data-testid="card-hold">Hold it</Button>
          )}
          <Button onClick={toEnd} data-testid="card-move-end">Move to the end</Button>
        </div>
      </div>
    )
  }
  if (card.state === 'failed' && card.detail?.failure) {
    const f = card.detail.failure
    const retry = () => {
      void dispatch('card.release', { key }, () => [set(['cards', key, 'state'], 'queued')])
      void dispatch('lead.tell', { project: card.project, text: `Run ${key} again with a ${f.retryHours} hour limit.` })
    }
    return (
      <div className="cards-panel" data-testid="card-panel">
        <b>{f.headline}</b> {f.text}
        <div className="cards-panel__btns">
          <Button variant="primary" onClick={retry} data-testid="card-retry">Retry with {f.retryHours} hours</Button>
          <Button onClick={() => void dispatch('lead.tell', { project: card.project, text: `Why did ${key} fail?` })} data-testid="card-ask-why">Ask the lead why</Button>
          <Button onClick={() => { close(); void dispatch('card.archive', { key }, () => [set(['cards', key, 'state'], 'archived')]) }} data-testid="card-archive">Move to archive</Button>
        </div>
      </div>
    )
  }
  if (card.state === 'done' && card.detail?.merge) {
    const m = card.detail.merge
    const label = card.mr ?? 'The change'
    return (
      <div className="cards-panel" data-testid="card-panel">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <CheckDone />
          <b>{label} merged {m.how === 'itself' ? 'itself' : `by ${m.how}`}</b>
          <span className="cards-mute">at {m.at}, {card.risk} risk</span>
          <a className="cards-panel__link" href={m.url} target="_blank" rel="noreferrer" data-testid="card-pr-link">{label} on {m.forge} ↗</a>
        </div>
        <div className="cards-mute" style={{ marginTop: 6 }}>
          {m.runs} {m.runs === 1 ? 'run' : 'runs'}, {m.minutes} minutes.{m.jiraMoved && card.jira ? ` Jira ${card.jira} moved to Done.` : ''}
        </div>
        <div className="cards-panel__btns">
          <Button onClick={() => { close(); void dispatch('card.archive', { key }, () => [set(['cards', key, 'state'], 'archived')]) }} data-testid="card-archive">Move to archive</Button>
          <Button onClick={() => void dispatch('card.release', { key }, () => [set(['cards', key, 'state'], 'queued')])} data-testid="card-reopen">Reopen</Button>
        </div>
      </div>
    )
  }
  return null
}

export function CardDrawer({ cardKey }: { cardKey: string }) {
  const card = useStore((s) => s.snap.cards[cardKey])
  const project = useStore((s) => (card ? s.snap.projects[card.project] : undefined))
  const queue = useStore((s) => (card ? s.snap.queue[card.project] : undefined))
  const lead = useStore((s) => (card ? s.snap.leads[card.project] : undefined))
  const leadState = lead?.state
  const cards = useStore((s) => s.snap.cards)
  const jiraAccount = useStore((s) => s.snap.settings.connections.jira?.account)
  const menu = useMenu('card')
  const close = () => setQuery({ o: null, menu: null })
  if (!card || !project) {
    return (
      <Drawer label={`Card ${cardKey}`} width={540} onClose={close}>
        <div className="cards-drawer__head">
          <b>{cardKey}</b>
          <div className="grow" />
          <IconButton icon="close" label="Close" size="s" onClick={close} data-testid="card-close" className="cards-close" iconSize={14} />
        </div>
        <div className="cards-body" data-testid="card-drawer"><h1 className="cards-title">Card not found</h1></div>
      </Drawer>
    )
  }
  const key = card.key
  const first = firstInLine(card, queue, cards)
  const legacy = !['queued', 'held', 'review', 'failed', 'done'].includes(card.state) || (card.state === 'review' && !card.review)
  const items = cardActions(card, close)
  const chips = [STATE_LABEL[card.state], riskLabel(card), `${project.name} lead`, card.source, card.detail?.spent ? `Spent ${card.detail.spent}` : undefined].filter((c): c is string => !!c)
  const said = card.activity.map((a, n) => ({ author: a.who === 'You' && a.say ? 'owner' : a.who.endsWith(' lead') ? 'lead' : a.who, ts: a.ts, n }))
  const tell = (text: string) =>
    void dispatch('lead.tell', { project: card.project, text: `${key}: ${text}` }, (snap) => [
      set(['cards', key, 'activity'], [...(snap.cards[key]?.activity ?? []), { ts: new Date().toISOString(), who: 'You', text: 'to the lead', say: text }]),
    ])
  return (
    <Drawer label={`Card ${key}`} width={540} onClose={close}>
      <div className="cards-menuhost" style={{ display: 'contents' }}>
        <div className="cards-drawer__head">
          <ProjectMark mark={project.mark} size={16} state="working" />
          <span>{project.name}</span>
          <span>/</span>
          <b>{key}</b>
          {card.jira && (
            <a className="cards-jira" href={jiraUrl(jiraAccount, card.jira)} target="_blank" rel="noreferrer" data-testid="card-jira-link">
              <JiraMark size={12} />
              Open in Jira ↗
            </a>
          )}
          <div style={{ flex: 1 }} />
          <span className="cards-chip" data-testid="card-badge"><span className="cards-chip__dot" />{badgeText(card, first)}</span>
          <Anchor guard={menu.guard}>
            <IconButton icon="more" label="More" size="s" iconSize={14} expanded={menu.open} onClick={menu.toggle} className="cards-more" data-testid="card-more" />
          </Anchor>
          <IconButton icon="close" label="Close" size="s" iconSize={14} onClick={close} className="cards-close" data-testid="card-close" />
        </div>
        {menu.open && <Menu items={items} onClose={menu.close} testid="card-menu" />}
        <ChatScroller
          count={card.activity.length}
          ownLast={said.at(-1)?.author === 'owner'}
          resetKey={cardKey}
          startAtTop
          scrollClassName="cards-body"
          testid="card-drawer"
          tail={
            leadState === 'stopped' || leadState === 'asleep' ? null : (
              <Answering lead={lead} messages={said} author="lead" name={`${project.name} lead`} variant="panel" />
            )
          }
        >
          <h1 className="cards-title">{card.title}</h1>
          <div className="cards-chips">
            {chips.map((c) => <span key={c} className="cards-chip">{c}</span>)}
          </div>
          {card.body && <Markdown text={card.body} className="cards-prose" />}
          {card.review && card.state === 'review' ? (
            <ReviewSections card={card} project={project} />
          ) : (
            <>
              <Panel card={card} queue={queue} cards={cards} />
              <Checks card={card} legacy={legacy} />
              <Activity card={card} project={project} legacy={legacy} />
            </>
          )}
        </ChatScroller>
        {leadState === 'stopped' && (
          <div className="cards-leadoff" data-testid="card-lead-stopped">
            <span>The {project.name} lead is stopped, so nobody will answer.</span>
            <Button size="s" onClick={() => void dispatch('lead.start', { project: project.id }, () => [set(['leads', project.id, 'state'], 'working')])} data-testid="card-lead-start">Start the lead</Button>
          </div>
        )}
        {leadState === 'asleep' && (
          <div className="cards-leadoff" data-testid="card-lead-asleep">
            <span>The {project.name} lead is asleep, it answers when it wakes.</span>
          </div>
        )}
        <Composer line placeholder={`Tell the ${project.name} lead about ${key}`} onSend={(text) => tell(text)} testid="card-composer" />
      </div>
    </Drawer>
  )
}

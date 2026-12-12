import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { IDLE_LIVE, liveSteps, toLive, type Lead, type LeadLive, type Message } from '../../shared/contract'
import { send, useStore } from '../store'
import { answeringLine, answeringView, lastOwnerLine, leftToGiveUp, type AnsweringView } from './answering'
import { Icon } from './icons'
import { Markdown } from './Markdown'
import { cx } from './util'

const SLACK_PX = 80

interface ScrollerProps {
  count: number
  ownLast: boolean
  resetKey?: string
  startAtTop?: boolean
  className?: string
  scrollClassName?: string
  contentClassName?: string
  testid?: string
  scrollRef?: RefObject<HTMLDivElement | null>
  tail?: ReactNode
  children: ReactNode
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function ChatScroller({ count, ownLast, resetKey, startAtTop, className, scrollClassName, contentClassName, testid, scrollRef, tail, children }: ScrollerProps) {
  const own = useRef<HTMLDivElement>(null)
  const scroll = scrollRef ?? own
  const content = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const sticking = useRef(false)
  const settle = useRef(0)
  const seen = useRef(count)
  const moved = useRef(!startAtTop)
  const [behind, setBehind] = useState(false)
  const [unseen, setUnseen] = useState(0)

  useEffect(() => {
    const el = scroll.current
    const tailEl = end.current
    const body = content.current
    if (!el || !tailEl || !body) return
    let touched = -1e9
    const watch = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting && pinned.current && performance.now() < settle.current && performance.now() - touched >= 800) {
          el.scrollTop = el.scrollHeight
          return
        }
        pinned.current = e.isIntersecting
        setBehind(!e.isIntersecting && moved.current)
        if (e.isIntersecting) setUnseen(0)
      },
      { root: el, rootMargin: `0px 0px ${SLACK_PX}px 0px` },
    )
    watch.observe(tailEl)
    const touch = () => {
      touched = performance.now()
    }
    const onScroll = () => {
      if (performance.now() - touched >= 800) return
      moved.current = true
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight <= SLACK_PX
      setBehind(!pinned.current)
    }
    const hands = ['wheel', 'touchmove', 'pointerdown', 'pointermove', 'keydown'] as const
    for (const h of hands) el.addEventListener(h, touch, { passive: true })
    el.addEventListener('scroll', onScroll, { passive: true })
    const grow = new ResizeObserver(() => {
      if (pinned.current || sticking.current) el.scrollTop = el.scrollHeight
    })
    grow.observe(body)
    return () => {
      for (const h of hands) el.removeEventListener(h, touch)
      el.removeEventListener('scroll', onScroll)
      watch.disconnect()
      grow.disconnect()
    }
  }, [scroll])

  useLayoutEffect(() => {
    pinned.current = !startAtTop
    moved.current = !startAtTop
    settle.current = performance.now() + 2000
    seen.current = count
    setUnseen(0)
    setBehind(false)
    const el = scroll.current
    if (el) el.scrollTop = startAtTop ? 0 : el.scrollHeight
  }, [resetKey])

  useLayoutEffect(() => {
    const before = seen.current
    seen.current = count
    if (count <= before) return
    const el = scroll.current
    if (ownLast || pinned.current) {
      pinned.current = true
      if (el) el.scrollTop = el.scrollHeight
    } else setUnseen((n) => n + count - before)
  }, [count, ownLast, scroll])

  const jump = () => {
    const el = scroll.current
    if (!el) return
    sticking.current = true
    const finish = () => {
      el.removeEventListener('scrollend', finish)
      clearTimeout(limit)
      el.scrollTop = el.scrollHeight
      sticking.current = false
    }
    const limit = setTimeout(finish, 1200)
    el.addEventListener('scrollend', finish)
    el.scrollTo({ top: el.scrollHeight, behavior: calm() ? 'auto' : 'smooth' })
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'End' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    e.preventDefault()
    jump()
  }

  return (
    <div className={cx('chat-tail', className)} onKeyDown={onKey}>
      <div ref={scroll} className={cx('chat-tail__scroll', scrollClassName)} tabIndex={-1} data-testid={testid}>
        <div ref={content} className={contentClassName}>
          {children}
          {tail}
        </div>
        <div ref={end} className="chat-tail__end" />
      </div>
      <button
        type="button"
        className={cx('ibtn', 'ibtn--ring', 'chat-tail__jump', behind && 'chat-tail__jump--on')}
        aria-label="Jump to latest"
        tabIndex={behind ? 0 : -1}
        onClick={jump}
        data-testid="jump-to-latest"
      >
        <Icon name="chevron" size={15} style={{ flex: 'none', transform: 'rotate(90deg)' }} />
        {unseen > 0 && (
          <span className="chat-tail__badge" data-testid="jump-badge">
            {unseen > 9 ? '9+' : unseen}
          </span>
        )}
      </button>
    </div>
  )
}

type Line = Pick<Message, 'author' | 'ts' | 'n'>

export function useAnswering(lead: Pick<Lead, 'state' | 'now' | 'nowAt'> | undefined, messages: readonly Line[], author: string): AnsweringView | null {
  const [, wake] = useState(0)
  const clock = Date.now()
  const view = answeringView(lead, messages, author, clock)
  const left = view?.kind === 'working' ? leftToGiveUp(messages, clock) : undefined
  const asked = lastOwnerLine(messages)?.ts
  const waiting = left !== undefined
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => wake((n) => n + 1), (left ?? 0) + 20)
    return () => clearTimeout(timer)
  }, [waiting, asked])
  return view
}

interface RowProps {
  view: AnsweringView
  name: string
  avatar?: ReactNode
  variant?: 'chat' | 'group' | 'panel'
  style?: CSSProperties
}

function LiveTodos({ todos }: { todos: NonNullable<LeadLive['todos']> }) {
  return (
    <ul className="answer__todos" data-testid="answering-todos">
      {todos.map((t) => (
        <li key={t.id} className={cx('answer__todo', `answer__todo--${t.status}`)} data-testid="answering-todo" data-status={t.status}>
          <span className="answer__tick" aria-hidden>{t.status === 'completed' && <Icon name="check" size={10} />}</span>
          <span>{t.text}</span>
        </li>
      ))}
    </ul>
  )
}

export function AnsweringRow({ view, name, avatar, variant = 'chat', style, live = IDLE_LIVE, onStop }: RowProps & { live?: LeadLive; onStop?: () => void }) {
  const line = answeringLine(view, name)
  const todos = live.todos?.filter((t) => t.text) ?? []
  const showLive = !line && (view.kind === 'working' || !!live.stream) && !live.done && (live.steps.length > 0 || !!live.text || todos.length > 0)
  return (
    <div className={cx('answer', `answer--${variant}`)} role="status" style={style} data-testid="answering-row" data-kind={view.kind}>
      {variant !== 'panel' && <span className="answer__mark">{avatar}</span>}
      <div className="answer__body">
        {line ? (
          <div className="answer__head">
            <span className="answer__muted" data-testid="answering-line">{line}</span>
          </div>
        ) : (
          <div className="answer__head">
            <b>{name}</b>
            {view.kind === 'working' ? (
              <>
                <span className="answer__dots" role="img" aria-label="Answering" data-testid="answering-dots">
                  <i />
                  <i />
                  <i />
                </span>
                {live.stream && !live.done && onStop && (
                  <button type="button" className="answer__stop" onClick={onStop} aria-label="Stop" title="Stop" data-testid="answering-stop">
                    <Icon name="stop" size={12} />
                  </button>
                )}
              </>
            ) : (
              <span className="answer__muted" data-testid="answering-line">No answer yet</span>
            )}
          </div>
        )}
        {showLive ? (
          <div className="answer__live" data-testid="answering-live">
            {liveSteps(live.steps).map((st, i) => (
              <div key={`${st.ts}-${i}`} className="answer__step" data-testid="answering-step">{st.text}</div>
            ))}
            {todos.length > 0 && <LiveTodos todos={todos} />}
            {live.text && <div className="answer__now answer__text" data-testid="answering-text"><Markdown text={live.text} rich /></div>}
          </div>
        ) : (
          !line && view.kind === 'working' && view.now && <div className="answer__now" data-testid="answering-now">{view.now}</div>
        )}
      </div>
    </div>
  )
}

interface AnsweringProps {
  project?: string
  lead: Pick<Lead, 'state' | 'now' | 'nowAt'> | undefined
  messages: readonly Line[]
  author: string
  name: string
  avatar?: ReactNode
  variant?: RowProps['variant']
  style?: CSSProperties
}

export function useLeadLive(project: string | undefined, on: boolean): LeadLive {
  const pushed = useStore((s) => (project ? s.snap.live?.[project] : undefined))
  const [live, setLive] = useState<LeadLive>(IDLE_LIVE)
  useEffect(() => {
    if (!project || !on || pushed) {
      setLive(IDLE_LIVE)
      return
    }
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      const r = await send({ name: 'lead.live', args: { project } })
      if (stop) return
      setLive(r.ok ? toLive(r.data) : IDLE_LIVE)
      timer = setTimeout(tick, 1500)
    }
    void tick()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [project, on, !!pushed])
  return pushed ? toLive(pushed) : live
}

export function Answering({ project, lead, messages, author, name, avatar, variant, style }: AnsweringProps) {
  const view = useAnswering(lead, messages, author)
  const live = useLeadLive(project, view?.kind === 'working')
  const onStop = project ? () => void send({ name: 'lead.interrupt', args: { project } }) : undefined
  return view ? <AnsweringRow view={view} name={name} avatar={avatar} variant={variant} style={style} live={live} onStop={onStop} /> : null
}

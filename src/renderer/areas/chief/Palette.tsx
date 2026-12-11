import { useEffect, useMemo, useRef, useState } from 'react'
import { setQuery, useRoute } from '../../router'
import { useStore } from '../../store'
import { ChiefMark, Markdown } from '../../ui'
import { ActionRows, NextBar, Spinner, Steps } from './parts'
import { sendToChief, sortedMessages } from './send'

export function Palette() {
  const route = useRoute()
  const convId = route.query.c
  const conv = useStore((s) => (convId ? s.snap.chief[convId] : undefined))
  const messages = useMemo(() => sortedMessages(conv?.messages), [conv])
  const asked = [...messages].reverse().find((m) => m.author === 'owner')?.text ?? ''
  const reply = [...messages].reverse().find((m) => m.author === 'chief')
  const thinking = messages.length > 0 && messages[messages.length - 1].author === 'owner'
  const [text, setText] = useState(asked)
  const input = useRef<HTMLInputElement>(null)
  const close = () => setQuery({ o: null, c: null })

  useEffect(() => input.current?.focus(), [])
  useEffect(() => {
    if (convId && (reply?.draft || reply?.pending)) setQuery({ o: 'chief-chat', c: convId }, true)
  }, [convId, reply?.draft, reply?.pending])

  const ask = (q: string) => {
    const t = q.trim()
    if (!t) return
    const id = sendToChief(convId, t)
    setQuery({ c: id }, true)
  }

  return (
    <div className="chief__scrim" onClick={close} data-testid="scrim">
      <section className="chief__palette" aria-label="Chief" onClick={(e) => e.stopPropagation()} data-testid="chief-palette">
        <label className="chief__ask">
          <ChiefMark size={24} />
          <input
            ref={input}
            type="text"
            aria-label="Chief"
            placeholder="Ask the chief, or tell a lead"
            value={text}
            data-testid="chief-input"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                ask(text)
              }
            }}
          />
          <span className="chief__kbd">⌘K</span>
        </label>
        {thinking && (
          <div className="chief__answer" data-testid="chief-thinking">
            <span className="chief__pending"><Spinner />Thinking</span>
          </div>
        )}
        {!thinking && reply && !reply.pending && (
          <>
            <div className="chief__answer" data-testid="chief-answer">
              <Steps steps={reply.steps} />
              <Markdown text={reply.text} />
              <ActionRows actions={reply.actions.filter((a) => a.text)} numbered />
            </div>
            {reply.next && reply.next.length > 0 && <NextBar next={reply.next} onPick={(n) => ask(n.text)} />}
          </>
        )}
      </section>
    </div>
  )
}

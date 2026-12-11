import { useEffect, useRef } from 'react'
import { Icon } from './icons'
import { cx } from './util'
import type { Voice } from './voice'
import { barScale, BAR_COUNT } from './voice-state'

const FIELD = '.composer, .ic-composer, .ic-gcomposer'

export function VoiceMic({ voice, testid, className }: { voice: Voice; testid: string; className?: string }) {
  const button = useRef<HTMLButtonElement>(null)
  const bars = useRef<HTMLSpanElement>(null)
  const { phase, meter } = voice
  const before = useRef(phase)

  useEffect(() => {
    if (phase !== 'listening') return
    let stamp = 0
    return meter.subscribe((level, values) => {
      const el = bars.current
      if (!el) return
      for (let i = 0; i < BAR_COUNT; i++) (el.children[i] as HTMLElement).style.transform = `scaleY(${barScale(values[i])})`
      const now = performance.now()
      if (now - stamp > 100) {
        stamp = now
        button.current?.setAttribute('data-voice-level', level.toFixed(2))
      }
    })
  }, [phase, meter])

  useEffect(() => {
    const was = before.current
    before.current = phase
    if (phase === 'idle' && was !== 'idle') {
      const field = button.current?.closest(FIELD)?.querySelector('textarea')
      if (field && (document.activeElement === document.body || document.activeElement === button.current)) field.focus({ preventScroll: true })
    }
  }, [phase])

  const busy = phase === 'starting' || phase === 'recognising'
  const listening = phase === 'listening'
  return (
    <button
      ref={button}
      type="button"
      className={cx('ibtn', className, phase !== 'idle' && 'voice-mic')}
      aria-label={phase === 'idle' ? 'Speak' : listening ? 'Stop dictation' : 'Dictation in progress'}
      aria-pressed={phase === 'starting' || listening}
      aria-busy={busy || undefined}
      data-voice={voice.state}
      data-voice-state={phase}
      data-voice-level={listening ? '0.00' : undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={voice.toggle}
      data-testid={testid}
    >
      {phase === 'idle' && <Icon name="mic" size={15} />}
      {busy && <span className="voice-spin" aria-hidden="true" />}
      {listening && (
        <span className="voice-bars" ref={bars} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
    </button>
  )
}

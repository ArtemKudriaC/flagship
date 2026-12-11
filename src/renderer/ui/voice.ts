import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { errorText, send, toast } from '../store'
import {
  BAR_COUNT,
  HEARD_LEVEL,
  legacyState,
  levelFromSamples,
  MAX_LISTEN_MS,
  placeholderFor,
  pushBar,
  reduceVoice,
  smoothLevel,
  VOICE_IDLE,
  type VoiceEvent,
  type VoiceFailure,
  type VoicePhase,
} from './voice-state'

export type VoiceState = 'idle' | 'recording' | 'transcribing'

export interface VoiceMeter {
  subscribe: (fn: (level: number, bars: number[]) => void) => () => void
}

export interface Voice {
  state: VoiceState
  phase: VoicePhase
  seconds: number
  meter: VoiceMeter
  toggle: () => void
  cancel: () => void
  hint: (placeholder: string) => string
}

interface Session {
  stream?: MediaStream
  rec?: MediaRecorder
  ctx?: AudioContext
  frame?: number
  limit?: number
  heard: boolean
  discard: boolean
}

function micFailure(e: unknown): VoiceFailure {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return { kind: 'denied', text: 'Allow the microphone in System Settings' }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { kind: 'no-mic', text: 'No microphone found' }
  return { kind: 'unavailable', text: 'The microphone is not available' }
}

const RATE = 16000

async function toPcm(blob: Blob): Promise<Int16Array> {
  const ctx = new AudioContext({ sampleRate: RATE })
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const out = new Int16Array(audio.length)
    const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c))
    for (let i = 0; i < out.length; i++) {
      let v = 0
      for (const ch of channels) v += ch[i]
      out[i] = Math.max(-1, Math.min(1, v / channels.length)) * 0x7fff
    }
    return out
  } finally {
    void ctx.close()
  }
}

export function useVoice(onText: (text: string) => void): Voice {
  const [model, dispatch] = useReducer(reduceVoice, VOICE_IDLE)
  const [seconds, setSeconds] = useState(0)
  const modelRef = useRef(model)
  modelRef.current = model
  const session = useRef<Session | null>(null)
  const listeners = useRef(new Set<(level: number, bars: number[]) => void>())
  const cb = useRef(onText)
  cb.current = onText
  const meter = useMemo<VoiceMeter>(
    () => ({
      subscribe: (fn) => {
        listeners.current.add(fn)
        return () => void listeners.current.delete(fn)
      },
    }),
    [],
  )

  const release = useCallback((s: Session) => {
    if (s.frame !== undefined) cancelAnimationFrame(s.frame)
    if (s.limit !== undefined) clearTimeout(s.limit)
    s.frame = s.limit = undefined
    s.stream?.getTracks().forEach((t) => t.stop())
    if (s.ctx) void s.ctx.close().catch(() => undefined)
    s.ctx = undefined
    listeners.current.forEach((fn) => fn(0, new Array<number>(BAR_COUNT).fill(0)))
  }, [])

  const fail = useCallback((s: Session, failure: VoiceFailure) => {
    if (session.current !== s) return
    session.current = null
    dispatch({ type: 'fail', failure })
  }, [])

  const recognise = useCallback(
    async (s: Session, chunks: Blob[], type: string) => {
      try {
        const pcm = await toPcm(new Blob(chunks, { type }))
        const r = await send({ name: 'voice.transcribe', args: { pcm, rate: RATE } })
        if (session.current !== s) return
        if (!r.ok) {
          const missing = r.error.code === 'voice-model-missing'
          fail(s, missing ? { kind: 'model-missing', text: errorText(r.error) } : { kind: 'failed', text: 'Voice input failed' })
          return
        }
        const text = (r.data as { text?: string } | undefined)?.text?.trim()
        if (!text) {
          fail(s, { kind: 'empty', text: 'Nothing heard' })
          return
        }
        session.current = null
        cb.current(text)
        dispatch({ type: 'done' })
      } catch {
        fail(s, { kind: 'unreadable', text: 'The recording could not be read' })
      }
    },
    [fail],
  )

  const apply = useCallback(
    (e: VoiceEvent) => {
      const prev = modelRef.current
      const next = reduceVoice(prev, e)
      if (next === prev) return
      modelRef.current = next
      dispatch(e)
      const s = session.current
      if (!s) return
      if (next.phase === 'idle') {
        session.current = null
        s.discard = true
        if (s.rec && s.rec.state !== 'inactive') s.rec.stop()
        else release(s)
      } else if (prev.phase === 'listening' && next.phase === 'recognising' && s.rec && s.rec.state !== 'inactive') {
        s.rec.stop()
      }
    },
    [release],
  )

  const begin = useCallback(() => {
    const s: Session = { heard: false, discard: false }
    session.current = s
    apply({ type: 'press' })
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        s.stream = stream
        if (session.current !== s) {
          release(s)
          return
        }
        const rec = new MediaRecorder(stream)
        const chunks: Blob[] = []
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
        rec.onerror = () => {
          release(s)
          fail(s, { kind: 'unavailable', text: 'The microphone is not available' })
        }
        rec.onstop = () => {
          release(s)
          if (!s.discard && session.current === s) void recognise(s, chunks, rec.mimeType)
        }
        s.rec = rec
        const ctx = new AudioContext()
        s.ctx = ctx
        void ctx.resume()
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        ctx.createMediaStreamSource(stream).connect(analyser)
        const samples = new Uint8Array(analyser.fftSize)
        let level = 0
        let bars = new Array<number>(BAR_COUNT).fill(0)
        let last = 0
        const tick = (now: number) => {
          analyser.getByteTimeDomainData(samples)
          level = smoothLevel(level, levelFromSamples(samples))
          if (level > HEARD_LEVEL) s.heard = true
          if (now - last > 70) {
            last = now
            bars = pushBar(bars, level)
          }
          listeners.current.forEach((fn) => fn(level, bars))
          s.frame = requestAnimationFrame(tick)
        }
        s.frame = requestAnimationFrame(tick)
        rec.start()
        s.limit = window.setTimeout(() => apply({ type: 'timeout' }), MAX_LISTEN_MS)
        apply({ type: 'ready' })
      })
      .catch((e: unknown) => {
        release(s)
        fail(s, micFailure(e))
      })
  }, [apply, fail, recognise, release])

  const toggle = useCallback(() => {
    if (modelRef.current.phase === 'idle') begin()
    else apply({ type: 'press' })
  }, [apply, begin])

  const cancel = useCallback(() => apply({ type: 'abort' }), [apply])

  useEffect(() => {
    if (model.failure) toast(model.failure.text)
  }, [model.failure])

  useEffect(() => {
    setSeconds(0)
    if (model.phase !== 'listening' && model.phase !== 'recognising') return
    const t0 = performance.now()
    const id = window.setInterval(() => setSeconds(Math.floor((performance.now() - t0) / 1000)), 250)
    return () => clearInterval(id)
  }, [model.phase])

  const active = model.phase === 'starting' || model.phase === 'listening'
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      apply({ type: 'escape', heard: session.current?.heard ?? false })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, apply])

  useEffect(
    () => () => {
      const s = session.current
      session.current = null
      if (!s) return
      s.discard = true
      if (s.rec && s.rec.state !== 'inactive') s.rec.stop()
      else release(s)
    },
    [release],
  )

  const hint = useCallback((rest: string) => placeholderFor(model.phase, seconds * 1000, rest), [model.phase, seconds])

  return { state: legacyState(model.phase), phase: model.phase, seconds, meter, toggle, cancel, hint }
}

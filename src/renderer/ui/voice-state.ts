export type VoicePhase = 'idle' | 'starting' | 'listening' | 'recognising'

export type VoiceFailureKind = 'denied' | 'no-mic' | 'unavailable' | 'empty' | 'unreadable' | 'model-missing' | 'failed'

export interface VoiceFailure {
  kind: VoiceFailureKind
  text: string
}

export interface VoiceModel {
  phase: VoicePhase
  failure: VoiceFailure | null
}

export type VoiceEvent =
  | { type: 'press' }
  | { type: 'ready' }
  | { type: 'escape'; heard: boolean }
  | { type: 'timeout' }
  | { type: 'done' }
  | { type: 'fail'; failure: VoiceFailure }
  | { type: 'abort' }

export const VOICE_IDLE: VoiceModel = { phase: 'idle', failure: null }
export const MAX_LISTEN_MS = 120000
export const HEARD_LEVEL = 0.12
export const BAR_COUNT = 4

export function reduceVoice(m: VoiceModel, e: VoiceEvent): VoiceModel {
  switch (e.type) {
    case 'press':
      if (m.phase === 'idle') return { phase: 'starting', failure: null }
      if (m.phase === 'starting') return VOICE_IDLE
      if (m.phase === 'listening') return { phase: 'recognising', failure: null }
      return m
    case 'ready':
      return m.phase === 'starting' ? { phase: 'listening', failure: null } : m
    case 'escape':
      if (m.phase === 'starting') return VOICE_IDLE
      if (m.phase === 'listening') return e.heard ? { phase: 'recognising', failure: null } : VOICE_IDLE
      return m
    case 'timeout':
      return m.phase === 'listening' ? { phase: 'recognising', failure: null } : m
    case 'done':
      return m.phase === 'recognising' ? VOICE_IDLE : m
    case 'fail':
      return m.phase === 'idle' ? m : { phase: 'idle', failure: e.failure }
    case 'abort':
      return VOICE_IDLE
  }
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const s = total % 60
  return `${Math.floor(total / 60)}:${s < 10 ? '0' : ''}${s}`
}

export function levelFromSamples(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    const v = (samples[i] - 128) / 128
    sum += v * v
  }
  const rms = Math.sqrt(sum / samples.length)
  return rms < 0.012 ? 0 : Math.min(1, rms * 5)
}

export function smoothLevel(prev: number, raw: number): number {
  const k = raw > prev ? 0.6 : 0.12
  const next = prev + (raw - prev) * k
  return next < 0.005 ? 0 : next
}

export function pushBar(bars: number[], level: number): number[] {
  return [...bars.slice(1), level]
}

export function barScale(level: number): number {
  return 0.22 + 0.78 * Math.max(0, Math.min(1, level))
}

export function placeholderFor(phase: VoicePhase, ms: number, rest: string): string {
  if (phase === 'starting') return 'Starting the microphone'
  if (phase === 'listening') return `Listening ${formatElapsed(ms)}`
  if (phase === 'recognising') return ms > 5000 ? 'Still recognising' : 'Recognising'
  return rest
}

export function legacyState(phase: VoicePhase): 'idle' | 'recording' | 'transcribing' {
  if (phase === 'starting' || phase === 'listening') return 'recording'
  return phase === 'recognising' ? 'transcribing' : 'idle'
}

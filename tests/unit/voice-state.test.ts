import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  barScale,
  formatElapsed,
  legacyState,
  levelFromSamples,
  placeholderFor,
  pushBar,
  reduceVoice,
  smoothLevel,
  VOICE_IDLE,
  type VoiceEvent,
  type VoiceModel,
} from '../../src/renderer/ui/voice-state'

const run = (events: VoiceEvent[], from: VoiceModel = VOICE_IDLE) => events.reduce(reduceVoice, from)
const failure = { kind: 'empty', text: 'Nothing heard' } as const

test('a press walks idle, starting, listening, recognising, idle', () => {
  assert.equal(run([{ type: 'press' }]).phase, 'starting')
  assert.equal(run([{ type: 'press' }, { type: 'ready' }]).phase, 'listening')
  assert.equal(run([{ type: 'press' }, { type: 'ready' }, { type: 'press' }]).phase, 'recognising')
  assert.deepEqual(run([{ type: 'press' }, { type: 'ready' }, { type: 'press' }, { type: 'done' }]), VOICE_IDLE)
})

test('a press while starting cancels, a press while recognising is ignored', () => {
  assert.deepEqual(run([{ type: 'press' }, { type: 'press' }]), VOICE_IDLE)
  const rec = run([{ type: 'press' }, { type: 'ready' }, { type: 'press' }])
  assert.equal(reduceVoice(rec, { type: 'press' }), rec)
})

test('escape cancels when nothing was heard and stops when speech was heard', () => {
  assert.deepEqual(run([{ type: 'press' }, { type: 'escape', heard: true }]), VOICE_IDLE)
  assert.deepEqual(run([{ type: 'press' }, { type: 'ready' }, { type: 'escape', heard: false }]), VOICE_IDLE)
  assert.equal(run([{ type: 'press' }, { type: 'ready' }, { type: 'escape', heard: true }]).phase, 'recognising')
})

test('the two minute limit moves listening to recognising and nothing else', () => {
  assert.equal(run([{ type: 'press' }, { type: 'ready' }, { type: 'timeout' }]).phase, 'recognising')
  assert.equal(run([{ type: 'press' }, { type: 'timeout' }]).phase, 'starting')
  assert.deepEqual(run([{ type: 'timeout' }]), VOICE_IDLE)
})

test('an error returns to idle and carries the failure until the next press', () => {
  const failed = run([{ type: 'press' }, { type: 'fail', failure }])
  assert.deepEqual(failed, { phase: 'idle', failure })
  assert.equal(run([{ type: 'press' }], failed).failure, null)
  assert.deepEqual(run([{ type: 'fail', failure }]), VOICE_IDLE)
  const late = run([{ type: 'press' }, { type: 'ready' }, { type: 'press' }, { type: 'fail', failure }])
  assert.equal(late.failure, failure)
})

test('an abort always lands on idle', () => {
  for (const events of [[], [{ type: 'press' }], [{ type: 'press' }, { type: 'ready' }]] as VoiceEvent[][]) {
    assert.deepEqual(run([...events, { type: 'abort' }]), VOICE_IDLE)
  }
})

test('elapsed time reads as minutes and seconds', () => {
  assert.equal(formatElapsed(0), '0:00')
  assert.equal(formatElapsed(7400), '0:07')
  assert.equal(formatElapsed(59999), '0:59')
  assert.equal(formatElapsed(65000), '1:05')
  assert.equal(formatElapsed(120000), '2:00')
  assert.equal(formatElapsed(-5), '0:00')
})

test('level is flat for silence and rises with loudness', () => {
  const silence = new Uint8Array(512).fill(128)
  const loud = Uint8Array.from({ length: 512 }, (_, i) => 128 + (i % 2 ? 60 : -60))
  const quiet = Uint8Array.from({ length: 512 }, (_, i) => 128 + (i % 2 ? 6 : -6))
  assert.equal(levelFromSamples(silence), 0)
  assert.ok(levelFromSamples(loud) > levelFromSamples(quiet))
  assert.ok(levelFromSamples(loud) <= 1)
  assert.equal(levelFromSamples([]), 0)
})

test('smoothing rises fast, falls slowly and settles to zero', () => {
  assert.ok(smoothLevel(0, 1) > 0.5)
  assert.ok(smoothLevel(1, 0) > 0.8)
  let v = 1
  for (let i = 0; i < 80; i++) v = smoothLevel(v, 0)
  assert.equal(v, 0)
})

test('bars scroll and silence is flat but never invisible', () => {
  assert.deepEqual(pushBar([1, 2, 3, 4], 5), [2, 3, 4, 5])
  assert.equal(barScale(0), 0.22)
  assert.equal(barScale(1), 1)
  assert.equal(barScale(9), 1)
  assert.equal(barScale(-1), 0.22)
})

test('the placeholder says what is happening and keeps its own text at rest', () => {
  assert.equal(placeholderFor('idle', 0, 'Message the group'), 'Message the group')
  assert.equal(placeholderFor('starting', 0, 'x'), 'Starting the microphone')
  assert.equal(placeholderFor('listening', 7000, 'x'), 'Listening 0:07')
  assert.equal(placeholderFor('recognising', 1000, 'x'), 'Recognising')
  assert.equal(placeholderFor('recognising', 6000, 'x'), 'Still recognising')
})

test('the old three-value state still maps from the phase', () => {
  assert.deepEqual(['idle', 'starting', 'listening', 'recognising'].map((p) => legacyState(p as never)), ['idle', 'recording', 'recording', 'transcribing'])
})

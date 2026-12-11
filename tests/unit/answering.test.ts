import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answeringLine, answeringView, GIVE_UP_MS, leftToGiveUp } from '../../src/renderer/ui/answering'

const LEAD = 'lead:zami'
const T0 = Date.parse('2026-12-11T12:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const ask = { author: 'owner', n: 4, ts: iso(T0) }
const reply = { author: LEAD, n: 5, ts: iso(T0 + 60000) }
const alive = { state: 'idle' as const, now: '', nowAt: undefined }

test('an alive lead after the owner message is answering', () => {
  assert.deepEqual(answeringView(alive, [ask], LEAD, T0 + 1000), { kind: 'working', now: '' })
  for (const state of ['working', 'waiting', 'blocked'] as const) {
    assert.equal(answeringView({ ...alive, state }, [ask], LEAD, T0 + 1000)?.kind, 'working')
  }
})

test('an answer after the question ends it', () => {
  assert.equal(answeringView(alive, [ask, reply], LEAD, T0 + 2000), null)
  assert.equal(answeringView({ ...alive, state: 'asleep' }, [ask, reply], LEAD, T0 + 2000), null)
})

test('an answer from another lead does not end it', () => {
  assert.equal(answeringView(alive, [ask, { ...reply, author: 'lead:other' }], LEAD, T0 + 1000)?.kind, 'working')
})

test('a new question after an answer starts it again', () => {
  const again = { author: 'owner', n: 6, ts: iso(T0 + 120000) }
  assert.equal(answeringView(alive, [ask, reply, again], LEAD, T0 + 130000)?.kind, 'working')
})

test('asleep and stopped leads get their own line, never dots', () => {
  assert.deepEqual(answeringView({ ...alive, state: 'asleep' }, [ask], LEAD, T0 + 1000), { kind: 'asleep' })
  assert.deepEqual(answeringView({ ...alive, state: 'stopped' }, [ask], LEAD, T0 + 1000), { kind: 'stopped' })
  assert.equal(answeringLine({ kind: 'asleep' }, 'zami lead'), 'zami lead is asleep, it answers when it wakes')
  assert.equal(answeringLine({ kind: 'stopped' }, 'zami lead'), 'zami lead is stopped')
  assert.equal(answeringLine({ kind: 'working', now: '' }, 'zami lead'), undefined)
})

test('after 10 minutes without an answer the dots give way to no answer yet', () => {
  assert.equal(answeringView(alive, [ask], LEAD, T0 + GIVE_UP_MS - 1)?.kind, 'working')
  assert.deepEqual(answeringView(alive, [ask], LEAD, T0 + GIVE_UP_MS), { kind: 'no-answer' })
  assert.equal(leftToGiveUp([ask], T0 + 1000), GIVE_UP_MS - 1000)
  assert.equal(leftToGiveUp([ask], T0 + GIVE_UP_MS * 2), 0)
})

test('the now line shows only when it is newer than the question', () => {
  const working = { state: 'working' as const, now: 'reading the queue' }
  assert.deepEqual(answeringView({ ...working, nowAt: iso(T0 + 5000) }, [ask], LEAD, T0 + 6000), { kind: 'working', now: 'reading the queue' })
  assert.deepEqual(answeringView({ ...working, nowAt: iso(T0 - 5000) }, [ask], LEAD, T0 + 6000), { kind: 'working', now: '' })
  assert.deepEqual(answeringView({ ...working, nowAt: undefined }, [ask], LEAD, T0 + 6000), { kind: 'working', now: '' })
})

test('nothing shows without a lead, without a question, or for an unreadable time', () => {
  assert.equal(answeringView(undefined, [ask], LEAD, T0), null)
  assert.equal(answeringView(alive, [reply], LEAD, T0), null)
  assert.equal(answeringView(alive, [], LEAD, T0), null)
  assert.equal(answeringView(alive, [{ ...ask, ts: 'soon' }], LEAD, T0)?.kind, 'working')
})

test('an old thread that ends on the owner shows nothing an hour later', () => {
  const asked = Date.parse('2026-12-11T10:00:00Z')
  const lines = [{ author: 'owner', ts: '2026-12-11T10:00:00Z', n: 1 }]
  for (const state of ['working', 'asleep', 'stopped'] as const) {
    assert.equal(answeringView({ state, now: '', nowAt: undefined } as never, lines, 'app', asked + 61 * 60 * 1000), null)
  }
  assert.deepEqual(answeringView({ state: 'idle', now: '' } as never, lines, 'app', asked + 20 * 60 * 1000), { kind: 'no-answer' })
})

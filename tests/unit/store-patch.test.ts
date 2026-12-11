import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptySnapshot } from '../../src/shared/contract'
import { applyOps } from '../../src/renderer/store'

test('a null where a map entry was is a deletion, not an entry', () => {
  const snap = { ...emptySnapshot(), cards: { a: { key: 'a' }, b: { key: 'b' } } } as never
  const next = applyOps(snap, [{ p: ['cards', 'a'], v: null }, { p: ['cards', 'b'] }])
  assert.deepEqual(Object.keys(next.cards), [])
})

test('a null inside a field is kept', () => {
  const snap = { ...emptySnapshot(), cards: { a: { key: 'a', note: 'x' } } } as never
  const next = applyOps(snap, [{ p: ['cards', 'a', 'note'], v: null }])
  assert.equal((next.cards.a as unknown as { note: unknown }).note, null)
})

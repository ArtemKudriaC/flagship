import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptySnapshot, removal, type Op } from '../../src/shared/contract'
import { diff, writeOps } from '../../src/data/snapshot'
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

const wire: [string, (x: unknown) => unknown][] = [
  ['structuredClone', (x) => structuredClone(x)],
  ['JSON', (x) => JSON.parse(JSON.stringify(x))],
]

const nested = () =>
  ({
    ...emptySnapshot(),
    cards: { a: { key: 'a' }, b: { key: 'b' } },
    messages: { t1: { m1: { id: 'm1' }, m2: { id: 'm2' } } },
    chief: { c1: { id: 'c1', messages: { x: { id: 'x' }, y: { id: 'y' } } } },
  }) as never

for (const [how, send] of wire) {
  test(`a delete survives ${how} at depth 2, 3 and 4`, () => {
    const before = nested()
    const after = nested()
    delete (after as { cards: Record<string, unknown> }).cards.a
    delete (after as { messages: Record<string, Record<string, unknown>> }).messages.t1.m1
    delete (after as { chief: Record<string, { messages: Record<string, unknown> }> }).chief.c1.messages.x
    const ops = send(diff(before, after)) as Op[]
    assert.deepEqual(ops.map((o) => o.p.length).sort(), [2, 3, 4])
    for (const o of ops) assert.deepEqual(o, { p: o.p, d: 1 })
    const next = applyOps(nested(), ops)
    assert.deepEqual(Object.keys(next.cards), ['b'])
    assert.deepEqual(Object.keys(next.messages.t1), ['m2'])
    assert.deepEqual(Object.keys(next.chief.c1.messages), ['y'])
  })

  test(`writeOps emits an explicit delete that survives ${how}`, () => {
    const root = { jira: { K: { key: 'K' } }, mrs: { 1: { id: '1' } } }
    const ops: Op[] = []
    writeOps(root, ['jira', 'K'], undefined, ops)
    writeOps(root, ['mrs', '1', 'id'], undefined, ops)
    const wired = send(ops) as Op[]
    const next = applyOps({ ...emptySnapshot(), jira: { K: { key: 'K' } }, mrs: { 1: { id: '1' } } } as never, wired)
    assert.deepEqual(next.jira, {})
    assert.deepEqual(next.mrs, { 1: {} })
  })
}

test('an optimistic change on a missing path rolls back by deleting it', () => {
  const snap = { ...emptySnapshot(), cards: {} } as never
  const added = applyOps(snap, [{ p: ['cards', 'n'], v: { key: 'n' } }])
  assert.deepEqual(Object.keys(added.cards), ['n'])
  assert.deepEqual(Object.keys(applyOps(added, [removal(['cards', 'n'])]).cards), [])
})

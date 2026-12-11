import assert from 'node:assert/strict'
import { test } from 'node:test'
import { restartDelay, RESTART_LIMIT, RESTART_WINDOW_MS } from '../../src/main/restart'
import { emptySnapshot, type ToRenderer } from '../../src/shared/contract'
import { attachPort, dataDown, dispatch, DOWN_TEXT, set, useStore } from '../../src/renderer/store'

test('restart: backoff grows, at most 3 restarts a minute, the window slides', () => {
  const history: number[] = []
  assert.equal(restartDelay(history, 1000), 300)
  assert.equal(restartDelay(history, 2000), 600)
  assert.equal(restartDelay(history, 3000), 1200)
  assert.equal(RESTART_LIMIT, 3)
  assert.equal(restartDelay(history, 4000), null)
  assert.equal(restartDelay(history, 1000 + RESTART_WINDOW_MS), 1200)
})

function fakePort() {
  const sent: unknown[] = []
  let closeCb: (() => void) | null = null
  const port = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (m: unknown) => void sent.push(m),
    close: () => {},
    addEventListener: (_ev: 'close', cb: () => void) => void (closeCb = cb),
  }
  return { port, sent, emit: (m: ToRenderer) => port.onmessage?.({ data: m }), close: () => closeCb?.() }
}

const cardsOf = () => Object.keys(useStore.getState().snap.cards)

test('data process dying rejects pending commands, rolls back, and a fresh snapshot is accepted', async () => {
  const first = fakePort()
  attachPort(first.port as unknown as MessagePort)
  const snap = { ...emptySnapshot(), cards: { a: { key: 'a' } } } as never
  first.emit({ t: 'snapshot', snap, cached: false })
  assert.deepEqual(cardsOf(), ['a'])
  const pending = dispatch('card.delete', { key: 'a' }, () => [{ p: ['cards', 'a'] }])
  assert.deepEqual(cardsOf(), [])
  first.close()
  assert.equal(await pending, false)
  assert.deepEqual(cardsOf(), ['a'])
  assert.deepEqual(useStore.getState().toasts.filter((t) => t.text === DOWN_TEXT).length, 1)

  const second = fakePort()
  attachPort(second.port as unknown as MessagePort)
  assert.deepEqual(second.sent, [{ t: 'hello' }])
  second.emit({ t: 'snapshot', snap: { ...emptySnapshot(), cards: { b: { key: 'b' } } } as never, cached: false })
  assert.deepEqual(cardsOf(), ['b'])
})

test('a command sent while the data process is down fails at once', async () => {
  attachPort(fakePort().port as unknown as MessagePort)
  dataDown()
  assert.equal(await dispatch('lead.stop', { project: 'app' }, () => [set(['leads'], {})]), false)
})

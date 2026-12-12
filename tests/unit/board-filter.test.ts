import assert from 'node:assert/strict'
import { settingKeyProblem } from '../../src/shared/contract'
import { test } from 'node:test'
import type { Card } from '../../src/shared/contract'
import { buildBoard } from '../../src/renderer/areas/cards/model'

const card = (key: string, patch: Partial<Card>): Card => ({ key, project: 'app', title: key, state: 'queued', blocker: 'ready', risk: 'low', effort: 'medium', deps: [], sharedFiles: [], body: '', checks: [], activity: [], ...patch }) as Card

test('the date filter hides old held cards, but never a failed one or one the owner is needed on: the counts include them', () => {
  const cards = {
    fresh: card('fresh', { state: 'done', doneAt: '2026-12-11T10:00:00Z' }),
    oldFail: card('oldFail', { state: 'failed', doneAt: '2026-11-20T10:00:00Z' }),
    newFail: card('newFail', { state: 'failed', doneAt: '2026-12-10T10:00:00Z' }),
    oldHeld: card('oldHeld', { state: 'held', doneAt: '2026-11-20T10:00:00Z' }),
    oldFailMr: card('oldFailMr', { state: 'failed', doneAt: '2026-11-20T10:00:00Z', mr: 'https://example.com/mr/2' }),
    oldFailAsk: card('oldFailAsk', { state: 'failed', doneAt: '2026-11-20T10:00:00Z', detail: { needsYou: true } }),
    queued: card('queued', {}),
  }
  const shown = buildBoard(cards, {}, { project: '', date: '7d', q: '', show: '', done: false } as never).flatMap((c) => c.cards.map((x) => x.key)).sort()
  assert.deepEqual(shown, ['newFail', 'oldFail', 'oldFailAsk', 'oldFailMr', 'queued'])
})

test('settings.set accepts the remembered Jira filter', () => {
  assert.equal(settingKeyProblem('jira'), null)
  assert.notEqual(settingKeyProblem('jiraToken'), null)
})

test('markdown: bare and named web links become links, other schemes stay text', async () => {
  const { parseInline, isMarkdown } = await import('../../src/renderer/ui/mdparse')
  assert.deepEqual(parseInline('see https://example.com/browse/A-1. next'), [{ kind: 'text', text: 'see ' }, { kind: 'link', text: 'https://example.com/browse/A-1', url: 'https://example.com/browse/A-1' }, { kind: 'text', text: '. next' }])
  assert.deepEqual(parseInline('[site](https://example.com)'), [{ kind: 'link', text: 'site', url: 'https://example.com' }])
  assert.deepEqual(parseInline('[x](javascript:alert(1))').some((p) => p.kind === 'link'), false)
  assert.equal(isMarkdown('plain words only'), false)
  assert.equal(isMarkdown('go to https://example.com'), true)
})

test('Waiting on me shows what Overview counts: waiting and failed cards, however old', async () => {
  const { countCards } = await import('../../src/renderer/areas/cards/model')
  const mk = (key: string, state: Card['state'], doneAt?: string) => ({ key, project: 'app', title: key, state, doneAt } as unknown as Card)
  const cards = { a: mk('a', 'waiting'), b: mk('b', 'failed', '2026-01-01T00:00:00Z'), c: mk('c', 'done', '2026-12-11T00:00:00Z'), d: mk('d', 'queued') }
  const cols = buildBoard(cards, {}, { project: '', q: '', date: '7d', done: false, show: 'waiting' } as never)
  assert.deepEqual(cols.map((c) => c.id), ['waiting'])
  assert.deepEqual(cols[0].cards.map((c) => c.key).sort(), ['a', 'b'])
  assert.equal(countCards(cards).waiting, 2)
  const all = buildBoard(cards, {}, { project: '', q: '', date: '7d', done: false } as never)
  assert.deepEqual(all.find((c) => c.id === 'waiting')!.cards.map((c) => c.key), ['a'])
})

test('a card that waits for the owner says why in plain words', async () => {
  const { waitReason } = await import('../../src/renderer/areas/cards/model')
  assert.equal(waitReason(card('a', { state: 'failed', note: 'verdict unmet: change' })), 'Not done: the worker changed no file. Open the card, then retry or delete it')
  assert.equal(waitReason(card('a2', { state: 'failed', note: 'verdict unmet: verify, adversarial, gate:x' })), 'Not done: the app check failed; the review found a problem; gate:x. Open the card, then retry or delete it')
  assert.equal(waitReason(card('b', { state: 'failed' })), 'The run failed. Retry it or delete the card')
  assert.equal(waitReason(card('c', { state: 'failed', note: 'owner cancelled it' })), 'owner cancelled it')
  assert.equal(waitReason(card('d', { state: 'waiting', detail: { needsYou: true, held: { kind: 'question', id: 'q1' } } })), 'The lead asked you something')
  assert.equal(waitReason(card('e', { state: 'running', note: 'verdict unmet: change' })), null)
})

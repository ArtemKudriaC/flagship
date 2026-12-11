import assert from 'node:assert/strict'
import { settingKeyProblem } from '../../src/shared/contract'
import { test } from 'node:test'
import type { Card } from '../../src/shared/contract'
import { buildBoard } from '../../src/renderer/areas/cards/model'

const card = (key: string, patch: Partial<Card>): Card => ({ key, project: 'app', title: key, state: 'queued', blocker: 'ready', risk: 'low', effort: 'medium', deps: [], sharedFiles: [], body: '', checks: [], activity: [], ...patch }) as Card

test('the date filter hides old failed and held cards, but never one the owner is needed on', () => {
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
  assert.deepEqual(shown, ['newFail', 'oldFailAsk', 'oldFailMr', 'queued'])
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

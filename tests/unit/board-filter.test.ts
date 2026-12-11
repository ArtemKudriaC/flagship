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

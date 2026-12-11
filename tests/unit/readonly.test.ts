import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readOnlyError } from '../../src/data/readonly'
import type { Command } from '../../src/shared/contract'

const cmd = (name: string, args: Record<string, unknown> = {}) => ({ name, args }) as Command

test('read-only rejects every state-changing command with a typed error', () => {
  for (const name of ['lead.tell', 'card.delete', 'thread.read', 'chief.send', 'settings.set']) {
    const e = readOnlyError(cmd(name), true)
    assert.equal(e?.code, 'read-only')
    assert.equal(e?.command, name)
  }
})

test('read-only lets test commands and voice transcription through', () => {
  assert.equal(readOnlyError(cmd('test.setScenario'), true), null)
  assert.equal(readOnlyError(cmd('voice.transcribe'), true), null)
})

test('without the switch nothing is rejected', () => {
  assert.equal(readOnlyError(cmd('lead.tell'), false), null)
})

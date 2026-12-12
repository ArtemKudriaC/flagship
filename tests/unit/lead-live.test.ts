import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toLive } from '../../src/shared/contract'

test('a live turn is read defensively: missing fields mean done, steps and text are capped', () => {
  assert.deepEqual(toLive(null), { steps: [], text: '', done: true, turn: undefined })
  const many = Array.from({ length: 70 }, (_, i) => ({ ts: String(i), text: `step ${i}` }))
  const live = toLive({ turn: 3, steps: [...many, { ts: 'x' }], text: 'a'.repeat(9000), done: false })
  assert.equal(live.done, false)
  assert.equal(live.turn, '3')
  assert.equal(live.steps.length, 49)
  assert.equal(live.steps[0].text, 'step 21')
  assert.equal(live.text.length, 8000)
})

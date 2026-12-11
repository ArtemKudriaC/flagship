import assert from 'node:assert/strict'
import { test } from 'node:test'
import { run, toolEnv } from '../../src/data/areas/team/run'

test('gh and glab are looked up in the Homebrew folders even when the app starts with a bare PATH', () => {
  const env = toolEnv({ PATH: '/usr/bin:/bin', CLAUDECODE: '1' })
  const dirs = (env.PATH ?? '').split(':')
  assert.deepEqual(dirs.slice(0, 2), ['/usr/bin', '/bin'])
  assert.ok(dirs.includes('/opt/homebrew/bin') && dirs.includes('/usr/local/bin'))
  assert.equal(env.CLAUDECODE, undefined)
  assert.equal('SQUAD_ROOT' in env, false)
})

test('a missing tool is named in plain words', async () => {
  await assert.rejects(run('flagship-no-such-tool', []), /flagship-no-such-tool is not installed on this Mac/)
})

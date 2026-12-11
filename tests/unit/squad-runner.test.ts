import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AGENT_VARIABLES, makeSquad, ownerEnv, type Exec } from '../../src/data/squad/runner'
import { SourceError } from '../../src/data/source'
import { BASE_ENV } from './world'

test('owner env drops every agent variable and names the root', () => {
  const env = ownerEnv({ ...BASE_ENV, CLAUDE_JOB_DIR: 'x', SQUAD_KEY: 'k', SQUAD_PROJECT: 'p', SQUAD_MACHINE: 'm', KEEP: 'yes' }, '/the/root')
  for (const k of AGENT_VARIABLES) assert.equal(env[k], undefined, k)
  assert.equal(env.SQUAD_ROOT, '/the/root')
  assert.equal(env.KEEP, 'yes')
  assert.match(String(env.PATH), /\.cargo\/bin/)
})

test('the runner passes the owner env, the root as cwd, and an argument array', async () => {
  const seen: { file: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }[] = []
  const exec: Exec = async (file, args, opts) => {
    seen.push({ file, args, cwd: opts.cwd, env: opts.env })
    return { stdout: 'out', stderr: '' }
  }
  const out = await makeSquad('/bin/squad', '/root', exec, BASE_ENV)(['status', '--json'])
  assert.equal(out, 'out')
  assert.deepEqual(seen[0].args, ['status', '--json'])
  assert.equal(seen[0].file, '/bin/squad')
  assert.equal(seen[0].cwd, '/root')
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_ENTRYPOINT']) assert.equal(seen[0].env[k], undefined)
  assert.equal(seen[0].env.SQUAD_ROOT, '/root')
})

test('exit code 3 from tell still counts as sent', async () => {
  const exec: Exec = async () => {
    throw Object.assign(new Error('x'), { code: 3, stdout: '{"listening":false}', stderr: '', timedOut: false })
  }
  assert.equal(await makeSquad('squad', '/r', exec, BASE_ENV)(['tell', 'app', 'hi']), '{"listening":false}')
})

test('an older squad answers with the generic usage line and becomes missing-squad-command', async () => {
  const exec: Exec = async () => {
    throw Object.assign(new Error('x'), { code: 2, stdout: '', stderr: 'usage: squad lease <project> <key> | ...', timedOut: false })
  }
  await assert.rejects(makeSquad('squad', '/r', exec, BASE_ENV)(['snapshot', '--json']), (e: SourceError) => e.error.code === 'missing-squad-command')
})

test('a squad that cannot post into a free channel thread becomes missing-squad-command', async () => {
  const exec: Exec = async () => {
    throw Object.assign(new Error('x'), { code: 1, stdout: '', stderr: "squad: post: a free channel's thread session is not supported by this binary", timedOut: false })
  }
  await assert.rejects(
    makeSquad('squad', '/r', exec, BASE_ENV)(['post', 'launch', '-', 'a private text']),
    (e: SourceError) => e.error.code === 'missing-squad-command' && e.error.command === 'post' && !/private/.test(JSON.stringify(e.error)),
  )
})

test('a refusal keeps squad own words, and a missing binary is said plainly', async () => {
  const refuse: Exec = async () => {
    throw Object.assign(new Error('x'), { code: 1, stdout: '', stderr: "squad: archiving a channel is the owner's", timedOut: false })
  }
  await assert.rejects(makeSquad('squad', '/r', refuse, BASE_ENV)(['archive', 'app']), (e: SourceError) => e.error.code === 'failed' && /owner/.test(e.error.message))
  const gone: Exec = async () => {
    throw Object.assign(new Error('x'), { code: 'ENOENT', stdout: '', stderr: '', timedOut: false })
  }
  await assert.rejects(makeSquad('squad', '/r', gone, BASE_ENV)(['status']), /not installed/)
})

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { writeMr } from '../../src/data/areas/team/forge'

function fakeTool(name: string, body: string): { dir: string; log: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-forge-'))
  const log = path.join(dir, 'calls.log')
  fs.writeFileSync(path.join(dir, name), `#!/bin/sh\necho "$@" >> "${log}"\n${body}\n`, { mode: 0o755 })
  return { dir, log }
}

test('merging a draft merge request marks it ready, then merges', async () => {
  const t = fakeTool('glab', 'if [ "$2" = "merge" ] && [ ! -f "$0.ready" ]; then echo ERROR This merge request is still a draft >&2; exit 1; fi\nif [ "$2" = "update" ]; then touch "$0.ready"; fi')
  const old = process.env.PATH
  process.env.PATH = `${t.dir}:${old}`
  try {
    await writeMr({ project: 'app', dir: t.dir, forge: 'gitlab' }, 2, 'merge')
  } finally {
    process.env.PATH = old
  }
  assert.deepEqual(fs.readFileSync(t.log, 'utf8').trim().split('\n'), ['mr merge 2 --yes', 'mr update 2 --ready', 'mr merge 2 --yes'])
})

test('another merge failure is shown as it is and nothing is marked ready', async () => {
  const t = fakeTool('glab', 'echo "pipeline failed" >&2; exit 1')
  const old = process.env.PATH
  process.env.PATH = `${t.dir}:${old}`
  try {
    await assert.rejects(writeMr({ project: 'app', dir: t.dir, forge: 'gitlab' }, 2, 'merge'), /pipeline failed/)
  } finally {
    process.env.PATH = old
  }
  assert.deepEqual(fs.readFileSync(t.log, 'utf8').trim().split('\n'), ['mr merge 2 --yes'])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hostOf } from '../../src/data/areas/team/forge'

test('a remote host is read from https, user@host and ssh alias remotes', () => {
  assert.equal(hostOf('https://github.com/a/b.git'), 'github.com')
  assert.equal(hostOf('git@gitlab.com:a/b.git'), 'gitlab.com')
  assert.equal(hostOf('ssh://git@gitlab.com/a/b.git'), 'gitlab.com')
  assert.equal(hostOf('gitlab-zamiks:zamiks/sermon-clipper.git'), 'gitlab-zamiks')
})

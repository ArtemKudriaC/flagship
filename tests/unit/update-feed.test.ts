import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_FEED, feedUrl, isNewerVersion } from '../../src/main/feed'

test('a feed is handed to Squirrel only when strictly greater by number', () => {
  assert.equal(isNewerVersion('0.1.0', '0.1.1'), true)
  assert.equal(isNewerVersion('0.9.0', '0.10.0'), true)
  assert.equal(isNewerVersion('1.2.3', '2.0.0'), true)
  assert.equal(isNewerVersion('0.1.0', '0.1.0'), false)
  assert.equal(isNewerVersion('0.10.0', '0.9.0'), false)
  assert.equal(isNewerVersion('1.0.0', '0.99.99'), false)
  assert.equal(isNewerVersion('0.1.1', '0.1.0'), false)
  assert.equal(isNewerVersion('1.0.0-beta.1', '1.0.0'), true)
  assert.equal(isNewerVersion('1.0.0', '1.0.0-beta.1'), false)
  assert.equal(isNewerVersion('0.1.0', 'v0.1.1'), true)
})

test('a feed with no usable version is never newer', () => {
  for (const next of [undefined, null, 5, '', 'latest', '1.2', '1.2.x', {}]) assert.equal(isNewerVersion('0.1.0', next), false)
  assert.equal(isNewerVersion('dev', '0.1.1'), false)
})

test('the feed override works in a dev run, and in a packaged app only on loopback with the test flag', () => {
  const given = 'https://example.com/releases.json'
  const loop = 'http://127.0.0.1:4555/ok/releases.json'
  assert.equal(feedUrl({}, true), DEFAULT_FEED)
  assert.equal(feedUrl({ FLAGSHIP_UPDATE_FEED: given }, false), given)
  assert.equal(feedUrl({ FLAGSHIP_UPDATE_FEED: given }, true), DEFAULT_FEED)
  assert.equal(feedUrl({ FLAGSHIP_UPDATE_FEED: given, FLAGSHIP_UPDATE_TEST: '1' }, true), DEFAULT_FEED)
  assert.equal(feedUrl({ FLAGSHIP_UPDATE_FEED: loop }, true), DEFAULT_FEED)
  assert.equal(feedUrl({ FLAGSHIP_UPDATE_FEED: loop, FLAGSHIP_UPDATE_TEST: '1' }, true), loop)
  assert.equal(feedUrl({ FLAGSHIP_UPDATE_FEED: 'http://127.0.0.1.evil.com/x', FLAGSHIP_UPDATE_TEST: '1' }, true), DEFAULT_FEED)
  assert.equal(feedUrl({ FLAGSHIP_UPDATE_FEED: 'http://127.0.0.1@evil.com/x', FLAGSHIP_UPDATE_TEST: '1' }, true), DEFAULT_FEED)
  assert.equal(feedUrl({ FLAGSHIP_UPDATE_FEED: 'https://127.0.0.1/x', FLAGSHIP_UPDATE_TEST: '1' }, true), DEFAULT_FEED)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JiraClient } from '../../src/data/areas/team/jira'

const issue = (key: string, accountId: string | null) => ({
  key,
  fields: {
    summary: key, status: { name: 'To Do', statusCategory: { key: 'new' } },
    assignee: accountId ? { accountId, displayName: accountId } : null,
    reporter: null, priority: null, project: { key: key.split('-')[0] }, description: null, comment: { comments: [] },
  },
})

test('the list asks for my own issues separately, so they show even past the first page', async () => {
  const urls: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    urls.push(decodeURIComponent(String(url)))
    const body = String(url).includes('/myself')
      ? { accountId: 'me' }
      : decodeURIComponent(String(url)).includes('currentUser()')
        ? { issues: [issue('A-900', 'me'), issue('A-2', 'me')] }
        : { issues: [issue('A-1', null), issue('A-2', 'me'), issue('A-3', 'other')] }
    return { status: 200, ok: true, text: async () => JSON.stringify(body) } as Response
  }) as typeof fetch
  try {
    const list = await new JiraClient({ site: 'https://acme.atlassian.net', email: 'a@b.co', projects: {} } as never, 'x').list((p) => p)
    assert.deepEqual(list.map((i) => i.key), ['A-900', 'A-2', 'A-1', 'A-3'])
    assert.deepEqual(list.filter((i) => i.mine).map((i) => i.key), ['A-900', 'A-2'])
    assert.equal(urls.filter((u) => u.includes('search/jql')).length, 2)
    assert.ok(urls.every((u) => u.startsWith('https://acme.atlassian.net/rest/api/3/')))
  } finally {
    globalThis.fetch = real
  }
})

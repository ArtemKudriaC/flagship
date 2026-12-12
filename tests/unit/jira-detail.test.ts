import assert from 'node:assert/strict'
import { test } from 'node:test'
import { estimateOf, groupLinks, JiraClient, mapDetail, mapList, refOf, unresolvedBlockers } from '../../src/data/areas/team/jira'

const SITE = 'https://acme.invalid'
const ref = (key: string, category = 'new', type = 'Task') => ({ key, fields: { summary: `Title ${key}`, status: { name: category === 'done' ? 'Done' : 'To Do', statusCategory: { key: category } }, issuetype: { name: type } } })
const base = { summary: 'S', status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } }, project: { key: 'AIC' } }
const opts = { me: 'me', projectOf: (p: string) => p.toLowerCase(), site: SITE }

test('a bare issue maps with no empty extra fields', () => {
  const i = mapList('AIC-1', base as never, opts)
  assert.deepEqual(Object.keys(i).sort(), ['assignee', 'comments', 'description', 'key', 'mine', 'priority', 'project', 'status', 'title', 'url'])
  assert.equal(i.assignee, 'Unassigned')
  assert.equal(i.priority, 'Medium')
  assert.equal(i.url, `${SITE}/browse/AIC-1`)
  const d = mapDetail('AIC-1', { ...base, description: null, comment: undefined } as never, SITE)
  assert.deepEqual(d, { description: '', comments: [], detail: true })
})

test('the list fields keep type, labels, due date, update time and blockers', () => {
  const i = mapList('AIC-2', { ...base, issuetype: { name: 'Bug' }, labels: ['a', 'b'], duedate: '2026-12-18', updated: '2026-12-11T10:00:00.000+0000', issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: ref('AIC-9') }] } as never, opts)
  assert.equal(i.type, 'Bug')
  assert.deepEqual(i.labels, ['a', 'b'])
  assert.equal(i.due, '2026-12-18')
  assert.deepEqual(i.blockedBy, ['AIC-9'])
})

test('the detail maps every field Jira may send, and survives missing parts', () => {
  const adf = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  const d = mapDetail('AIC-3', {
    ...base,
    description: adf('Body'),
    comment: { comments: [{ id: '1', author: { displayName: 'Maria K.' }, created: '2026-12-10T09:00:00.000+0000', body: adf('Hi') }, { id: '2', created: 'x', body: null }] },
    components: [{ name: 'Runner' }, {}],
    fixVersions: [{ name: '0.4.0' }],
    parent: ref('AIC-1', 'new', 'Epic'),
    subtasks: [ref('AIC-4', 'done', 'Sub-task')],
    attachment: [{ id: 9, filename: 'a.png', mimeType: 'image/png', size: 12 }, { id: '10' }],
    created: '2026-12-01T00:00:00.000+0000',
    customfield_10016: 5,
  } as never, SITE)
  assert.equal(d.description, 'Body')
  assert.deepEqual(d.comments?.map((c) => [c.author, c.text]), [['Maria K.', 'Hi'], ['Unknown', '']])
  assert.deepEqual(d.components, ['Runner'])
  assert.deepEqual(d.versions, ['0.4.0'])
  assert.deepEqual(d.parent, { key: 'AIC-1', title: 'Title AIC-1', status: 'To Do', type: 'Epic' })
  assert.deepEqual(d.subtasks, [{ key: 'AIC-4', title: 'Title AIC-4', status: 'Done', type: 'Sub-task', done: true }])
  assert.deepEqual(d.files, [{ id: '9', name: 'a.png', mime: 'image/png', size: 12 }, { id: '10', name: 'attachment', mime: '', size: 0 }])
  assert.equal(d.estimate, '5 points')
  assert.equal(d.detail, true)
})

test('a picture in the description points at the attachment, an unknown one at the issue', () => {
  const media = (id: string, alt: string) => ({ type: 'mediaSingle', content: [{ type: 'media', attrs: { id, alt, type: 'file' } }] })
  const d = mapDetail('AIC-5', { ...base, description: { type: 'doc', content: [media('u-1', 'a.png'), media('u-2', 'lost.png')] }, attachment: [{ id: '9', filename: 'a.png', mimeType: 'image/png', size: 1 }] } as never, SITE)
  assert.equal(d.description, `![a.png](attachment:9)\n\n[lost.png](${SITE}/browse/AIC-5)`)
})

test('links are grouped by the words Jira uses, from the side this issue is on', () => {
  const groups = groupLinks([
    { type: { inward: 'is blocked by', outward: 'blocks' }, outwardIssue: ref('A-2') },
    { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: ref('A-3') },
    { type: { inward: 'is blocked by', outward: 'blocks' }, outwardIssue: ref('A-4') },
    { type: { inward: 'is duplicated by', outward: 'duplicates' }, outwardIssue: ref('A-5', 'done', 'Bug') },
    { type: { inward: 'relates to', outward: 'relates to' }, inwardIssue: ref('A-6') },
    { type: { inward: 'is blocked by', outward: 'blocks' }, outwardIssue: ref('A-2') },
    { type: { inward: 'x' } },
    { type: {}, outwardIssue: ref('A-7') },
  ])
  assert.deepEqual(groups.map((g) => [g.relation, g.issues.map((i) => i.key)]), [['blocks', ['A-2', 'A-4']], ['is blocked by', ['A-3']], ['duplicates', ['A-5']], ['relates to', ['A-6']]])
  assert.equal(groups[2].issues[0].done, true)
  assert.deepEqual(groupLinks(undefined), [])
})

test('only blockers that are not done count as blocking', () => {
  const links = [
    { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: ref('A-1') },
    { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: ref('A-2', 'done') },
    { type: { inward: 'is blocked by', outward: 'blocks' }, outwardIssue: ref('A-3') },
    { type: { inward: 'relates to', outward: 'relates to' }, inwardIssue: ref('A-4') },
  ]
  assert.deepEqual(unresolvedBlockers(links), ['A-1'])
  assert.deepEqual(unresolvedBlockers(undefined), [])
  assert.deepEqual(refOf({ key: 'A-9' }), { key: 'A-9', title: '', status: '' })
})

test('estimates read story points first, then time', () => {
  assert.equal(estimateOf({ customfield_10016: 1 }), '1 point')
  assert.equal(estimateOf({ customfield_10016: 0, timeoriginalestimate: 7200 }), '2h')
  assert.equal(estimateOf({ timeoriginalestimate: 57600 }), '2d')
  assert.equal(estimateOf({}), undefined)
})

test('the list asks only for list fields and makes no per-issue call; opening one issue makes one', async () => {
  const urls: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    const u = decodeURIComponent(String(url))
    urls.push(u)
    const body = u.includes('/myself') ? { accountId: 'me' } : u.includes('/issue/') ? { key: 'AIC-1', fields: { ...base, description: null } } : { issues: [{ key: 'AIC-1', fields: base }, { key: 'AIC-2', fields: base }] }
    return new Response(JSON.stringify(body), { status: 200 })
  }) as typeof fetch
  try {
    const client = new JiraClient({ site: SITE, email: 'a@b.co', projects: {} }, 'x')
    const list = await client.list((p) => p)
    assert.equal(list.length, 2)
    const fields = urls.filter((u) => u.includes('search/jql')).map((u) => new URL(u).searchParams.get('fields')?.split(',') ?? [])
    assert.equal(fields.length, 2)
    for (const f of fields) {
      assert.deepEqual(f.filter((x) => ['description', 'comment', 'attachment', 'subtasks', 'parent', 'comments'].includes(x)), [])
      for (const need of ['summary', 'status', 'assignee', 'issuetype', 'labels', 'issuelinks']) assert.ok(f.includes(need), need)
    }
    assert.equal(urls.filter((u) => u.includes('/issue/')).length, 0)
    const full = await client.issue('AIC-1', (p) => p)
    assert.equal(full.detail, true)
    const detail = urls.filter((u) => u.includes('/issue/'))
    assert.equal(detail.length, 1)
    assert.ok(detail[0].includes('description') && detail[0].includes('comment') && detail[0].includes('attachment'))
  } finally {
    globalThis.fetch = real
  }
})

test('an issue key reaches the url encoded', async () => {
  const urls: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url))
    return new Response(JSON.stringify(String(url).includes('/myself') ? { accountId: 'me' } : { key: 'A-1', fields: base }), { status: 200 })
  }) as typeof fetch
  try {
    await new JiraClient({ site: SITE, email: 'a@b.co', projects: {} }, 'x').issue('A-1/../myself', (p) => p)
    assert.ok(urls.some((u) => u.includes('/issue/A-1%2F..%2Fmyself?')))
  } finally {
    globalThis.fetch = real
  }
})

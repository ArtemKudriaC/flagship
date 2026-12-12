import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adfToMarkdown } from '../../src/data/areas/team/adf'
import { parseMarkdown } from '../../src/renderer/ui/mdparse'

const ctx = { files: [{ id: '501', name: 'shot.png' }, { id: '502', name: 'plan.pdf' }], openUrl: 'https://jira.invalid/browse/T-1' }
const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content })
const p = (...content: unknown[]) => ({ type: 'paragraph', content })
const t = (text: string, ...marks: unknown[]) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) })
const md = (...content: unknown[]) => adfToMarkdown(doc(...content), ctx)

test('paragraphs, headings and hard breaks', () => {
  assert.equal(md(p(t('one')), p(t('two'), { type: 'hardBreak' }, t('three'))), 'one\n\ntwo\nthree')
  assert.equal(md({ type: 'heading', attrs: { level: 2 }, content: [t('Plan')] }), '## Plan')
  assert.equal(md({ type: 'heading', attrs: { level: 9 }, content: [t('Deep')] }), '###### Deep')
})

test('bullet, numbered and nested lists', () => {
  const item = (...c: unknown[]) => ({ type: 'listItem', content: c })
  const text = md(
    { type: 'bulletList', content: [item(p(t('a')), { type: 'bulletList', content: [item(p(t('a1')))] }), item(p(t('b')))] },
    { type: 'orderedList', content: [item(p(t('first'))), item(p(t('second')))] },
  )
  assert.equal(text, '- a\n  - a1\n- b\n\n1. first\n2. second')
  const blocks = parseMarkdown(text, true)
  assert.deepEqual(blocks.map((b) => b.kind), ['list', 'list'])
  assert.deepEqual(blocks[0].kind === 'list' && blocks[0].levels, [0, 1, 0])
})

test('code blocks and inline code', () => {
  assert.equal(md({ type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const a = 1')] }), '```ts\nconst a = 1\n```')
  assert.equal(md({ type: 'codeBlock', content: [t('x')] }), '```\nx\n```')
  assert.equal(md(p(t('run '), t('npm test', { type: 'code' }))), 'run `npm test`')
})

test('bold, italic, strike and links', () => {
  assert.equal(md(p(t('b', { type: 'strong' }), t(' '), t('i', { type: 'em' }), t(' '), t('s', { type: 'strike' }))), '**b** *i* ~~s~~')
  assert.equal(md(p(t('docs', { type: 'link', attrs: { href: 'https://x.invalid/a' } }))), '[docs](https://x.invalid/a)')
  assert.equal(md(p(t('bad', { type: 'link', attrs: { href: 'javascript:alert(1)' } }))), 'bad')
})

test('quotes and panels become quotes, rules stay rules', () => {
  assert.equal(md({ type: 'blockquote', content: [p(t('said'))] }), '> said')
  assert.equal(md({ type: 'panel', attrs: { panelType: 'info' }, content: [p(t('careful'))] }), '> careful')
  assert.equal(md({ type: 'rule' }), '---')
})

test('mentions, emoji, dates, status and cards are plain text', () => {
  const out = md(p({ type: 'mention', attrs: { id: 'x', text: '@Maria K.' } }, t(' '), { type: 'emoji', attrs: { shortName: ':smile:', text: '\u{1F604}' } }, t(' '), { type: 'date', attrs: { timestamp: '1700000000000' } }, t(' '), { type: 'status', attrs: { text: 'READY' } }, t(' '), { type: 'inlineCard', attrs: { url: 'https://x.invalid/c' } }))
  assert.equal(out, '@Maria K. \u{1F604} 2023-11-14 READY [https://x.invalid/c](https://x.invalid/c)')
})

test('tables become the renderer table', () => {
  const cell = (type: string, text: string) => ({ type, content: [p(t(text))] })
  const text = md({ type: 'table', content: [{ type: 'tableRow', content: [cell('tableHeader', 'Case'), cell('tableHeader', 'Result')] }, { type: 'tableRow', content: [cell('tableCell', 'a|b'), cell('tableCell', 'ok')] }] })
  assert.equal(text, '| Case | Result |\n| --- | --- |\n| a\\|b | ok |')
  const [table] = parseMarkdown(text, true)
  assert.equal(table.kind, 'table')
  assert.equal(table.kind === 'table' && table.rows[0][0][0].text, 'a|b')
})

test('media resolves to an attachment, else to a link or its name', () => {
  assert.equal(md({ type: 'mediaSingle', content: [{ type: 'media', attrs: { type: 'file', id: '501', alt: 'x' } }] }), '![shot.png](attachment:501)')
  assert.equal(md({ type: 'mediaSingle', content: [{ type: 'media', attrs: { type: 'file', id: 'uuid-1', alt: 'plan.pdf' } }] }), '![plan.pdf](attachment:502)')
  assert.equal(md({ type: 'mediaGroup', content: [{ type: 'media', attrs: { type: 'file', id: 'uuid-9', alt: 'gone.png' } }] }), '[gone.png](https://jira.invalid/browse/T-1)')
  assert.equal(md({ type: 'mediaSingle', content: [{ type: 'media', attrs: { type: 'external', url: 'https://img.invalid/a.png' } }] }), '[https://img.invalid/a.png](https://img.invalid/a.png)')
  const [image] = parseMarkdown('![shot.png](attachment:501)', true)
  assert.deepEqual(image, { kind: 'image', alt: 'shot.png', src: 'attachment:501' })
})

test('expand, task lists and layouts keep their text', () => {
  assert.equal(md({ type: 'expand', attrs: { title: 'More' }, content: [p(t('inside'))] }), '**More**\n\ninside')
  assert.equal(md({ type: 'taskList', content: [{ type: 'taskItem', attrs: { state: 'DONE' }, content: [t('done it')] }, { type: 'taskItem', attrs: { state: 'TODO' }, content: [t('todo')] }] }), '- [x] done it\n- [ ] todo')
  assert.equal(md({ type: 'layoutSection', content: [{ type: 'layoutColumn', content: [p(t('left'))] }, { type: 'layoutColumn', content: [p(t('right'))] }] }), 'left\n\nright')
})

test('unknown nodes fall back to their text, never to JSON', () => {
  assert.equal(md({ type: 'fancyBox', content: [p(t('kept'))] }), 'kept')
  assert.equal(md({ type: 'fancyInline', text: 'plain' }), 'plain')
  assert.equal(md({ type: 'fancyEmpty', attrs: { a: 1 } }), '')
  assert.ok(!md(p({ type: 'weird', attrs: { x: { y: 1 } }, content: [t('inner')] })).includes('{'))
})

test('malformed input gives text or nothing, and never throws', () => {
  assert.equal(adfToMarkdown(null, ctx), '')
  assert.equal(adfToMarkdown(undefined, ctx), '')
  assert.equal(adfToMarkdown(42, ctx), '')
  assert.equal(adfToMarkdown('  plain old text ', ctx), 'plain old text')
  assert.equal(adfToMarkdown({ type: 'doc' }, ctx), '')
  assert.equal(adfToMarkdown({ type: 'doc', content: 'nope' }, ctx), '')
  assert.equal(adfToMarkdown({ type: 'doc', content: [null, 3, { type: 'paragraph', content: [{ type: 'text' }, { type: 'text', text: 7 }] }] }, ctx), '7')
  assert.equal(adfToMarkdown({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow' }] }] }, ctx), '')
  assert.equal(adfToMarkdown({ type: 'doc', content: [{ type: 'mention' }] }, ctx), '@someone')
})

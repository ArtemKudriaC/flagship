import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isMarkdown, parseInline, parseMarkdown } from '../../src/renderer/ui/mdparse'

test('plain sentences are not markdown', () => {
  assert.equal(isMarkdown('Approve the merge for the weekly pass.'), false)
  assert.equal(isMarkdown('Reached 3-4 of them, ok?'), false)
})

test('headings, lists, code and inline marks are found', () => {
  const text = ['# Title', 'first line', 'second line', '', '- one `a`', '- two', '', '1. step', '2. step', '', '```diff', '+ added', '```', 'see [docs](https://x.y/z) and **bold**'].join('\n')
  assert.equal(isMarkdown(text), true)
  const blocks = parseMarkdown(text)
  assert.deepEqual(blocks.map((b) => b.kind), ['heading', 'paragraph', 'list', 'list', 'code', 'paragraph'])
  assert.deepEqual(blocks[0], { kind: 'heading', level: 1, inline: [{ kind: 'text', text: 'Title' }] })
  assert.deepEqual(blocks[1], { kind: 'paragraph', inline: [{ kind: 'text', text: 'first line second line' }] })
  const ul = blocks[2]
  assert.equal(ul.kind === 'list' && ul.ordered, false)
  assert.equal(ul.kind === 'list' && ul.items.length, 2)
  const ol = blocks[3]
  assert.equal(ol.kind === 'list' && ol.ordered, true)
  assert.deepEqual(blocks[4], { kind: 'code', text: '+ added' })
  assert.deepEqual(blocks[5], {
    kind: 'paragraph',
    inline: [{ kind: 'text', text: 'see ' }, { kind: 'link', text: 'docs', url: 'https://x.y/z' }, { kind: 'text', text: ' and ' }, { kind: 'bold', text: 'bold' }],
  })
})

test('links become their text and markup stays text, never html', () => {
  assert.deepEqual(parseInline('a [b](http://x) ![alt](img.png) <script>x</script>'), [{ kind: 'text', text: 'a ' }, { kind: 'link', text: 'b', url: 'http://x' }, { kind: 'text', text: ' alt <script>x</script>' }])
})

test('an unclosed fence runs to the end and Cyrillic text passes through', () => {
  const blocks = parseMarkdown('## Что\n```\nline')
  assert.deepEqual(blocks, [{ kind: 'heading', level: 2, inline: [{ kind: 'text', text: 'Что' }] }, { kind: 'code', text: 'line' }])
})

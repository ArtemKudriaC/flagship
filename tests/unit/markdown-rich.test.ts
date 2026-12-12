import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isMarkdown, isRich, parseInline, parseMarkdown } from '../../src/renderer/ui/mdparse'

test('the extras stay off unless asked for', () => {
  assert.deepEqual(parseMarkdown('> not a quote\n\n---'), [{ kind: 'paragraph', inline: [{ kind: 'text', text: '> not a quote' }] }, { kind: 'paragraph', inline: [{ kind: 'text', text: '---' }] }])
  assert.deepEqual(parseInline('a *b* ~~c~~'), [{ kind: 'text', text: 'a *b* ~~c~~' }])
  assert.equal(isMarkdown('> quote'), false)
})

test('rich mode reads quotes, rules, tables, images and the extra marks', () => {
  const blocks = parseMarkdown(['> one', '> two', '', '---', '', '| a | b |', '| --- | --- |', '| 1 | 2 |', '', '![shot](attachment:7)', '', 'x *it* ~~st~~ _under_ 5 * 3 * 2 snake_case_name'].join('\n'), true)
  assert.deepEqual(blocks.map((b) => b.kind), ['quote', 'rule', 'table', 'image', 'paragraph'])
  const para = blocks[4]
  assert.deepEqual(para.kind === 'paragraph' && para.inline.map((i) => i.kind), ['text', 'italic', 'text', 'strike', 'text', 'italic', 'text'])
  assert.equal(para.kind === 'paragraph' && para.inline[6].text, ' 5 * 3 * 2 snake_case_name')
})

test('isRich accepts what the plain check would miss', () => {
  assert.equal(isRich('> quoted'), true)
  assert.equal(isRich('Plain words only.'), false)
  assert.equal(isRich('![a](attachment:1)'), true)
})

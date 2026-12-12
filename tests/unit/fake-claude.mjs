#!/usr/bin/env node
import fs from 'node:fs'
import readline from 'node:readline'

const out = (e) => process.stdout.write(`${JSON.stringify(e)}\n`)
if (process.env.FAKE_CLAUDE_LOG) fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ argv: process.argv.slice(2), project: process.env.SQUAD_PROJECT, cwd: process.cwd(), role: process.env.SQUAD_ROLE ?? null }))
out({ type: 'system', subtype: 'init', session_id: 's1' })
for await (const line of readline.createInterface({ input: process.stdin })) {
  const e = JSON.parse(line)
  if (e.type === 'control_request') {
    out({ type: 'control_response', response: { subtype: 'success', request_id: e.request_id } })
    out({ type: 'result', subtype: 'error_during_execution' })
    continue
  }
  const said = e.message.content[0].text
  out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } })
  out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Got: ' } } })
  out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: said } } })
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'ls', description: 'List files' } }] } })
  if (said === 'hang') continue
  out({ type: 'result', subtype: 'success' })
}

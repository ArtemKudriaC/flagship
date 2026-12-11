import type { Message } from '../../shared/contract'
import { fail, type FakeCtx } from '../source'

export const leadThread = (project: string) => `lead-${project}`

export function postMessage(ctx: FakeCtx, thread: string, author: string, text: string, extra: Partial<Message> = {}): Message {
  const n = Object.keys(ctx.snap.messages[thread] ?? {}).length + 1
  const msg: Message = { id: ctx.uid('m'), n, ts: ctx.now(), author, text, attachments: [], cards: [], ...extra }
  ctx.append(`threads/${thread}/messages.jsonl`, msg)
  return msg
}

export function need<T>(v: T | undefined, what: string): T {
  if (v === undefined) return fail('not-found', `${what} not found`)
  return v
}

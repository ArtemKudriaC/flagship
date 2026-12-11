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

const ASK_ID = /^[A-Za-z0-9][A-Za-z0-9._:@~-]{0,120}$/

export const askId = (v: unknown): string => {
  if (typeof v !== 'string' || !ASK_ID.test(v)) return fail('invalid-command', 'the id is not valid')
  return v
}

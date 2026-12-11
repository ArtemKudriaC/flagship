import type { DataArea, FakeCtx } from '../source'
import { need } from './shared'

const nextN = (ctx: FakeCtx, conv: string) => Object.keys(ctx.snap.chief[conv]?.messages ?? {}).length + 1

const say = (ctx: FakeCtx, conv: string, author: 'owner' | 'chief', text: string, extra: Record<string, unknown> = {}) =>
  ctx.append(`chief/${conv}/messages.jsonl`, { id: ctx.uid('c'), n: nextN(ctx, conv), ts: ctx.now(), author, text, steps: [], actions: [], ...extra })

export const area: DataArea = {
  name: 'chief',
  rules: [
    {
      pattern: /^chief\/([^/]+)\/conversation\.json$/,
      json: (m, d) => Object.entries(d as Record<string, unknown>).map(([k, value]) => ({ path: ['chief', m[1], k], value })),
    },
    { pattern: /^chief\/([^/]+)\/messages\.jsonl$/, line: (m, r) => [{ path: ['chief', m[1], 'messages', r.id], value: r }] },
  ],
  fake: {
    'chief.new': (_a, ctx) => {
      const id = ctx.uid('chief')
      ctx.write(`chief/${id}/conversation.json`, { id, title: 'New conversation', updatedAt: ctx.now() })
    },
    'chief.send': ({ conversation, text }, ctx) => {
      let conv = conversation as string | undefined
      if (!conv) {
        conv = ctx.uid('chief')
        ctx.write(`chief/${conv}/conversation.json`, { id: conv, title: text.slice(0, 40), updatedAt: ctx.now() })
      }
      say(ctx, conv, 'owner', text)
      const draft = { id: ctx.uid('d'), to: Object.keys(ctx.snap.projects).slice(0, 1), text }
      ctx.write(`chief/${conv}/conversation.json`, { ...ctx.snap.chief[conv], messages: undefined, draft, updatedAt: ctx.now() })
      say(ctx, conv, 'chief', 'I will pass this to the lead. Send it?', { steps: ['Read the project queues'] })
    },
    'chief.confirm': ({ conversation, draft }, ctx) => {
      const c = need(ctx.snap.chief[conversation], `conversation ${conversation}`)
      if (c.draft?.id !== draft) throw new Error('draft is gone')
      ctx.write(`chief/${conversation}/conversation.json`, { ...c, messages: undefined, draft: undefined })
      say(ctx, conversation, 'chief', `Sent to ${c.draft?.to.join(', ')}.`)
    },
    'chief.discard': ({ conversation }, ctx) => {
      const c = need(ctx.snap.chief[conversation], `conversation ${conversation}`)
      ctx.write(`chief/${conversation}/conversation.json`, { ...c, messages: undefined, draft: undefined })
    },
  },
  squad: {},
}

import type { Ask } from '../../shared/contract'
import type { DataArea, FakeCtx } from '../source'
import { need, postMessage } from './shared'

const setAsk = (ctx: FakeCtx, id: string, patch: Partial<Ask>) => {
  const a = need(ctx.snap.asks[id], `ask ${id}`)
  ctx.append(`asks/${a.project}.jsonl`, { ...a, ...patch })
}

const setThread = (ctx: FakeCtx, id: string, patch: Record<string, unknown>) =>
  ctx.write(`threads/${id}/thread.json`, { ...need(ctx.snap.threads[id], `thread ${id}`), ...patch })

const DECISIONS: Record<string, Ask['status']> = { approve: 'approved', reject: 'rejected', defer: 'deferred', rework: 'answered' }

export const area: DataArea = {
  name: 'inbox-chat',
  rules: [
    { pattern: /^asks\/[^/]+\.jsonl$/, line: (_m, r) => [{ path: ['asks', r.id], value: r }] },
    { pattern: /^threads\/([^/]+)\/thread\.json$/, json: (m, d) => [{ path: ['threads', m[1]], value: d }] },
    { pattern: /^threads\/([^/]+)\/messages\.jsonl$/, line: (m, r) => [{ path: ['messages', m[1], r.id], value: r }] },
  ],
  fake: {
    'ask.answer': ({ id, text }, ctx) => {
      const a = need(ctx.snap.asks[id], `ask ${id}`)
      setAsk(ctx, id, { status: 'answered' })
      postMessage(ctx, `lead-${a.project}`, 'owner', text)
    },
    'ask.decide': ({ id, decision }, ctx) => {
      const status = DECISIONS[decision as string]
      if (!status) throw new Error(`unknown decision ${decision}`)
      setAsk(ctx, id, { status })
    },
    'thread.create': ({ title, kind, members, defaultResponder, project }, ctx) => {
      const id = ctx.uid('t')
      ctx.write(`threads/${id}/thread.json`, {
        id, kind, title, project, members: members ?? [], defaultResponder, archived: false, unread: 0, updatedAt: ctx.now(),
      })
    },
    'thread.rename': ({ id, title }, ctx) => setThread(ctx, id, { title }),
    'thread.archive': ({ id }, ctx) => setThread(ctx, id, { archived: true }),
    'thread.restore': ({ id }, ctx) => setThread(ctx, id, { archived: false }),
    'thread.delete': ({ id }, ctx) => {
      need(ctx.snap.threads[id], `thread ${id}`)
      ctx.remove(`threads/${id}/thread.json`)
      ctx.remove(`threads/${id}/messages.jsonl`)
    },
    'thread.post': ({ thread, text, attachments }, ctx) => {
      need(ctx.snap.threads[thread], `thread ${thread}`)
      postMessage(ctx, thread, 'owner', text, { attachments: Array.isArray(attachments) ? attachments : [] })
    },
    'thread.read': ({ id }, ctx) => setThread(ctx, id, { unread: 0 }),
  },
  squad: {
    'ask.answer': async ({ id, text }, c) => void (await c.squad(['answer', id, text, '--via', 'cockpit'])),
    'ask.decide': async ({ id, decision, feedback }, c) => {
      const args = ['decide', id, decision]
      if (feedback) args.push(feedback)
      await c.squad(args)
    },
    'thread.post': async ({ thread, text }, c) => {
      const t = c.snap.threads[thread]
      await c.squad(['post', t?.project ?? thread.replace(/^lead-/, ''), thread, text])
    },
  },
}

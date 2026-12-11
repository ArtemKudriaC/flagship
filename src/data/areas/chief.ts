import type { ChiefAction, ChiefNext } from '../../shared/contract-chief'
import { CHIEF_GOALS_MAX, type ChiefMessage, type ChiefSettings, type Snapshot } from '../../shared/contract'
import { fail, type DataArea, type FakeCtx } from '../source'
import { chiefSettingsHandlers } from '../squad/chief-settings'
import { leadThread, need, postMessage } from './shared'

const nextN = (ctx: FakeCtx, conv: string) => Object.keys(ctx.snap.chief[conv]?.messages ?? {}).length + 1

const say = (ctx: FakeCtx, conv: string, author: 'owner' | 'chief', text: string, extra: Partial<ChiefMessage> = {}) =>
  ctx.append(`chief/${conv}/messages.jsonl`, { id: ctx.uid('c'), n: nextN(ctx, conv), ts: ctx.now(), author, text, steps: [], actions: [], ...extra })

const touch = (ctx: FakeCtx, conv: string, title?: string) =>
  ctx.write(`chief/${conv}/conversation.json`, { id: conv, title: ctx.snap.chief[conv]?.title ?? title ?? 'New conversation', updatedAt: ctx.now() })

const clock = (iso: string) => iso.slice(11, 16)

const NEXT: ChiefNext[] = [
  { label: 'Ask the zami lead more', text: 'Ask the zami lead what else blocks the release' },
  { label: 'Tell all leads: release is Friday', text: 'Tell all leads the release is Friday' },
  { label: 'Make a card', text: 'Make a card for the open release work' },
]

const activeProjects = (snap: Snapshot) => Object.values(snap.projects).filter((p) => !p.archived).sort((a, b) => a.order - b.order).map((p) => p.id)

function answer(ctx: FakeCtx, conv: string): void {
  const projects = activeProjects(ctx.snap)
  const open = Object.values(ctx.snap.asks).filter((a) => a.status === 'open')
  const actions: ChiefAction[] = open.slice(0, 3).map((a) => {
    const key = a.card ?? a.id
    return a.kind === 'approve'
      ? { label: 'Approve', command: 'ask.decide', key, text: `in ${a.project} waits for your approval.`, primary: true, args: { id: a.id, decision: 'approve' } }
      : { label: 'Open', key, text: `in ${a.project} needs your answer.`, route: '/inbox' }
  })
  const text = open.length ? `${open.length} ${open.length === 1 ? 'thing waits' : 'things wait'} for you.` : 'Nothing waits for you.'
  say(ctx, conv, 'chief', text, { steps: [`Read ${projects.length} project queues`], actions, next: NEXT })
}

function relay(ctx: FakeCtx, conv: string, text: string): void {
  const projects = activeProjects(ctx.snap)
  const body = text.replace(/^tell (all )?(the )?leads?:?\s*/i, '').trim()
  const line = body ? `${body[0].toUpperCase()}${body.slice(1)}` : text
  const draft = { id: ctx.uid('d'), to: projects, text: `${line.replace(/\.$/, '')}. Post one line when your part is merged.` }
  say(ctx, conv, 'chief', `Send this to ${projects.length} ${projects.length === 1 ? 'lead' : 'leads'}?`, { draft })
}

function delegate(ctx: FakeCtx, conv: string, text: string): void {
  const projects = activeProjects(ctx.snap)
  const project = projects.find((p) => text.toLowerCase().includes(p)) ?? projects[0] ?? 'the'
  say(ctx, conv, 'chief', /^make/i.test(text) ? `Asking the ${project} lead to write it` : `Asking the ${project} lead`, { pending: true })
}

const SETTINGS_FILE = 'chief-settings.json'

const chiefSettings = (ctx: FakeCtx): ChiefSettings => {
  const have = ctx.snap.settings.chief
  if (!have) return fail('not-found', 'the chief settings are missing')
  if (!have.enabled) return fail('failed', 'The chief is off in machine.yaml.')
  return have
}

const saveSettings = (ctx: FakeCtx, patch: Partial<ChiefSettings>) => ctx.write(SETTINGS_FILE, { ...chiefSettings(ctx), ...patch })

export const area: DataArea = {
  name: 'chief',
  rules: [
    {
      pattern: /^chief\/([^/]+)\/conversation\.json$/,
      json: (m, d) => Object.entries(d as Record<string, unknown>).map(([k, value]) => ({ path: ['chief', m[1], k], value })),
    },
    { pattern: /^chief-settings\.json$/, json: (_m, d) => [{ path: ['settings', 'chief'], value: d }] },
    { pattern: /^chief\/([^/]+)\/messages\.jsonl$/, line: (m, r) => [{ path: ['chief', m[1], 'messages', r.id], value: r }] },
  ],
  fake: {
    'chief.new': ({ id: given }, ctx) => {
      const id: string = given || ctx.uid('chief')
      ctx.write(`chief/${id}/conversation.json`, { id, title: 'New conversation', updatedAt: ctx.now() })
    },
    'chief.send': ({ conversation, id, text }, ctx) => {
      const conv: string = conversation || ctx.uid('chief')
      touch(ctx, conv, text.slice(0, 40))
      say(ctx, conv, 'owner', text, id ? { id } : {})
      if (/^tell\b/i.test(text)) relay(ctx, conv, text)
      else if (/^(ask|make)\b/i.test(text)) delegate(ctx, conv, text)
      else answer(ctx, conv)
      touch(ctx, conv)
    },
    'chief.confirm': ({ conversation, draft, text }, ctx) => {
      const c = need(ctx.snap.chief[conversation], `conversation ${conversation}`)
      const msg = need(Object.values(c.messages ?? {}).find((m) => m.draft?.id === draft), `draft ${draft}`)
      const body = (text as string | undefined)?.trim() || msg.draft!.text
      for (const p of msg.draft!.to.filter((id) => ctx.snap.threads[leadThread(id)])) postMessage(ctx, leadThread(p), 'owner', body)
      const n = msg.draft!.to.length
      ctx.append(`chief/${conversation}/messages.jsonl`, { ...msg, text: `Sent to ${n} ${n === 1 ? 'lead' : 'leads'} at ${clock(ctx.now())}.`, muted: true, draft: undefined })
      touch(ctx, conversation)
    },
    'chief.discard': ({ conversation, draft }, ctx) => {
      const c = need(ctx.snap.chief[conversation], `conversation ${conversation}`)
      const msg = need(Object.values(c.messages ?? {}).find((m) => m.draft?.id === draft), `draft ${draft}`)
      ctx.append(`chief/${conversation}/messages.jsonl`, { ...msg, text: 'Draft discarded.', muted: true, draft: undefined })
    },
    'chief.loadSettings': () => undefined,
    'chief.setGoals': ({ text }, ctx) => {
      if (typeof text !== 'string' || !text.trim()) fail('invalid-command', 'Write the goals first, or use Clear')
      if ([...text].length > CHIEF_GOALS_MAX) fail('invalid-command', `The goals are at most ${CHIEF_GOALS_MAX} characters`)
      saveSettings(ctx, { goals: text })
    },
    'chief.clearGoals': (_args, ctx) => saveSettings(ctx, { goals: '' }),
    'chief.forget': ({ n, text }, ctx) => {
      const notes = chiefSettings(ctx).notes
      if (!Number.isInteger(n) || notes[n - 1] !== text) fail('failed', 'That note changed in the meantime. The list is up to date now.')
      saveSettings(ctx, { notes: notes.filter((_, i) => i !== n - 1) })
    },
    'chief.clearMemory': (_args, ctx) => saveSettings(ctx, { notes: [] }),
  },
  squad: chiefSettingsHandlers,
}

import { execFile } from 'node:child_process'
import type { Ask } from '../../shared/contract'
import { secretReference, type AskX } from '../../shared/contract-inbox'
import { fail, type DataArea, type FakeCtx, type SquadCtx } from '../source'
import { need, postMessage } from './shared'

const SAFE_PART = /^[A-Za-z0-9._-]+$/
const SERVICE = 'squad'

const run = (file: string, args: string[], input?: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout: 180000 }, (err, out) => (err ? reject(new Error('refused')) : resolve(out)))
    if (input !== undefined) child.stdin?.end(input)
  })

function secretTarget(ctx: SquadCtx, id: string): { project: string; name: string } {
  const ask = need(ctx.snap.asks[id], `ask ${id}`) as AskX
  const project = ask.view?.secret?.project ?? ask.project
  const name = ask.view?.secret?.name
  if (!name || !SAFE_PART.test(project) || !SAFE_PART.test(name)) return fail('failed', 'This ask does not name a key I can store')
  return { project, name }
}

async function askForSecret(project: string, name: string): Promise<string> {
  const script =
    `text returned of (display dialog "Enter ${name} for ${project}. It goes to your Keychain, never to a chat." ` +
    'default answer "" with hidden answer with title "Squad" buttons {"Cancel", "Save"} default button "Save")'
  const out = await run('osascript', ['-e', script]).catch(() => fail('failed', 'No key was entered'))
  const value = out.replace(/\r?\n$/, '')
  if (!value) return fail('failed', 'No key was entered')
  return value
}

async function storeInKeychain(project: string, name: string, value: string): Promise<void> {
  const hex = Buffer.from(value, 'utf8').toString('hex')
  await run('security', ['-i'], `add-generic-password -U -s ${SERVICE} -a ${project}/${name} -X ${hex}\n`).catch(() => fail('failed', 'Keychain refused the key'))
}

async function hasSavedKey(project: string, name: string): Promise<void> {
  await run('security', ['find-generic-password', '-s', SERVICE, '-a', `${project}/${name}`]).catch(() => fail('not-found', `No saved key for ${project} / ${name}`))
}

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
    'secret.store': ({ id }, ctx) => setAsk(ctx, id, { status: 'answered' }),
    'secret.useSaved': ({ id }, ctx) => setAsk(ctx, id, { status: 'answered' }),
    'thread.create': ({ title, kind, members, defaultResponder, project, id: given }, ctx) => {
      const id = (given as string | undefined) ?? ctx.uid('t')
      ctx.write(`threads/${id}/thread.json`, {
        id, kind, title, project, members: members ?? [], defaultResponder, archived: false, unread: 0, updatedAt: ctx.now(),
      })
    },
    'thread.rename': ({ id, title }, ctx) => setThread(ctx, id, { title }),
    'thread.addLead': ({ id, project }, ctx) => {
      const members = need(ctx.snap.threads[id], `thread ${id}`).members
      if (!members.includes(project)) setThread(ctx, id, { members: [...members, project] })
    },
    'thread.setResponder': ({ id, project }, ctx) => setThread(ctx, id, { defaultResponder: project }),
    'attachment.open': ({ thread }, ctx) => void need(ctx.snap.threads[thread], `thread ${thread}`),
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
    'secret.store': async ({ id }, c) => {
      const { project, name } = secretTarget(c, id)
      let value = await askForSecret(project, name)
      try {
        await storeInKeychain(project, name, value)
      } finally {
        value = ''
      }
      await c.squad(['answer', id, secretReference(project, name), '--via', 'cockpit'])
    },
    'secret.useSaved': async ({ id }, c) => {
      const { project, name } = secretTarget(c, id)
      await hasSavedKey(project, name)
      await c.squad(['answer', id, secretReference(project, name), '--via', 'cockpit'])
    },
    'thread.post': async ({ thread, text, attachments }, c) => {
      const t = c.snap.threads[thread]
      const lead = thread.startsWith('lead-')
      const args = ['post', t?.project ?? thread.replace(/^lead-/, ''), lead ? '-' : thread, text]
      if (Array.isArray(attachments)) {
        for (const a of attachments as { path?: unknown }[]) if (typeof a?.path === 'string') args.push('--attach', a.path)
      }
      await c.squad(args)
    },
  },
}

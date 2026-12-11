import { spread, type DataArea, type FakeCtx } from '../source'
import { need } from './shared'

const setting = (ctx: FakeCtx, key: string, value: unknown) =>
  ctx.write('settings.json', { ...settingsFile(ctx), [key]: value })

const settingsFile = (ctx: FakeCtx) => {
  const { connections: _c, team: _t, ...rest } = ctx.snap.settings
  return rest
}

export const area: DataArea = {
  name: 'rest',
  rules: [
    { pattern: /^machine\.json$/, json: (_m, d) => [{ path: ['machine'], value: d.id }] },
    { pattern: /^machines\/([^/]+)\.json$/, json: (m, d) => [{ path: ['machines', m[1]], value: d }] },
    { pattern: /^limits\.json$/, json: (_m, d) => [{ path: ['limits'], value: d }] },
    { pattern: /^settings\.json$/, json: (_m, d) => spread(['settings'], d) },
    { pattern: /^settings\/connections\/([^/]+)\.json$/, json: (m, d) => [{ path: ['settings', 'connections', m[1]], value: d }] },
    { pattern: /^settings\/team\/([^/]+)\.json$/, json: (m, d) => [{ path: ['settings', 'team', m[1]], value: d }] },
    { pattern: /^proposals\/([^/]+)\.json$/, json: (m, d) => [{ path: ['proposals', m[1]], value: d }] },
  ],
  fake: {
    'machine.switch': ({ id }, ctx) => {
      need(ctx.snap.machines[id], `machine ${id}`)
      ctx.write('machine.json', { id })
      for (const m of Object.values(ctx.snap.machines)) ctx.write(`machines/${m.id}.json`, { ...m, current: m.id === id })
    },
    'machine.connect': ({ host }, ctx) => {
      const id = host.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      ctx.write(`machines/${id}.json`, { id, name: host, kind: 'server', detail: 'just connected', online: true, current: false })
    },
    'settings.set': ({ key, value }, ctx) => setting(ctx, key, value),
    'connection.connect': ({ kind }, ctx) => {
      const c = need(ctx.snap.settings.connections[kind], `connection ${kind}`)
      ctx.write(`settings/connections/${kind}.json`, { ...c, state: 'connected' })
    },
    'connection.disconnect': ({ kind }, ctx) => {
      const c = need(ctx.snap.settings.connections[kind], `connection ${kind}`)
      ctx.write(`settings/connections/${kind}.json`, { ...c, state: 'none' })
    },
    'connection.signin': ({ kind }, ctx) => {
      const c = need(ctx.snap.settings.connections[kind], `connection ${kind}`)
      ctx.write(`settings/connections/${kind}.json`, { ...c, state: 'connected' })
    },
    'proposal.decide': ({ id, decision }, ctx) => {
      const p = need(ctx.snap.proposals[id], `proposal ${id}`)
      ctx.write(`proposals/${id}.json`, { ...p, status: decision === 'approve' ? 'approved' : 'rejected' })
    },
    'archive.restore': ({ kind, id }, ctx) => {
      if (kind === 'project') ctx.write(`projects/${id}/project.json`, { ...need(ctx.snap.projects[id], `project ${id}`), archived: false })
      else if (kind === 'thread') ctx.write(`threads/${id}/thread.json`, { ...need(ctx.snap.threads[id], `thread ${id}`), archived: false })
      else if (kind === 'card') {
        const c = need(ctx.snap.cards[id], `card ${id}`)
        ctx.write(`projects/${c.project}/cards/${id}.json`, { ...c, state: 'done' })
      } else throw new Error(`unknown archive kind ${kind}`)
    },
    'archive.delete': ({ kind, id }, ctx) => {
      if (kind === 'thread') {
        ctx.remove(`threads/${id}/thread.json`)
        ctx.remove(`threads/${id}/messages.jsonl`)
      } else if (kind === 'card') ctx.remove(`projects/${need(ctx.snap.cards[id], `card ${id}`).project}/cards/${id}.json`)
      else throw new Error(`cannot delete ${kind}`)
    },
  },
  squad: {},
}

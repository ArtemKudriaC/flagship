import type { Card, Risk } from '../../shared/contract'
import type { DataArea, FakeCtx } from '../source'
import { need } from './shared'

const save = (ctx: FakeCtx, c: Card) => ctx.write(`projects/${c.project}/cards/${c.key}.json`, c)
const card = (ctx: FakeCtx, key: string) => need(ctx.snap.cards[key], `card ${key}`)
const queueOf = (ctx: FakeCtx, p: string): string[] => ctx.snap.queue[p] ?? []
const setQueue = (ctx: FakeCtx, p: string, q: string[]) => ctx.write(`projects/${p}/queue.json`, q)

function freshKey(ctx: FakeCtx, project: string): string {
  const prefix = project.replace(/[^a-z]/g, '').slice(0, 3).toUpperCase() || 'NEW'
  let n = 900 + Object.keys(ctx.snap.cards).length
  while (ctx.snap.cards[`${prefix}-${n}`]) n++
  return `${prefix}-${n}`
}

export const area: DataArea = {
  name: 'cards',
  rules: [{ pattern: /^projects\/[^/]+\/cards\/([^/]+)\.json$/, json: (m, d) => [{ path: ['cards', m[1]], value: d }] }],
  fake: {
    'card.create': ({ project, title, body, effort, jira, risk, hold }, ctx) => {
      const key = freshKey(ctx, project)
      save(ctx, {
        key, project, title, state: hold ? 'held' : 'queued', blocker: 'ready', risk: (risk ?? 'low') as Risk, effort: effort ?? 'medium', jira, deps: [],
        sharedFiles: [], body: body ?? '', checks: [], activity: [{ ts: ctx.now(), who: 'You', text: 'created the card' }],
      })
      setQueue(ctx, project, [...queueOf(ctx, project), key])
    },
    'card.update': ({ key, title, body, effort }, ctx) => {
      const c = card(ctx, key)
      save(ctx, { ...c, title: title ?? c.title, body: body ?? c.body, effort: effort ?? c.effort })
    },
    'card.delete': ({ key }, ctx) => {
      const c = card(ctx, key)
      ctx.remove(`projects/${c.project}/cards/${key}.json`)
      setQueue(ctx, c.project, queueOf(ctx, c.project).filter((k) => k !== key))
    },
    'card.archive': ({ key }, ctx) => save(ctx, { ...card(ctx, key), state: 'archived' }),
    'card.hold': ({ key }, ctx) => save(ctx, { ...card(ctx, key), state: 'held' }),
    'card.release': ({ key }, ctx) => save(ctx, { ...card(ctx, key), state: 'queued' }),
    'card.moveToEnd': ({ key }, ctx) => {
      const c = card(ctx, key)
      setQueue(ctx, c.project, [...queueOf(ctx, c.project).filter((k) => k !== key), key])
    },
    'card.reorder': ({ project, order }, ctx) => setQueue(ctx, project, order),
    'card.sendToMachine': ({ key, machine }, ctx) => {
      need(ctx.snap.machines[machine], `machine ${machine}`)
      const c = card(ctx, key)
      ctx.remove(`projects/${c.project}/cards/${key}.json`)
      setQueue(ctx, c.project, queueOf(ctx, c.project).filter((k) => k !== key))
    },
    'card.stop': ({ key }, ctx) => save(ctx, { ...card(ctx, key), state: 'held' }),
    'card.restore': ({ key }, ctx) => save(ctx, { ...card(ctx, key), state: 'done' }),
  },
  squad: {},
}

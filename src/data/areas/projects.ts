import type { DataArea } from '../source'
import { leadThread, need, postMessage } from './shared'

const COLORS = ['#1084fe', '#ff6700', '#00bca6', '#9159fe', '#e5484d', '#f5a524']
const SHAPES = ['circle', 'blob', 'squircle', 'square']

const patchLead = (ctx: any, id: string, patch: Record<string, unknown>) =>
  ctx.write(`projects/${id}/lead.json`, { ...need(ctx.snap.leads[id], `lead ${id}`), ...patch })

export const area: DataArea = {
  name: 'projects',
  rules: [
    { pattern: /^projects\/([^/]+)\/project\.json$/, json: (m, d) => [{ path: ['projects', m[1]], value: d }] },
    { pattern: /^projects\/([^/]+)\/lead\.json$/, json: (m, d) => [{ path: ['leads', m[1]], value: d }] },
    { pattern: /^projects\/([^/]+)\/queue\.json$/, json: (m, d) => [{ path: ['queue', m[1]], value: d }] },
  ],
  fake: {
    'lead.start': ({ project }, ctx) =>
      patchLead(ctx, project, { state: 'working', status: { icon: 'working', text: 'Working' }, now: 'Starting' }),
    'lead.stop': ({ project }, ctx) =>
      patchLead(ctx, project, { state: 'stopped', status: { icon: 'stopped', text: 'Stopped' }, now: '', lastActive: ctx.now() }),
    'lead.settings': ({ project, model, effort, workers }, ctx) => {
      const lead = need(ctx.snap.leads[project], `lead ${project}`)
      patchLead(ctx, project, {
        model: model ?? lead.model,
        effort: effort ?? lead.effort,
        workers: { ...lead.workers, max: workers ?? lead.workers.max },
      })
    },
    'lead.tell': ({ project, text, thread, attachments }, ctx) => {
      postMessage(ctx, thread ?? leadThread(project), 'owner', text, { attachments: Array.isArray(attachments) ? attachments : [] })
    },
    'project.add': ({ path, name }, ctx) => {
      const id = (name ?? path.split('/').filter(Boolean).pop() ?? 'project').toLowerCase().replace(/[^a-z0-9-]+/g, '-')
      if (ctx.snap.projects[id]) throw new Error(`project ${id} exists`)
      const i = Object.keys(ctx.snap.projects).length
      const model = Object.values(ctx.snap.leads)[0]?.model ?? ''
      ctx.write(`projects/${id}/project.json`, {
        id, name: id, path, archived: false, machine: ctx.snap.machine, order: i,
        mark: { color: COLORS[i % COLORS.length], shape: SHAPES[i % SHAPES.length] },
        plan: { perDay: 0, mainGreen: true },
      })
      ctx.write(`projects/${id}/lead.json`, {
        project: id, model, effort: 'medium', state: 'idle', status: { icon: 'idle', text: 'Idle' }, now: '',
        workers: { running: 0, max: 3 }, sources: [],
      })
      ctx.write(`projects/${id}/queue.json`, [])
    },
    'project.archive': ({ project }, ctx) =>
      ctx.write(`projects/${project}/project.json`, { ...need(ctx.snap.projects[project], `project ${project}`), archived: true }),
    'project.unarchive': ({ project }, ctx) =>
      ctx.write(`projects/${project}/project.json`, { ...need(ctx.snap.projects[project], `project ${project}`), archived: false }),
  },
  squad: {
    'lead.start': async ({ project }, c) => void (await c.squad(['start', project])),
    'lead.stop': async ({ project }, c) => void (await c.squad(['stop', project])),
    'lead.settings': async ({ project, model, effort }, c) => {
      const args = ['model', project]
      if (model) args.push(model)
      if (effort) args.push('--effort', effort)
      await c.squad(args)
    },
    'lead.tell': async ({ project, text }, c) => void (await c.squad(['tell', project, text])),
    'project.archive': async ({ project }, c) => void (await c.squad(['archive', project])),
    'project.unarchive': async ({ project }, c) => void (await c.squad(['unarchive', project])),
  },
}

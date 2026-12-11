import { folderName, projectSlug, type FolderInfo, type MergePolicy, type TaskSource } from '../../shared/contract-projects'
import { fail, type DataArea } from '../source'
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
    { pattern: /^folders\/([^/]+)\.json$/, json: (_m, d) => [{ path: ['folders', d.path], value: d }] },
  ],
  fake: {
    'lead.start': ({ project }, ctx) =>
      patchLead(ctx, project, { state: 'working', status: { icon: 'working', text: 'Working' }, now: 'Starting', since: ctx.now() }),
    'lead.stop': ({ project }, ctx) =>
      patchLead(ctx, project, { state: 'stopped', status: { icon: 'stopped', text: 'Stopped' }, now: '', lastActive: ctx.now() }),
    'lead.settings': ({ project, model, effort, workers, name, tests, merges, rounds, sources }, ctx) => {
      const lead = need(ctx.snap.leads[project], `lead ${project}`)
      const known: TaskSource[] = lead.taskSources ?? (['jira', 'gitlab', 'github'] as const).map((id) => ({ id, detail: 'label ai-squad', on: false }))
      const on = new Set<string>(sources ?? known.filter((t) => t.on).map((t) => t.id))
      patchLead(ctx, project, {
        model: model ?? lead.model,
        effort: effort ?? lead.effort,
        workers: { ...lead.workers, max: workers ?? lead.workers.max },
        name: name ?? lead.name,
        tests: tests ?? lead.tests,
        merges: (merges as MergePolicy | undefined) ?? lead.merges,
        rounds: rounds ?? lead.rounds,
        taskSources: known.map((t): TaskSource => ({ ...t, on: on.has(t.id) })),
      })
    },
    'lead.tell': ({ project, text, thread, attachments }, ctx) => {
      postMessage(ctx, thread ?? leadThread(project), 'owner', text, { attachments: Array.isArray(attachments) ? attachments : [] })
    },
    'project.add': ({ path, name }, ctx) => {
      const id = projectSlug(path, name)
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
    'project.inspect': ({ path }, ctx) => {
      const name = folderName(path)
      const info: FolderInfo = { path, name, branch: 'main', remote: { host: 'GitLab', origin: name }, tests: 'npm test' }
      ctx.write(`folders/${projectSlug(path)}.json`, info)
    },
    'card.setDeps': ({ key, deps }, ctx) => {
      const c = need(ctx.snap.cards[key], `card ${key}`)
      ctx.write(`projects/${c.project}/cards/${key}.json`, { ...c, deps, blocker: deps.length ? c.blocker : 'ready' })
    },
    'project.archive': ({ project }, ctx) =>
      ctx.write(`projects/${project}/project.json`, { ...need(ctx.snap.projects[project], `project ${project}`), archived: true }),
    'project.unarchive': ({ project }, ctx) =>
      ctx.write(`projects/${project}/project.json`, { ...need(ctx.snap.projects[project], `project ${project}`), archived: false }),
  },
  squad: {
    'lead.start': async ({ project }, c) => void (await c.squad(['start', project])),
    'lead.stop': async ({ project }, c) => void (await c.squad(['stop', project])),
    'lead.settings': async ({ project, model, effort, workers, name, tests, merges, rounds, sources }, c) => {
      if ([name, tests, merges, rounds, sources].some((v) => v !== undefined)) {
        return fail('missing-squad-command', 'squad has no command for lead name, tests, merges, review rounds or task sources', 'lead.settings')
      }
      if (!model && !effort && workers === undefined) return
      const args = ['model', project]
      if (model) args.push(model)
      if (effort) args.push('--effort', effort)
      if (workers !== undefined) args.push('--workers', String(workers))
      await c.squad(args)
    },
    'lead.tell': async ({ project, text }, c) => void (await c.squad(['tell', project, text])),
    'project.archive': async ({ project }, c) => void (await c.squad(['archive', project])),
    'project.unarchive': async ({ project }, c) => void (await c.squad(['unarchive', project])),
  },
}

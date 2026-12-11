import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { areas } from '../../src/data/areas'
import type { Snapshot } from '../../src/shared/contract'
import { AppState } from '../../src/data/squad/appstate'
import { Machines } from '../../src/data/squad/machine'
import { realHandlers, type RealCtx } from '../../src/data/squad/commands'
import { buildSnapshot, type Input, type Raw } from '../../src/data/squad/map'
import { makeSquad, type Exec, type ExecOptions } from '../../src/data/squad/runner'
import type { Command } from '../../src/shared/contract'

export const NOW = Date.parse('2026-12-11T12:00:00Z')
const T = '2026-12-11T10:00:00Z'

export const raw = (): Raw => ({
  version: 1,
  machine: { used: 1, max: 6, free: 5 },
  leads: [
    { project: 'app', alive: true, asleep: false, model: 'opus', effort: 'high', workers_running: 1, now: { text: 'reading the queue', at: T }, unread: 1, channel: 'project', since: T },
    { project: 'web', alive: false, asleep: true, channel: 'project' },
    { project: 'team', channel: 'free', name: 'Team room', unread: 0 },
  ],
  asks: [
    { project: 'app', items: [{ id: 'q1', ts: T, project: 'app', card: 'a', question: 'Which STRIPE_TEST_KEY should I use?', options: ['test', 'live'], default: 'test', link: '', status: 'open' }] },
  ],
  projects: [
    {
      project: 'app',
      status: {
        workers: [
          { key: 'a', status: 'running', step: 'tests', started: T, risk: 'medium' },
          { key: 'b', status: 'waits_owner', mr_url: 'https://github.com/o/r/pull/7', risk: 'high' },
          { key: 'c', status: 'waiting', reason: 'after a' },
        ],
      },
      cards: [
        { key: 'a', fields: { title: 'Alpha', effort: 'high', jira: 'APP-1' } },
        { key: 'b', fields: { title: 'Beta' } },
        { key: 'c', fields: { title: 'Gamma', after: 'a, web/a' } },
      ],
      queue: [{ key: 'a', blocker: { kind: 'new', text: '' } }, { key: 'b', blocker: { kind: 'limit', text: 'the usage limit holds it until 14:00' } }, { key: 'c', blocker: { kind: 'new', text: '' } }],
      threads: [
        { id: 't1', card: false, title: 'hello lead', created: '2026-12-10T09:00:00Z', updated: T, unread: 1 },
        { id: 't2', card: false, title: 'VAT questions', created: '2026-12-10T10:00:00Z', updated: T, unread: 0 },
        { id: 'a', card: true, title: 'Alpha', created: T, updated: T, unread: 0 },
      ],
    },
    { project: 'web', status: { workers: [] }, cards: [{ key: 'a', fields: { title: 'Web alpha' } }], queue: [], threads: [] },
    { project: 'team', status: { workers: [] }, cards: [], queue: [], threads: [{ id: 'g1', card: false, title: 'launch', created: T, updated: T, unread: 2 }, { id: 'g2', card: false, title: 'later', created: T, updated: T, unread: 0 }] },
  ],
})

export const input = (): Input => ({
  snapshot: raw(),
  legacy: false,
  queue: [
    { id: 'app:mr-7', project: 'app', kind: 'merge', title: 'Auth fix', detail: 'held', risk: 'high', created_at: T, actions: ['approve', 'reject', 'rework', 'defer'], mr: { number: 7, url: 'https://github.com/o/r/pull/7' }, ci: { status: 'success' } },
    { id: 'app:orphan-c', project: 'app', kind: 'stuck', title: 'c lost its worker', detail: '', risk: null, created_at: T, actions: ['restart', 'cancel'] },
  ],
  archivedProjects: [{ id: 'old', at: '2026-11-01', free: false }, { id: 'oldroom', at: '2026-11-02', free: true }],
  cardLists: new Map([
    ['app', [
      { key: 'a', archived: false, fields: { title: 'Alpha', effort: 'high', jira: 'APP-1', touches: 'src/a.ts, src/b.ts', evidence: 'unit tests green' }, body: 'Do alpha.\n' },
      { key: 'b', archived: false, fields: { title: 'Beta' }, body: '' },
      { key: 'c', archived: false, fields: { title: 'Gamma', after: 'a, web/a' }, body: '' },
      { key: 'z', archived: true, fields: { title: 'Zed' }, body: '' },
    ]],
    ['web', [{ key: 'a', archived: false, fields: { title: 'Web alpha' }, body: '' }]],
  ]),
  reviews: new Map([
    ['app/b', { key: 'b', mr: 'https://github.com/o/r/pull/7', description: 'Fix.\n![before](https://i/a.png)\n![after](https://i/b.png)', comments: [{ id: 'r1', author: 'rev', body: 'rename', path: 'src/a.rs', line: 4, at: T, resolved: false }], images: [], rounds: 1, max_rounds: 2 }],
  ]),
  cardEvents: new Map([['app/a', [{ n: 1, ts: T, actor: 'worker-a', type: 'summary', text: 'tests started' }, { n: 2, ts: T, actor: 'owner', type: 'message', text: 'go' }]]]),
  threadEvents: new Map([
    ['app/t1', [
      { n: 1, ts: '2026-12-10T09:00:00Z', actor: 'owner', type: 'message', thread: 't1', text: 'hello lead' },
      { n: 2, ts: '2026-12-10T09:01:00Z', actor: 'lead-app', type: 'message', thread: 't1', text: 'Working on a and c', attachments: [{ name: 'shot.png', path: '.claude/squad/app/threads/t1/shot.png', bytes: 2048 }] },
      { n: 3, ts: '2026-12-10T09:02:00Z', actor: 'lead-app', type: 'reaction', thread: 't1', text: '' },
    ]],
    ['app/t2', [{ n: 1, ts: T, actor: 'owner', type: 'message', thread: 't2', text: 'VAT?' }]],
    ['team/g1', [{ n: 1, ts: '2026-12-11T08:00:00Z', actor: 'owner', type: 'message', thread: 'g1', text: '@app status?' }]],
    ['team/g2', [{ n: 1, ts: '2026-12-11T09:00:00Z', actor: 'lead-app', type: 'message', thread: 'g2', text: 'fine' }]],
  ]),
  tellLines: new Map([['app', [{ id: '20261211T100000-1.md', ts: '2026-12-10T09:30:00Z', text: 'keep going' }]]]),
  channels: new Map([['team', { responder: 'app', members: ['owner', 'lead-app', 'lead-web'] }]]),
  models: new Map([['app', { model: 'opus', workers: 3 }]]),
  configs: new Map([['app', { sources: [{ name: 'cards', kind: 'cards' }, { name: 'jira-app', kind: 'jira' }] }]]),
  turns: [{ id: 't1', ts: '2026-12-11T09:00:00Z', question: 'What blocks Friday?', answer: 'Beta waits for review.', drafts: ['d1', 'd2', 'd3'] }, { id: 't2', ts: '2026-12-11T11:00:00Z', question: 'again?', answer: 'same', drafts: [] }],
  drafts: new Map([
    ['d1', { id: 'd1', project: 'app', text: 'Ship beta', created_at: T, status: 'draft' }],
    ['d2', { id: 'd2', project: 'web', text: 'Done', created_at: T, status: 'sent', sent_at: '2026-12-11T09:05:00Z' }],
    ['d3', { id: 'd3', project: 'app', text: 'skip', created_at: T, status: 'draft' }],
  ]),
  app: { discardedDrafts: ['d3'], editedDrafts: [], chiefStarts: [{ id: 'chief-2', ts: '2026-12-11T10:30:00Z' }], proposals: {}, settings: {} },
  now: NOW,
})

export const build = (): { snap: Snapshot; refs: ReturnType<typeof buildSnapshot>['refs'] } => buildSnapshot(input(), '/root')

export interface Call {
  file: string
  args: string[]
  opts: ExecOptions
}

export interface Stub {
  squad: Call[]
  other: Call[]
  opened: { file: string; mode: string }[]
  ctx: RealCtx
  dir: string
  run(cmd: Command): Promise<void>
}

export const BASE_ENV: NodeJS.ProcessEnv = { PATH: '/usr/bin', HOME: '/h', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CODE_ENTRYPOINT: 'cli', SQUAD_ROLE: 'lead' }

export function stub(reply: (args: string[]) => string = () => '{}', remote = false): Stub {
  const squad: Call[] = []
  const other: Call[] = []
  const opened: { file: string; mode: string }[] = []
  const exec: Exec = async (file, args, opts) => {
    if (file === 'squad') {
      squad.push({ file, args, opts })
      return { stdout: reply(args), stderr: '' }
    }
    other.push({ file, args, opts })
    return { stdout: '', stderr: '' }
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagship-unit-'))
  const { snap, refs } = build()
  let n = 0
  const app = new AppState(dir)
  const machines = new Machines(app, dir, path.join(dir, 'owner-machine.yaml'))
  const ctx: RealCtx = {
    snap,
    refs,
    squad: makeSquad('squad', '/root', exec, BASE_ENV, () => remote),
    exec,
    remote: () => remote,
    root: '/root',
    userData: dir,
    app,
    switchMachine: async (change) => change(machines),
    host: { open: async (file, mode) => void opened.push({ file, mode }) },
    setFolder: (key, info) => void (snap.folders[key] = info),
    setLive: (p, value) => {
      let at: any = snap
      for (const k of p.slice(0, -1)) at = at[k]
      at[p[p.length - 1]] = value
    },
    requestId: () => `flagship-test-${++n}`,
    now: () => '2026-12-11T12:00:00.000Z',
  }
  const handlers = realHandlers(areas)
  const run = async (cmd: Command) => {
    const h = handlers.get(cmd.name)
    if (!h) throw Object.assign(new Error('no handler'), { code: 'missing-squad-command' })
    await h(cmd.args, ctx)
  }
  return { squad, other, opened, ctx, dir, run }
}

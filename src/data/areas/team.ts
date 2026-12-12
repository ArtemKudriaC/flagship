import type { Card } from '../../shared/contract'
import { initials, mrAfter, UNASSIGNED, type MrAction, type TeamIssue, type TeamMr } from '../../shared/contract-team'
import type { DataArea, FakeCtx } from '../source'
import { need } from './shared'
import { team } from './team/service'

const me = (ctx: FakeCtx) => Object.values(ctx.snap.settings.team).find((m) => m.role === 'Owner')?.name ?? 'Me'

const issue = (ctx: FakeCtx, key: string) => need(ctx.snap.jira[key], `issue ${key}`) as TeamIssue
const saveIssue = (ctx: FakeCtx, key: string, patch: Partial<TeamIssue>) => ctx.write(`team/jira/${key}.json`, { ...issue(ctx, key), ...patch })
const mr = (ctx: FakeCtx, id: string) => need(ctx.snap.mrs[id], `merge request ${id}`) as TeamMr
const saveMr = (ctx: FakeCtx, id: string, patch: Partial<TeamMr>) => ctx.write(`team/mrs/${id}.json`, { ...mr(ctx, id), ...patch })
const note = (ctx: FakeCtx, text: string) => ({ id: ctx.uid('c'), author: me(ctx), ts: ctx.now(), text })

const act = (action: MrAction) => (a: { id: string; text?: string }, ctx: FakeCtx) => {
  const m = mr(ctx, a.id)
  const comments = action === 'requestChanges' && a.text ? [...m.comments, note(ctx, a.text)] : m.comments
  saveMr(ctx, a.id, { ...mrAfter(action), comments })
}

function sendToWork(ctx: FakeCtx, key: string, project: string | undefined) {
  const i = issue(ctx, key)
  const p = project || i.project
  need(ctx.snap.projects[p], `project ${p}`)
  if (!ctx.snap.cards[key]) {
    const card: Card = {
      key, project: p, title: i.title, state: 'queued', blocker: 'ready', risk: 'low', effort: 'medium', jira: key, deps: [],
      sharedFiles: [], body: i.description, checks: [], activity: [{ ts: ctx.now(), who: 'You', text: 'sent the issue to work' }],
    }
    ctx.write(`projects/${p}/cards/${key}.json`, card)
    ctx.write(`projects/${p}/queue.json`, [...(ctx.snap.queue[p] ?? []), key])
  }
  saveIssue(ctx, key, { sentToWork: true, status: i.status === 'To do' ? 'In progress' : i.status })
}

export const area: DataArea = {
  name: 'team',
  rules: [
    { pattern: /^team\/jira\/([^/]+)\.json$/, json: (m, d) => [{ path: ['jira', m[1]], value: d }] },
    { pattern: /^team\/mrs\/([^/]+)\.json$/, json: (m, d) => [{ path: ['mrs', m[1]], value: d }] },
  ],
  fake: {
    'jira.take': ({ key }, ctx) => saveIssue(ctx, key, { takenBy: initials(me(ctx)), assignee: me(ctx), mine: true }),
    'jira.assign': ({ key, assignee }, ctx) => saveIssue(ctx, key, { assignee, mine: assignee === me(ctx) }),
    'jira.priority': ({ key, priority }, ctx) => saveIssue(ctx, key, { priority }),
    'jira.sendToWork': ({ key, project }, ctx) => sendToWork(ctx, key, project),
    'jira.comment': ({ key, text }, ctx) => saveIssue(ctx, key, { comments: [...issue(ctx, key).comments, note(ctx, text)] }),
    'jira.transition': ({ key, status }, ctx) => saveIssue(ctx, key, { status }),
    'jira.open': ({ key }, ctx) => {
      if (ctx.snap.jira[key]) return
      const outside = ctx.read(`team/jira-outside/${key}.json`)
      if (!outside) need(undefined, `issue ${key}`)
      ctx.write(`team/jira/${key}.json`, outside)
    },
    'mr.approve': act('approve'),
    'mr.requestChanges': act('requestChanges'),
    'mr.merge': act('merge'),
    'mr.comment': ({ id, text }, ctx) => saveMr(ctx, id, { comments: [...mr(ctx, id).comments, note(ctx, text)] }),
  },
  squad: {
    'jira.take': ({ key }) => team.jiraDo((c) => c.assign(key, 'me')),
    'jira.assign': ({ key, assignee }) => team.jiraDo((c) => c.assign(key, assignee === UNASSIGNED ? 'none' : assignee)),
    'jira.priority': ({ key, priority }) => team.jiraDo((c) => c.priority(key, priority)),
    'jira.comment': ({ key, text }) => team.jiraDo((c) => c.comment(key, text)),
    'jira.transition': ({ key, status }) => team.jiraDo((c) => c.transition(key, status)),
    'jira.open': async ({ key }) => void (await team.openIssue(key)),
    'mr.approve': ({ id }) => team.mrDo(id, 'approve'),
    'mr.requestChanges': ({ id, text }) => team.mrDo(id, 'requestChanges', text),
    'mr.merge': ({ id }) => team.mrDo(id, 'merge'),
    'mr.comment': ({ id, text }) => team.mrDo(id, 'comment', text),
  },
  live: (api) => team.start(api),
}

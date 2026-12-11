import type { DataArea, FakeCtx } from '../source'
import { need } from './shared'

const issue = (ctx: FakeCtx, key: string) => need(ctx.snap.jira[key], `issue ${key}`)
const saveIssue = (ctx: FakeCtx, key: string, patch: Record<string, unknown>) =>
  ctx.write(`team/jira/${key}.json`, { ...issue(ctx, key), ...patch })
const mr = (ctx: FakeCtx, id: string) => need(ctx.snap.mrs[id], `merge request ${id}`)
const saveMr = (ctx: FakeCtx, id: string, patch: Record<string, unknown>) =>
  ctx.write(`team/mrs/${id}.json`, { ...mr(ctx, id), ...patch })

export const area: DataArea = {
  name: 'team',
  rules: [
    { pattern: /^team\/jira\/([^/]+)\.json$/, json: (m, d) => [{ path: ['jira', m[1]], value: d }] },
    { pattern: /^team\/mrs\/([^/]+)\.json$/, json: (m, d) => [{ path: ['mrs', m[1]], value: d }] },
  ],
  fake: {
    'jira.take': ({ key }, ctx) => saveIssue(ctx, key, { takenBy: 'AK', assignee: 'Artem K.' }),
    'jira.sendToWork': ({ key }, ctx) => saveIssue(ctx, key, { sentToWork: true, status: 'In progress' }),
    'jira.comment': ({ key, text }, ctx) =>
      saveIssue(ctx, key, { comments: [...issue(ctx, key).comments, { id: ctx.uid('c'), author: 'Artem K.', ts: ctx.now(), text }] }),
    'jira.transition': ({ key, status }, ctx) => saveIssue(ctx, key, { status }),
    'mr.approve': ({ id }, ctx) => saveMr(ctx, id, { review: 'approved' }),
    'mr.requestChanges': ({ id, text }, ctx) =>
      saveMr(ctx, id, {
        review: 'changes',
        comments: text ? [...mr(ctx, id).comments, { id: ctx.uid('c'), author: 'Artem K.', ts: ctx.now(), text }] : mr(ctx, id).comments,
      }),
    'mr.merge': ({ id }, ctx) => saveMr(ctx, id, { state: 'merged' }),
    'mr.comment': ({ id, text }, ctx) =>
      saveMr(ctx, id, { comments: [...mr(ctx, id).comments, { id: ctx.uid('c'), author: 'Artem K.', ts: ctx.now(), text }] }),
  },
  squad: {},
}

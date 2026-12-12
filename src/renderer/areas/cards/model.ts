import type { Card, CardState } from '../../../shared/contract'
import { cap, plural } from '../../ui/util'

export type ColumnId = 'queued' | 'running' | 'checks' | 'waiting' | 'review' | 'done'

export const COLUMNS: { id: ColumnId; name: string }[] = [
  { id: 'queued', name: 'Queued' },
  { id: 'running', name: 'Running' },
  { id: 'checks', name: 'Checks' },
  { id: 'waiting', name: 'Waits for you' },
  { id: 'review', name: 'In review' },
  { id: 'done', name: 'Done today' },
]

const COLUMN_OF: Record<CardState, ColumnId | null> = {
  queued: 'queued', held: 'queued', running: 'running', checks: 'checks', failed: 'checks', waiting: 'waiting', review: 'review', done: 'done', archived: null,
}

export const DATES = [
  { id: 'today', label: 'Today', days: 1 },
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
]

export const STATE_LABEL: Record<CardState, string> = {
  queued: 'Queued', running: 'Running', checks: 'Checks', waiting: 'Waits for you', review: 'In review', done: 'Merged', failed: 'Failed', held: 'Held', archived: 'Archived',
}

export const SUGGESTED_WORKERS = 10

export interface Filters {
  project?: string
  q: string
  show?: 'waiting' | 'done'
  done: boolean
  date: string
}

export function parseFilters(query: Record<string, string>): Filters {
  return {
    project: query.project || undefined,
    q: query.q ?? '',
    show: query.show === 'waiting' || query.show === 'done' ? query.show : undefined,
    done: query.done === '1',
    date: DATES.some((d) => d.id === query.date) ? query.date : '7d',
  }
}

export interface BoardColumn { id: ColumnId; name: string; cards: Card[] }

export function buildBoard(cards: Record<string, Card>, order: Record<string, string[]>, f: Filters): BoardColumn[] {
  const all = Object.values(cards)
  let newest = 0
  for (const c of all) if (c.doneAt) newest = Math.max(newest, Date.parse(c.doneAt) || 0)
  const span = (DATES.find((d) => d.id === f.date)?.days ?? 7) * 86400000
  const q = f.q.trim().toLowerCase()
  const pos = new Map<string, number>()
  for (const k of Object.values(order).flat()) pos.set(k, pos.size)
  const by = new Map<ColumnId, Card[]>(COLUMNS.map((c) => [c.id, []]))
  for (const c of all) {
    const mine = f.show === 'waiting' && c.state === 'failed'
    const col = mine ? 'waiting' : COLUMN_OF[c.state]
    if (!col) continue
    if (f.project && c.project !== f.project) continue
    if (q && !c.title.toLowerCase().includes(q) && !c.key.toLowerCase().includes(q)) continue
    const needed = c.state !== 'done' && (!!c.detail?.needsYou || !!c.mr || c.state === 'failed')
    if (!needed && !mine && (col === 'done' || c.state === 'held') && c.doneAt && newest - (Date.parse(c.doneAt) || 0) >= span) continue
    by.get(col)!.push(c)
  }
  by.get('queued')!.sort((a, b) => (pos.get(a.key) ?? 1e9) - (pos.get(b.key) ?? 1e9))
  const wanted = f.show === 'waiting' ? ['waiting'] : f.show === 'done' ? ['done'] : COLUMNS.map((c) => c.id).filter((id) => id !== 'done' || f.done)
  return COLUMNS.filter((c) => wanted.includes(c.id)).map((c) => ({ ...c, cards: by.get(c.id)! }))
}

export interface Counts { open: number; waiting: number; done: number; archived: number; byProject: Record<string, number> }

export function countCards(cards: Record<string, Card>): Counts {
  const n: Counts = { open: 0, waiting: 0, done: 0, archived: 0, byProject: {} }
  for (const c of Object.values(cards)) {
    if (c.state === 'archived') n.archived++
    else if (c.state === 'done') n.done++
    else {
      n.open++
      n.byProject[c.project] = (n.byProject[c.project] ?? 0) + 1
      if (c.state === 'waiting' || c.state === 'failed') n.waiting++
    }
  }
  return n
}

export function boardCard(c: Card): Card {
  if (c.state === 'review') return { ...c, worker: c.mr }
  if (c.state === 'done') return { ...c, age: c.mr }
  return c
}

export function ownerLabel(id: ColumnId, running: number, maxWorkers: number): string {
  if (id === 'queued') return 'Lead'
  if (id === 'running') return `Workers ${running} of ${maxWorkers}`
  if (id === 'checks') return 'Checks'
  if (id === 'waiting') return 'You'
  if (id === 'review') return 'Reviewers'
  return 'GitLab'
}

export function firstInLine(card: Card, order: string[] | undefined, cards: Record<string, Card>): boolean {
  return (order ?? []).find((k) => cards[k]?.state === 'queued') === card.key
}

export function badgeText(card: Card, first: boolean): string {
  if (card.state === 'running') return `${card.worker ?? 'A worker'} is working`
  if (card.state === 'queued') return first ? 'First in line' : 'Not first in line'
  if (card.state === 'review') {
    const open = card.review?.comments.some((c) => !c.resolved)
    return open ? 'Lead fixing comments' : `Waiting for ${card.review?.reviewer ?? 'the reviewer'}`
  }
  if (card.state === 'failed') return card.detail?.failure ? `Stopped after ${plural(card.detail.failure.runs, 'run', 'runs')}` : 'Stopped'
  return STATE_LABEL[card.state]
}

export function checkSummary(card: Card): { met: number; total: number } {
  return { met: card.checks.filter((c) => c.state === 'met').length, total: card.checks.length }
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
}

export const riskLabel = (c: Card): string => `${cap(c.risk)} risk`

export function jiraUrl(account: string | undefined, key: string): string {
  return `https://${account ?? 'jira.invalid'}/browse/${key}`
}

const UNMET: Record<string, string> = {
  change: 'the worker changed no file',
  test: 'the tests failed',
  verify: 'the app check failed',
  adversarial: 'the review found a problem',
  'gate:check': 'a required check failed',
  'gate:diff': 'the change weakened a check',
}

export function waitReason(c: Card): string | null {
  if (c.state !== 'failed' && !c.detail?.needsYou) return null
  const note = c.note?.trim()
  if (c.detail?.held?.kind === 'question') return 'The lead asked you something'
  if (!note) return c.state === 'failed' ? 'The run failed. Retry it or delete the card' : null
  const unmet = note.match(/^verdict unmet:\s*(.+)$/i)
  if (unmet) {
    const why = unmet[1].split(/,\s*/).map((n) => UNMET[n.trim()] ?? n.trim()).join('; ')
    return `Not done: ${why}. Open the card, then retry or delete it`
  }
  return note
}

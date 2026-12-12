import type { JiraIssue, MergeRequest } from './contract'

export const JIRA_STATUSES = ['To do', 'In progress', 'In review', 'Done'] as const
export const JIRA_PRIORITIES = ['Highest', 'High', 'Medium', 'Low', 'Lowest'] as const
export const UNASSIGNED = 'Unassigned'

export interface JiraRef {
  key: string
  title: string
  status: string
  type?: string
  done?: boolean
}

export interface JiraLinkGroup {
  relation: string
  issues: JiraRef[]
}

export interface JiraFile {
  id: string
  name: string
  mime: string
  size: number
}

export interface TeamIssue extends JiraIssue {
  rank?: number
  sprint?: string
  reporter?: string
  mine?: boolean
  url?: string
  type?: string
  labels?: string[]
  components?: string[]
  versions?: string[]
  parent?: JiraRef
  subtasks?: JiraRef[]
  links?: JiraLinkGroup[]
  blockedBy?: string[]
  estimate?: string
  due?: string
  created?: string
  updated?: string
  files?: JiraFile[]
  detail?: boolean
}

export const JIRA_KEY = /^[A-Z][A-Z0-9_]{0,30}-\d{1,9}$/
export const JIRA_FILE_ID = /^\d{1,18}$/

export function typeMark(type: string): string {
  if (/sub-?task/i.test(type)) return 'ST'
  return (type.trim()[0] ?? '?').toUpperCase()
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export interface MrCheck {
  name: string
  state: 'passed' | 'running' | 'failed'
  detail?: string
  url?: string
}

export interface MrFile {
  path: string
  added: number
  removed: number
  lines?: { sign: ' ' | '+' | '-'; text: string }[]
}

export interface TeamMr extends MergeRequest {
  project: string
  number: number
  forge: 'github' | 'gitlab'
  branch: string
  base: string
  waits?: 'review' | 'approve'
  label: string
  checks: MrCheck[]
  files: MrFile[]
  mine?: boolean
  url?: string
}

export type MrAction = 'approve' | 'requestChanges' | 'merge'

export function mrAfter(action: MrAction): Partial<TeamMr> {
  if (action === 'approve') return { review: 'approved', waits: undefined, label: 'approved' }
  if (action === 'requestChanges') return { review: 'changes', waits: undefined, label: 'changes asked' }
  return { state: 'merged', waits: undefined, label: 'merged' }
}

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\s.]/gu, '').split(/[\s.]+/).filter(Boolean)
  if (!parts.length) return ''
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase()
}

export function commentTime(ts: string, now = new Date()): string {
  if (!/^\d{4}-\d\d-\d\dT/.test(ts)) return ts
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ts
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return hm
  return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${hm}`
}

export function jiraStatusOf(name: string, category: string): (typeof JIRA_STATUSES)[number] {
  if (/review/i.test(name)) return 'In review'
  if (category === 'done') return 'Done'
  if (category === 'new') return 'To do'
  return 'In progress'
}

export function keyPrefix(key: string): string {
  return key.split('-')[0]
}

import { useMemo } from 'react'
import type { Member } from '../../../shared/contract'
import { JIRA_STATUSES, UNASSIGNED, type TeamIssue, type TeamMr } from '../../../shared/contract-team'
import { useStore } from '../../store'

export type Filter = 'mine' | 'team' | 'unassigned'

export const ownerOf = (team: Record<string, Member>): Member | undefined => Object.values(team).find((m) => m.role === 'Owner')

export function useOwner(): string {
  return useStore((s) => ownerOf(s.snap.settings.team)?.name ?? '')
}

export const isMine = (i: TeamIssue, owner: string): boolean => i.mine ?? (!!owner && i.assignee === owner)

export const prefixOf = (key: string): string => key.split('-')[0]

const matches = (q: string, ...fields: string[]): boolean => !q || fields.some((f) => f.toLowerCase().includes(q))

export function useIssues(filter: Filter, search: string, project = ''): Record<string, TeamIssue[]> {
  const jira = useStore((s) => s.snap.jira) as Record<string, TeamIssue>
  const owner = useOwner()
  return useMemo(() => {
    const q = search.trim().toLowerCase()
    const out: Record<string, TeamIssue[]> = Object.fromEntries(JIRA_STATUSES.map((s) => [s, []]))
    const all = Object.values(jira).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.key.localeCompare(b.key))
    for (const i of all) {
      if (project && prefixOf(i.key) !== project) continue
      if (filter === 'mine' && !isMine(i, owner)) continue
      if (filter === 'unassigned' && i.assignee !== UNASSIGNED) continue
      if (!matches(q, i.key, i.title, i.assignee)) continue
      ;(out[i.status] ?? (out[i.status] = [])).push(i)
    }
    return out
  }, [jira, filter, search, owner, project])
}

export function useMrs(project: string, search: string): { waits: TeamMr[]; others: TeamMr[]; all: TeamMr[] } {
  const mrs = useStore((s) => s.snap.mrs) as Record<string, TeamMr>
  return useMemo(() => {
    const q = search.trim().toLowerCase()
    const all = Object.values(mrs)
      .filter((m) => m.state !== 'closed' && (!project || m.project === project) && matches(q, String(m.number), m.title, m.author, m.project))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return { waits: all.filter((m) => m.waits), others: all.filter((m) => !m.waits), all }
  }, [mrs, project, search])
}


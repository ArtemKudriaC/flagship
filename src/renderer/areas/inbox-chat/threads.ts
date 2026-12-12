import { useMemo } from 'react'
import type { Message, Thread } from '../../../shared/contract'
import type { MessageX } from '../../../shared/contract-inbox'
import { useStore } from '../../store'

export interface ThreadGroups {
  leads: Thread[]
  groups: Thread[]
  topics: Thread[]
  archived: number
}

export function useThreadGroups(): ThreadGroups {
  const threads = useStore((s) => s.snap.threads)
  const projects = useStore((s) => s.snap.projects)
  return useMemo(() => {
    const order = (t: Thread) => projects[t.project ?? '']?.order ?? 99
    const all = Object.values(threads)
    const live = all.filter((t) => !t.archived && !(t.kind === 'lead' && projects[t.project ?? '']?.archived))
    const sorted = live.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || order(a) - order(b))
    return {
      leads: sorted.filter((t) => t.kind === 'lead'),
      groups: sorted.filter((t) => t.kind === 'group'),
      topics: sorted.filter((t) => t.kind === 'topic'),
      archived: all.filter((t) => t.archived).length,
    }
  }, [threads, projects])
}

const PENDING_SLACK_MS = 5000

export function mergeMessages(messages: Record<string, Message> | undefined): MessageX[] {
  const all = (Object.values(messages ?? {}) as (MessageX | null)[]).filter((m): m is MessageX => !!m)
  const real = all.filter((m) => !m.id.startsWith('pending-'))
  const pending = all.filter((m) => m.id.startsWith('pending-') && !real.some((r) => r.author === 'owner' && r.text === m.text && Date.parse(r.ts) >= Date.parse(m.ts) - PENDING_SLACK_MS))
  return [...real, ...pending].sort((a, b) => a.n - b.n || a.ts.localeCompare(b.ts))
}

export const lastN = (messages: Record<string, Message> | undefined): number => Object.values(messages ?? {}).reduce((n, m) => (m ? Math.max(n, m.n) : n), 0)

export const leadName = (project: string): string => `${project} lead`

export const mentionTarget = (text: string, fallback?: string): string | undefined => {
  const m = text.match(/@(all\b|([\w-]+) lead\b)/)
  if (!m) return fallback
  return m[1] === 'all' ? 'all' : m[2]
}

export function responders(thread: Thread, list: readonly MessageX[]): string[] {
  if (thread.kind === 'lead' || thread.kind === 'topic') return thread.project ? [thread.project] : []
  if (thread.kind !== 'group') return []
  const asked = [...list].reverse().find((m) => m.author === 'owner')
  const to = mentionTarget(asked?.text ?? '', thread.defaultResponder ?? thread.members[0])
  return to === 'all' ? thread.members : to ? [to] : []
}

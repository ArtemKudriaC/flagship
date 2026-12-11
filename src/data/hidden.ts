import type { Snapshot, SettingsProject } from '../shared/contract'

export function settingsProjects(snap: Snapshot): Record<string, SettingsProject> {
  const hidden = new Set(snap.settings.hiddenProjects ?? [])
  const list = Object.values(snap.projects)
    .filter((p) => !p.archived)
    .sort((a, b) => a.order - b.order)
  return Object.fromEntries(
    list.map((p) => [p.id, { id: p.id, name: p.name, mark: p.mark, state: snap.leads[p.id]?.status.text ?? '', order: p.order, hidden: hidden.has(p.id) }]),
  )
}

const without = <T>(map: Record<string, T>, drop: (key: string, value: T) => boolean): Record<string, T> =>
  Object.fromEntries(Object.entries(map).filter(([k, v]) => !drop(k, v)))

export function hideProjects(snap: Snapshot): Snapshot {
  const hidden = new Set(snap.settings.hiddenProjects ?? [])
  const settings = { ...snap.settings, projects: settingsProjects(snap) }
  if (hidden.size === 0) return { ...snap, settings }
  const gone = new Set(Object.values(snap.threads).filter((t) => t.project !== undefined && hidden.has(t.project)).map((t) => t.id))
  return {
    ...snap,
    settings,
    projects: without(snap.projects, (id) => hidden.has(id)),
    leads: without(snap.leads, (id) => hidden.has(id)),
    cards: without(snap.cards, (_k, c) => hidden.has(c.project)),
    queue: without(snap.queue, (id) => hidden.has(id)),
    asks: without(snap.asks, (_k, a) => hidden.has(a.project)),
    threads: Object.fromEntries(
      Object.entries(snap.threads)
        .filter(([id]) => !gone.has(id))
        .map(([id, t]) => [id, t.members.some((m) => hidden.has(m)) ? { ...t, members: t.members.filter((m) => !hidden.has(m)) } : t]),
    ),
    messages: without(snap.messages, (id) => gone.has(id)),
  }
}

import type { Attachment, ChiefMessage, Snapshot } from '../../../shared/contract'
import { applyOps, dispatch, set, useStore } from '../../store'

export const sortedMessages = (messages: Record<string, ChiefMessage> | undefined): ChiefMessage[] =>
  Object.values(messages ?? {}).sort((a, b) => a.n - b.n)

export function sendToChief(conversation: string | undefined, text: string, extra: { model?: string; effort?: string; attachments?: Attachment[] } = {}): string {
  const conv = conversation ?? `chief-${Date.now().toString(36)}`
  const id = `o${Date.now().toString(36)}`
  const args: Record<string, unknown> = { conversation: conv, id, text }
  if (extra.model) args.model = extra.model
  if (extra.effort) args.effort = extra.effort
  if (extra.attachments?.length) args.attachments = extra.attachments
  const sent = dispatch('chief.send', args, (snap: Snapshot) => {
    const now = new Date().toISOString()
    const n = Object.keys(snap.chief[conv]?.messages ?? {}).length + 1
    return [
      set(['chief', conv, 'id'], conv),
      set(['chief', conv, 'title'], snap.chief[conv]?.title ?? text.slice(0, 40)),
      set(['chief', conv, 'updatedAt'], now),
      set(['chief', conv, 'messages', id], { id, n, ts: now, author: 'owner', text, steps: [], actions: [] } satisfies ChiefMessage),
    ]
  })
  void sent.then((ok) => {
    if (!ok) return
    const list = Object.values(useStore.getState().snap.chief[conv]?.messages ?? {})
    if (list.some((m) => m.id !== id && m.author === 'owner' && m.text === text)) useStore.setState((st) => ({ snap: applyOps(st.snap, [set(['chief', conv, 'messages', id], undefined)]) }))
  })
  return conv
}

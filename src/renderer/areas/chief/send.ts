import type { Attachment, ChiefMessage, Snapshot } from '../../../shared/contract'
import { dispatch, set } from '../../store'

export const sortedMessages = (messages: Record<string, ChiefMessage> | undefined): ChiefMessage[] =>
  Object.values(messages ?? {}).sort((a, b) => a.n - b.n)

export function sendToChief(conversation: string | undefined, text: string, extra: { model?: string; effort?: string; attachments?: Attachment[] } = {}): string {
  const conv = conversation ?? `chief-${Date.now().toString(36)}`
  const id = `o${Date.now().toString(36)}`
  const args: Record<string, unknown> = { conversation: conv, id, text }
  if (extra.model) args.model = extra.model
  if (extra.effort) args.effort = extra.effort
  if (extra.attachments?.length) args.attachments = extra.attachments
  void dispatch('chief.send', args, (snap: Snapshot) => {
    const now = new Date().toISOString()
    const n = Object.keys(snap.chief[conv]?.messages ?? {}).length + 1
    return [
      set(['chief', conv, 'id'], conv),
      set(['chief', conv, 'title'], snap.chief[conv]?.title ?? text.slice(0, 40)),
      set(['chief', conv, 'updatedAt'], now),
      set(['chief', conv, 'messages', id], { id, n, ts: now, author: 'owner', text, steps: [], actions: [] } satisfies ChiefMessage),
    ]
  })
  return conv
}

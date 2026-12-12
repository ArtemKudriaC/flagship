import type { Command, CommandError } from '../shared/contract'

const ALLOWED = (name: string): boolean => name.startsWith('test.') || name === 'voice.transcribe' || name === 'limits.refresh' || name === 'chief.loadSettings' || name === 'jira.open' || name === 'jira.attachment' || name === 'attachment.preview' || name === 'lead.live'

export function readOnlyError(cmd: Command, on: boolean): CommandError | null {
  if (!on || ALLOWED(cmd.name)) return null
  return { code: 'read-only', message: 'Read-only mode: nothing is sent to squad', command: cmd.name }
}

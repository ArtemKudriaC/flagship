import type { DataArea } from '../source'
import { area as cards } from './cards'
import { area as chief } from './chief'
import { area as inboxChat } from './inbox-chat'
import { area as projects } from './projects'
import { area as rest } from './rest'
import { area as team } from './team'

export const areas: DataArea[] = [projects, cards, inboxChat, team, chief, rest]

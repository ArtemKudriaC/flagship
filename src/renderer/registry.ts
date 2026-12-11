import type { AreaModule, RouteDef } from './areas/types'
import { area as cards } from './areas/cards'
import { area as chief } from './areas/chief'
import { area as inboxChat } from './areas/inbox-chat'
import { area as projects } from './areas/projects'
import { area as rest } from './areas/rest'
import { area as team } from './areas/team'

export const areas: AreaModule[] = [projects, cards, inboxChat, team, chief, rest]

export const routes: RouteDef[] = areas.flatMap((a) => a.routes)
export const overlays = Object.assign({}, ...areas.map((a) => a.overlays)) as AreaModule['overlays']
export const modals = Object.assign({}, ...areas.map((a) => a.modals)) as AreaModule['modals']

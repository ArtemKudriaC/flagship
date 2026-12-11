import { Placeholder } from '../../shell/Placeholder'
import type { AreaModule } from '../types'
import './inbox-chat.css'

export const area: AreaModule = {
  name: 'inbox-chat',
  routes: [
    { path: '/inbox', render: () => <Placeholder title="Inbox" boards="Inbox, InboxEmpty, InboxQuestion, InboxSecret" /> },
    { path: '/chat', render: () => <Placeholder title="Chat" boards="Chat, ChatAttach, ChatGroup, NewGroup" /> },
    { path: '/chat/:id', render: () => <Placeholder title="Chat" boards="Chat, ChatAttach, ChatGroup" /> },
  ],
  overlays: {},
  modals: {},
}

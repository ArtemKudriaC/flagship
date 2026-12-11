import type { AreaModule } from '../types'
import { ChatScreen } from './ChatScreen'
import { InboxScreen } from './InboxScreen'
import { NewGroupModal } from './NewGroupModal'
import './inbox-chat.css'

export const area: AreaModule = {
  name: 'inbox-chat',
  routes: [
    { path: '/inbox', render: () => <InboxScreen /> },
    { path: '/chat', render: () => <ChatScreen /> },
    { path: '/chat/:id', render: ({ params }) => <ChatScreen id={params.id} /> },
  ],
  overlays: {},
  modals: { newgroup: () => <NewGroupModal /> },
}

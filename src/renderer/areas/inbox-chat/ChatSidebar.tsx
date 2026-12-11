import { useEffect, useRef, useState } from 'react'
import type { Thread } from '../../../shared/contract'
import { href, navigate, setQuery, useRoute } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Icon, Menu, ProjectMark, markState, type MenuItem } from '../../ui'
import { useThreadGroups } from './threads'

function RenameField({ thread, onDone }: { thread: Thread; onDone: () => void }) {
  const [text, setText] = useState(thread.title)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.select(), [])
  const commit = () => {
    const title = text.trim()
    onDone()
    if (title && title !== thread.title) void dispatch('thread.rename', { id: thread.id, title }, () => [set(['threads', thread.id, 'title'], title)])
  }
  return (
    <span className="ic-trow__link">
      <span className="ic-hash">#</span>
      <input
        ref={ref}
        className="ic-trow__input"
        value={text}
        aria-label="Chat name"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') {
            e.stopPropagation()
            onDone()
          }
        }}
        data-testid="rename-input"
      />
    </span>
  )
}

function ThreadRow({ thread, active, sub, menu, held, renaming, onRename }: { thread: Thread; active: boolean; sub?: string; menu: boolean; held: boolean; renaming: boolean; onRename: (id: string | null) => void }) {
  const hasMenu = thread.kind !== 'lead'
  const closeMenu = () => setQuery({ menu: null })
  const items: MenuItem[] = [
    { id: 'rename', label: 'Rename', icon: 'pencil', onSelect: () => onRename(thread.id) },
    {
      id: 'archive',
      label: 'Archive chat',
      icon: 'archive',
      onSelect: () => {
        void dispatch('thread.archive', { id: thread.id }, () => [set(['threads', thread.id, 'archived'], true)])
        if (active) navigate('/chat')
      },
    },
    {
      id: 'delete',
      label: 'Delete chat…',
      icon: 'trash',
      danger: true,
      confirm: { title: `Delete # ${thread.title}?`, body: 'It leaves this app. Squad keeps its messages, and the chat comes back when someone writes in it.', confirmLabel: 'Delete' },
      onSelect: () => {
        void dispatch('thread.delete', { id: thread.id }, () => [set(['threads', thread.id], undefined)])
        if (active) navigate('/chat')
      },
    },
  ]
  const project = useStore((st) => (thread.kind === 'lead' && thread.project ? st.snap.projects[thread.project] : undefined))
  const lead = useStore((st) => (thread.kind === 'lead' && thread.project ? st.snap.leads[thread.project] : undefined))
  return (
    <div className="ic-trow" aria-current={active ? 'page' : undefined} data-menu={menu || held ? '' : undefined} data-testid={`thread-${thread.id}`}>
      {renaming ? (
        <RenameField thread={thread} onDone={() => onRename(null)} />
      ) : (
        <a className="ic-trow__link" href={href(`/chat/${thread.id}`)} data-testid={`thread-link-${thread.id}`}>
          {thread.kind === 'lead' && project ? (
            <span className="ic-leadmark" data-testid={`thread-mark-${thread.id}`}><ProjectMark mark={project.mark} size={15} state={lead ? markState(lead.state) : 'waiting'} /></span>
          ) : (
            <span className="ic-hash">#</span>
          )}
          <span className="ic-trow__title" title={thread.title}>{thread.title}</span>
          {thread.unread > 0 ? <span className="ic-badge">{thread.unread}</span> : sub ? <span className="ic-sub">{sub}</span> : null}
        </a>
      )}
      {hasMenu && !renaming && (
        <button type="button" className="ic-more" aria-label="More" aria-expanded={menu} onClick={() => setQuery({ menu: menu ? null : `thread:${thread.id}` })} data-testid={`thread-more-${thread.id}`}>
          <Icon name="more" size={12} />
        </button>
      )}
      {menu && <Menu items={items} onClose={closeMenu} style={{ left: 94, top: 33 }} testid="thread-menu" />}
    </div>
  )
}

export function ChatSidebar({ activeId }: { activeId?: string }) {
  const route = useRoute()
  const { leads, groups, topics, archived } = useThreadGroups()
  const [renaming, setRenaming] = useState<string | null>(null)
  const menuId = route.query.menu?.startsWith('thread:') ? route.query.menu.slice(7) : null
  const heldId = route.query.menu?.startsWith('row:') ? route.query.menu.slice(4) : null
  const section = (label: string, list: Thread[], sub: (t: Thread) => string | undefined) =>
    list.length > 0 && (
      <>
        <div className="ic-section">{label}</div>
        {list.map((t) => (
          <ThreadRow key={t.id} thread={t} active={t.id === activeId} sub={sub(t)} menu={menuId === t.id} held={heldId === t.id} renaming={renaming === t.id} onRename={setRenaming} />
        ))}
      </>
    )
  return (
    <aside className="sidebar ic-side" data-testid="sidebar">
      <div className="ic-side__head">
        <span className="sidebar__title" style={{ margin: 0 }}>Chat</span>
        <a className="ic-new" href={href(route.path, { ...route.query, m: 'newgroup', menu: null })} aria-label="New chat" data-testid="new-chat">+</a>
      </div>
      {section('Leads', leads, () => undefined)}
      {section('Groups', groups, (t) => `${t.members.length} ${t.members.length === 1 ? 'lead' : 'leads'}`)}
      {section('Topics', topics, (t) => t.project)}
      <div style={{ flex: 1 }} />
      <a className="srow srow--link ic-archived" href={href('/archive')} data-testid="chat-archived">
        Archived chats
        <span className="ic-archived__n">{archived}</span>
      </a>
    </aside>
  )
}

import { useState, type ReactNode } from 'react'
import type { Attachment, Card, Message } from '../../shared/contract'
import { setQuery } from '../router'
import {
  Avatar, BoardCard, Battery, Button, CardSurface, ChatMessage, CIStatus, Composer, ConfirmModal, DropdownPill, Drawer, FilterButton,
  IconButton, JiraMark, Menu, Modal, Popover, ProjectMark, Row, Segmented, Spinner, StatusIcon, Switch, VirtualList,
} from '../ui'
import { toast } from '../store'
import { Header, Screen } from './Screen'

const marks = [
  { name: 'ai-core', color: 'var(--mark-ai-core)', shape: 'circle' as const },
  { name: 'sermon-clipper', color: 'var(--mark-sermon-clipper)', shape: 'blob' as const },
  { name: 'zami', color: 'var(--mark-zami)', shape: 'squircle' as const },
  { name: 'ksefdesk-backend', color: 'var(--mark-ksefdesk-backend)', shape: 'square' as const },
]

const card: Card = {
  key: 'AIC-409', project: 'ai-core', title: 'Retry runs that fail after making progress', state: 'running', blocker: 'ready', risk: 'medium',
  effort: 'medium', jira: 'AIC-409', deps: [], sharedFiles: [], body: '', checks: [], progress: { label: 'Tests 41 of 58', pct: 71 }, worker: 'Worker 1',
  age: '14m', activity: [],
}

const msgs: Message[] = [
  { id: 'g1', n: 1, ts: '2026-12-11T11:58:00Z', author: 'owner', text: 'Report first, the other can wait.', attachments: [], cards: [] },
  { id: 'g2', n: 2, ts: '2026-12-11T12:28:00Z', author: 'lead:ai-core', text: 'Moved AIC-412 to the front. It runs now.', attachments: [], cards: [] },
]

const files: Attachment[] = [
  { id: 'a1', name: 'login-error.png', kind: 'image', size: 'PNG, 1.2 MB' },
  { id: 'a2', name: 'ksef-spec.pdf', kind: 'pdf', size: '820 KB', pages: 14 },
  { id: 'a3', name: 'invoices.csv', kind: 'table', size: '12 KB', rows: [['Number', 'Net', 'VAT'], ['FV/1', '100', '23'], ['FV/2', '250', '57.5']] },
]

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ marginBottom: 28 }} data-testid={`gallery-${title.toLowerCase().replace(/\W+/g, '-')}`}>
      <h2 style={{ fontSize: 13, margin: '0 0 10px' }}>{title}</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>{children}</div>
    </section>
  )
}

export function Gallery() {
  const [menu, setMenu] = useState(false)
  const [modal, setModal] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [pop, setPop] = useState(false)
  const [sw, setSw] = useState(true)
  const [seg, setSeg] = useState('plan')
  const [confirm, setConfirm] = useState(false)
  const rows = Array.from({ length: 2000 }, (_, i) => i)
  return (
    <Screen header={<Header title="Components" />}>
      <div style={{ flex: 1, overflow: 'auto', padding: '20px 24px' }} data-testid="gallery">
        <Block title="Project marks">
          {marks.map((m) => (
            <span key={m.name} style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
              {([14, 16, 18, 22, 30] as const).map((s) => <ProjectMark key={s} mark={m} size={s} state="working" />)}
              <ProjectMark mark={m} size={22} state="blocked" />
              <ProjectMark mark={m} size={22} state="asleep" />
              <ProjectMark mark={m} size={22} archived />
              {m.name}
            </span>
          ))}
        </Block>
        <Block title="Buttons">
          <Button variant="primary">Approve</Button>
          <Button>Open</Button>
          <Button disabled>Disabled</Button>
          <Button size="s">28</Button>
          <Button size="l" variant="primary">32</Button>
          <Button kbd="⌘N">New card</Button>
          <IconButton icon="more" label="More" />
          <IconButton icon="attach" label="Attach" />
          <IconButton icon="send" label="Send" tone="ink" />
        </Block>
        <Block title="Selection controls">
          <Segmented options={[{ id: 'plan', label: 'Plan' }, { id: 'deps', label: 'Dependencies' }]} value={seg} onChange={setSeg} />
          <FilterButton label="Project" value="All" />
          <DropdownPill label="Effort" value="High" options={['Low', 'Medium', 'High']} />
          <Switch checked={sw} onChange={setSw} label="Show done" />
        </Block>
        <Block title="Surfaces">
          <div style={{ width: 360 }}>
            <CardSurface title="Ready, in start order" count={62}>
              <Row><span>AIC-418</span><span style={{ flex: 1, fontWeight: 500 }}>Weekly wiki lint pass</span></Row>
              <Row><JiraMark />AIC-430<span style={{ flex: 1, fontWeight: 500 }}>Nightly bench</span></Row>
            </CardSurface>
          </div>
          <div style={{ width: 260 }}>
            <BoardCard card={card} project={{ id: 'ai-core', name: 'ai-core', mark: { color: 'var(--mark-ai-core)', shape: 'circle' }, path: '', archived: false, machine: 'mac', order: 0, plan: { perDay: 0, mainGreen: true } }} focused />
          </div>
        </Block>
        <Block title="Status">
          {(['working', 'approve', 'question', 'failed', 'stopped'] as const).map((k) => <StatusIcon key={k} kind={k} />)}
          <Spinner />
          <CIStatus state="passed" />
          <CIStatus state="running" />
          <CIStatus state="failed" />
          <Battery percent={41} />
          <Battery percent={12} />
          <Avatar initials="AK" me />
          <Avatar initials="MK" />
        </Block>
        <Block title="Overlays">
          <span style={{ position: 'relative' }}>
            <Button onClick={() => setMenu(true)} data-testid="gallery-menu-open">Menu</Button>
            {menu && (
              <Menu
                style={{ top: 34, left: 0 }}
                onClose={() => setMenu(false)}
                items={[
                  { id: 'stop', label: 'Ask the lead to stop', icon: 'stop' },
                  { id: 'move', label: 'Send to another machine…', icon: 'server' },
                  { id: 'archive', label: 'Move to archive', icon: 'archive' },
                  { id: 'delete', label: 'Delete card…', icon: 'trash', danger: true, confirm: { title: 'Delete this card?', body: 'It cannot be undone.', confirmLabel: 'Delete' } },
                ]}
              />
            )}
          </span>
          <Button onClick={() => setModal(true)} data-testid="gallery-modal-open">Modal</Button>
          <Button onClick={() => setDrawer(true)} data-testid="gallery-drawer-open">Drawer</Button>
          <span style={{ position: 'relative' }}>
            <Button onClick={() => setPop(true)} data-testid="gallery-popover-open">Popover</Button>
            {pop && (
              <Popover label="Example" onClose={() => setPop(false)} style={{ top: 34, left: 0, width: 220, padding: 12 }}>
                Closes on outside click.
              </Popover>
            )}
          </span>
          <Button onClick={() => toast('Something went wrong')} data-testid="gallery-toast">Toast</Button>
          <Button onClick={() => setConfirm(true)}>Confirm</Button>
        </Block>
        {modal && (
          <Modal title="Send a card to another machine" onClose={() => setModal(false)} footer={<><Button onClick={() => setModal(false)}>Cancel</Button><Button variant="primary" onClick={() => setModal(false)}>Send</Button></>}>
            Pick a server.
          </Modal>
        )}
        {confirm && <ConfirmModal title="Delete this card?" body="It cannot be undone." confirmLabel="Delete" onCancel={() => setConfirm(false)} onConfirm={() => setConfirm(false)} />}
        {drawer && (
          <Drawer label="Example" width={460} onClose={() => setDrawer(false)}>
            <div style={{ padding: 16 }}>
              Drawer body <Button onClick={() => setQuery({ o: null })}>Close</Button>
            </div>
          </Drawer>
        )}
        <Block title="Chat">
          <div style={{ width: 520, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {msgs.map((m) => <ChatMessage key={m.id} msg={m} project={{ id: 'ai-core', name: 'ai-core', mark: { color: 'var(--mark-ai-core)', shape: 'circle' }, path: '', archived: false, machine: 'mac', order: 0, plan: { perDay: 0, mainGreen: true } }} />)}
            {files.map((a) => <ChatMessage key={a.id} msg={{ id: a.id, n: 3, ts: '2026-12-11T14:02:00Z', author: 'owner', text: '', attachments: [a], cards: [] }} />)}
          </div>
          <div style={{ width: 460, border: '1px solid var(--line)', borderRadius: 14, paddingTop: 12 }}>
            <Composer placeholder="Ask the chief, or tell a lead" onSend={() => undefined} pills={{ model: 'Opus 5.5', effort: 'high', models: ['Opus 5.5', 'Sonnet 5.5'] }} initialAttachments={[files[0]]} testid="gallery-composer" />
          </div>
          <div style={{ width: 460 }}>
            <Composer placeholder="Tell the ai-core lead about AIC-409" onSend={() => undefined} line testid="gallery-composer-line" />
          </div>
        </Block>
        <Block title="Virtual list, 2000 rows">
          <div style={{ width: 360, height: 220, display: 'flex' }}>
            <VirtualList items={rows} rowHeight={32} testid="gallery-virtual" render={(i) => <Row style={{ height: 32, minHeight: 32 }}>Row {i}</Row>} />
          </div>
        </Block>
      </div>
    </Screen>
  )
}

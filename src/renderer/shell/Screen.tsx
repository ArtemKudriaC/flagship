import { createContext, useContext, type CSSProperties, type ReactNode } from 'react'
import { StatusIcon } from '../ui'
import type { LeadIcon } from '../../shared/contract'
import { cx } from '../ui'

export const BannerContext = createContext<ReactNode>(null)

export function Screen({ sidebar, header, children }: { sidebar?: ReactNode; header: ReactNode; children: ReactNode }) {
  const banner = useContext(BannerContext)
  return (
    <>
      {sidebar}
      <main className="main">
        {header}
        {banner}
        {children}
      </main>
    </>
  )
}

export function Header({ title, children, testid }: { title: ReactNode; children?: ReactNode; testid?: string }) {
  return (
    <header className="header" data-testid={testid ?? 'header'}>
      <h1>{title}</h1>
      {children}
    </header>
  )
}

export function Sidebar({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <aside className="sidebar" data-testid="sidebar">
      <div className="sidebar__title">{title}</div>
      {children}
      <div style={{ flex: 1 }} />
      {footer}
    </aside>
  )
}

interface SidebarRowProps {
  href?: string
  selected?: boolean
  icon?: ReactNode
  title: ReactNode
  sub?: ReactNode
  subBlue?: boolean
  count?: ReactNode
  countBlue?: boolean
  height?: number
  testid?: string
  style?: CSSProperties
}

export function SidebarRow({ href, selected, icon, title, sub, subBlue, count, countBlue, height = 40, testid, style }: SidebarRowProps) {
  const body = (
    <>
      {icon}
      {sub != null ? (
        <span style={{ lineHeight: 1.25 }}>
          {title}
          <br />
          <span className={cx('sidebar__sub', subBlue && 'sidebar__sub--blue')}>{sub}</span>
        </span>
      ) : (
        <span>{title}</span>
      )}
      {count != null && <span className={cx('sidebar__count', countBlue && 'sidebar__count--blue')}>{count}</span>}
    </>
  )
  const props = { className: cx('srow', selected && 'srow--selected'), style: { height, ...style }, 'data-testid': testid, 'aria-current': selected ? ('page' as const) : undefined }
  return href ? <a href={href} {...props}>{body}</a> : <div {...props}>{body}</div>
}

export const leadIcon = (k: LeadIcon) => <StatusIcon kind={k} />

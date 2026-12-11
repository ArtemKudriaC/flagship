import type { ReactNode } from 'react'
import { href } from '../../router'

export function RestHeader({ title, children, crumb }: { title: string; children?: ReactNode; crumb?: { label: string; to: string; testid: string } }) {
  return (
    <header className={crumb ? 'header rhead rhead--crumb' : 'header rhead'} data-testid="header">
      {crumb && (
        <>
          <a className="rhead__back" href={href(crumb.to)} data-testid={crumb.testid}>{crumb.label}</a>
          <span className="rhead__sep">/</span>
        </>
      )}
      <h1>{title}</h1>
      {children}
    </header>
  )
}

export const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none' }}>
    <path d="M9 6l6 6-6 6" fill="none" stroke="var(--faint)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

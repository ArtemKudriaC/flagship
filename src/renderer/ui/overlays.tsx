import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useStore } from '../store'
import { Button } from './controls'

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children?: ReactNode; footer?: ReactNode }) {
  return (
    <>
      <div className="scrim" onClick={onClose} data-testid="scrim" />
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} data-testid="modal">
        <h2 className="modal__title">{title}</h2>
        {children}
        <div className="modal__foot">
          {footer ?? <Button onClick={onClose} data-testid="modal-close">Close</Button>}
        </div>
      </div>
    </>
  )
}

export function Drawer({ label, width, onClose, children }: { label: string; width: number | string; onClose: () => void; children: ReactNode }) {
  return (
    <>
      <div className="scrim scrim--drawer" onClick={onClose} data-testid="scrim" />
      <aside className="drawer" aria-label={label} style={{ width }} data-testid="drawer">
        {children}
      </aside>
    </>
  )
}

export function Popover({ label, onClose, style, children, onHover }: { label: string; onClose: () => void; style?: CSSProperties; children: ReactNode; onHover?: (over: boolean) => void }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [onClose])
  return (
    <section ref={ref} className="popover" aria-label={label} style={style} data-testid="popover" onMouseEnter={onHover && (() => onHover(true))} onMouseLeave={onHover && (() => onHover(false))}>
      {children}
    </section>
  )
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast" data-testid="toast">{t.text}</div>
      ))}
    </div>
  )
}

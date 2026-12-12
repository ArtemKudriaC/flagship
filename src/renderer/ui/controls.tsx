import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Icon, type IconName } from './icons'
import { cx } from './util'

type Base = { 'data-testid'?: string; className?: string; children?: ReactNode }

interface ButtonProps extends Base {
  variant?: 'primary' | 'ghost'
  size?: 's' | 'm' | 'l'
  href?: string
  kbd?: string
  disabled?: boolean
  onClick?: () => void
  type?: ButtonHTMLAttributes<HTMLButtonElement>['type']
  'aria-label'?: string
  title?: string
}

export function Button({ variant = 'ghost', size = 'm', href, kbd, disabled, onClick, children, className, type = 'button', ...rest }: ButtonProps) {
  const cls = cx('btn', variant === 'primary' && 'btn--primary', size !== 'm' && `btn--${size}`, className)
  const body = (
    <>
      {children}
      {kbd && <span className="btn__kbd">{kbd}</span>}
    </>
  )
  if (href && !disabled) return <a className={cls} href={href} {...rest}>{body}</a>
  return <button className={cls} type={type} disabled={disabled} onClick={onClick} {...rest}>{body}</button>
}

interface IconButtonProps extends Base {
  icon: IconName
  label: string
  size?: 's' | 'm'
  tone?: 'plain' | 'ring' | 'ink'
  iconSize?: number
  expanded?: boolean
  href?: string
  onClick?: () => void
}

export function IconButton({ icon, label, size = 'm', tone = 'plain', iconSize = 15, expanded, href, onClick, className, ...rest }: IconButtonProps) {
  const cls = cx('ibtn', size === 's' && 'ibtn--s', tone === 'ring' && 'ibtn--ring', tone === 'ink' && 'ibtn--ink', className)
  const i = <Icon name={icon} size={iconSize} />
  if (href) return <a className={cls} href={href} aria-label={label} {...rest}>{i}</a>
  return <button type="button" className={cls} aria-label={label} aria-expanded={expanded} onClick={onClick} {...rest}>{i}</button>
}

export interface SegOption { id: string; label: string; href?: string; testid?: string }

export function Segmented({ options, value, onChange }: { options: SegOption[]; value: string; onChange?: (id: string) => void }) {
  return (
    <span className="seg" role="tablist">
      {options.map((o) => {
        const props = { className: 'seg__item', role: 'tab', 'aria-selected': o.id === value, 'data-testid': o.testid }
        return o.href ? (
          <a key={o.id} href={o.href} {...props}>{o.label}</a>
        ) : (
          <button key={o.id} type="button" onClick={() => onChange?.(o.id)} {...props}>{o.label}</button>
        )
      })}
    </span>
  )
}

export function FilterButton({ label, value, onClick, ...rest }: { label: string; value: string; onClick?: () => void; 'data-testid'?: string }) {
  return (
    <button type="button" className="filter" aria-haspopup="listbox" onClick={onClick} {...rest}>
      <span className="filter__label">{label}</span> {value}
      <span className="filter__caret">▾</span>
    </button>
  )
}

export function Menu({ items, onClose, style, testid }: { items: MenuItem[]; onClose: () => void; style?: React.CSSProperties; testid?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pending, setPending] = useState<MenuItem | null>(null)
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!pending && ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [onClose, pending])
  return (
    <>
      <div ref={ref} className="menu" role="menu" style={{ ...style, display: pending ? 'none' : undefined }} data-testid={testid}>
        {items.map((it) => (
          <div key={it.id}>
            {it.danger && <div className="menu__sep" />}
            <button
              type="button"
              role={it.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={it.checked}
              className="menu__item"
              data-testid={it.testid ?? `menu-${it.id}`}
              onClick={() => {
                if (it.confirm) setPending(it)
                else {
                  it.onSelect?.()
                  onClose()
                }
              }}
            >
              <Icon name={it.icon} style={it.checked === false ? { flex: 'none', visibility: 'hidden' } : { flex: 'none' }} />
              <span className="menu__label">{it.label}</span>
            </button>
          </div>
        ))}
      </div>
      {pending?.confirm && (
        <ConfirmModal
          title={pending.confirm.title}
          body={pending.confirm.body}
          confirmLabel={pending.confirm.confirmLabel}
          onCancel={() => {
            setPending(null)
            onClose()
          }}
          onConfirm={() => {
            pending.onSelect?.()
            setPending(null)
            onClose()
          }}
        />
      )}
    </>
  )
}

export interface MenuItem {
  id: string
  label: string
  icon: IconName
  danger?: boolean
  checked?: boolean
  testid?: string
  confirm?: { title: string; body: string; confirmLabel: string }
  onSelect?: () => void
}

export function ConfirmModal({ title, body, confirmLabel, onCancel, onConfirm }: { title: string; body: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <>
      <div className="scrim" onClick={onCancel} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} data-testid="confirm-modal">
        <h2 className="modal__title">{title}</h2>
        <div>{body}</div>
        <div className="modal__foot">
          <Button onClick={onCancel} data-testid="confirm-cancel">Cancel</Button>
          <Button variant="primary" onClick={onConfirm} data-testid="confirm-ok">{confirmLabel}</Button>
        </div>
      </div>
    </>
  )
}

export function DropdownPill({ label, value, options, onChange, testid }: { label: string; value: string; options: string[]; onChange?: (v: string) => void; testid?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <button type="button" className="pill" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid={testid}>
        <span className="pill__label">{label}</span>
        {value}
        <span className="pill__caret">▾</span>
      </button>
      {open && (
        <Menu
          onClose={() => setOpen(false)}
          style={{ width: 160, bottom: 30, left: 0 }}
          items={options.map((o) => ({ id: o, label: o, icon: 'check' as const, checked: o.toLowerCase() === value.toLowerCase(), onSelect: () => onChange?.(o), testid: `${testid}-${o}` }))}
        />
      )}
    </span>
  )
}

export function Switch({ checked, onChange, label, testid }: { checked: boolean; onChange?: (v: boolean) => void; label?: string; testid?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange?.(!checked)} data-testid={testid}>
      <span className="switch__knob" />
    </button>
  )
}

import type { ReactNode, SVGProps } from 'react'

const JIRA =
  'M11.571 11.513H0a5.218 5.218 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.218 5.218 0 0 0 5.215 5.214V6.758a1.001 1.001 0 0 0-1.001-1.001zM23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1.001 1.001 0 0 0 23.013 0Z'

interface Def { fill?: boolean; node: ReactNode }

const DEFS = {
  inbox: { fill: true, node: <path d="M5.2 4h13.6c.8 0 1.4.5 1.7 1.2L23 12v6.5a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 1 18.5V12l2.5-6.8C3.8 4.5 4.4 4 5.2 4Zm-1.3 8h4.6l1.5 2.5h4l1.5-2.5h4.6L18.4 6H5.6Z" /> },
  projects: { fill: true, node: <><rect x="2" y="3" width="8" height="6" rx="1.5" /><rect x="14" y="3" width="8" height="6" rx="1.5" /><rect x="8" y="15" width="8" height="6" rx="1.5" /><path d="M5 9h1.6v3H11v3H9.4v-1.4H5Zm13 0h-1.6v3H13v3h1.6v-1.4H18Z" /></> },
  cards: { fill: true, node: <><rect x="3" y="3" width="5" height="18" rx="1.5" /><rect x="9.5" y="3" width="5" height="12" rx="1.5" /><rect x="16" y="3" width="5" height="15" rx="1.5" /></> },
  team: { fill: true, node: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 19.5c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6Z" /><circle cx="17" cy="9" r="2.8" /><path d="M15.6 13.6c.5-.1 1-.1 1.4-.1 2.9 0 4.9 1.9 4.9 5h-5" /></> },
  chat: { fill: true, node: <path d="M6.5 3h11A3.5 3.5 0 0 1 21 6.5v7a3.5 3.5 0 0 1-3.5 3.5H11l-5 4v-4h.5A3.5 3.5 0 0 1 3 13.5v-7A3.5 3.5 0 0 1 6.5 3Z" /> },
  settings: { fill: true, node: <path d="M10.3 2h3.4l.5 2.6 1.9.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.9 2.6.5v3.4l-2.6.5-.8 1.9 1.5 2.2-2.4 2.4-2.2-1.5-1.9.8-.5 2.6h-3.4l-.5-2.6-1.9-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.9L2 13.7v-3.4l2.6-.5.8-1.9-1.5-2.2 2.4-2.4 2.2 1.5 1.9-.8ZM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /> },
  jira: { fill: true, node: <path d={JIRA} /> },
  more: { fill: true, node: <><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></> },
  file: { fill: true, node: <path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" /> },
  mac: { node: <><rect x="4" y="5" width="16" height="11" rx="1.8" /><path d="M2 19h20" strokeLinecap="round" /></> },
  server: { node: <><rect x="3.5" y="4" width="17" height="7" rx="1.6" /><rect x="3.5" y="13" width="17" height="7" rx="1.6" /><path d="M7 7.5h.01M7 16.5h.01" strokeLinecap="round" strokeWidth="2.6" /></> },
  attach: { node: <path d="M20.5 11.5l-8.2 8.2a5.2 5.2 0 0 1-7.4-7.4l8.6-8.6a3.5 3.5 0 0 1 4.9 4.9l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" strokeWidth="2.2" /> },
  mic: { node: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></> },
  send: { node: <path d="M12 19V5M6 11l6-6 6 6" strokeWidth="2.4" /> },
  close: { node: <path d="M6 6l12 12M18 6L6 18" strokeWidth="2.4" /> },
  chevron: { node: <path d="M9 6l6 6-6 6" strokeWidth="2.6" /> },
  link: { node: <><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4L12 18.4" /></> },
  check: { node: <path d="M5 12.5l4.5 4.5L19 7.5" strokeWidth="2.6" /> },
  stop: { node: <rect x="6" y="6" width="12" height="12" rx="2" /> },
  archive: { node: <><rect x="3" y="4" width="18" height="5" rx="1" /><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" /></> },
  trash: { node: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /> },
  pencil: { node: <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" /> },
} satisfies Record<string, Def>

export type IconName = keyof typeof DEFS

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName
  size?: number
}

export function Icon({ name, size = 15, ...rest }: IconProps) {
  const d: Def = DEFS[name]
  const stroke = d.fill
    ? { fill: 'currentColor' }
    : { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none' }} {...stroke} {...rest}>
      {d.node}
    </svg>
  )
}

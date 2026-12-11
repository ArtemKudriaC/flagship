export const DEFAULT_FEED = 'https://github.com/ArtemKudriaC/flagship-releases/releases/latest/download/releases.json'

const LOOPBACK = /^http:\/\/127\.0\.0\.1(:\d{1,5})?\//

export interface FeedEnv {
  FLAGSHIP_UPDATE_FEED?: string
  FLAGSHIP_UPDATE_TEST?: string
}

export function feedUrl(env: FeedEnv, packaged: boolean): string {
  const given = env.FLAGSHIP_UPDATE_FEED
  if (!given) return DEFAULT_FEED
  if (!packaged) return given
  return env.FLAGSHIP_UPDATE_TEST === '1' && LOOPBACK.test(given) ? given : DEFAULT_FEED
}

const CORE = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/

export function isNewerVersion(current: string, next: unknown): boolean {
  if (typeof next !== 'string') return false
  const a = CORE.exec(current)
  const b = CORE.exec(next)
  if (!a || !b) return false
  for (let i = 1; i <= 3; i++) {
    const x = Number(a[i])
    const y = Number(b[i])
    if (y !== x) return y > x
  }
  return Boolean(a[4]) && !b[4]
}

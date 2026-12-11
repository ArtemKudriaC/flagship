export const RESTART_WINDOW_MS = 60_000
export const RESTART_LIMIT = 3
const FIRST_DELAY_MS = 300

export function restartDelay(history: number[], now: number): number | null {
  const recent = history.filter((t) => now - t < RESTART_WINDOW_MS)
  history.length = 0
  history.push(...recent)
  if (recent.length >= RESTART_LIMIT) return null
  history.push(now)
  return FIRST_DELAY_MS * 2 ** recent.length
}

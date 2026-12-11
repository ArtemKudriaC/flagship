import { fail } from '../../source'

export const VERIFY_TIMEOUT_MS = 20_000

export const JIRA_MESSAGES = {
  rejected: 'Wrong email or token',
  notFound: 'Site not found',
  unreachable: 'No network, or the site did not answer',
  other: 'Jira did not accept the request, try again',
} as const

const failureOf = (e: unknown): string => {
  const name = (e as { name?: string } | null)?.name
  if (name === 'TimeoutError' || name === 'AbortError') return JIRA_MESSAGES.unreachable
  const code = (e as { cause?: { code?: string } } | null)?.cause?.code
  return code === 'ENOTFOUND' ? JIRA_MESSAGES.notFound : JIRA_MESSAGES.unreachable
}

export async function verifyJira(origin: string, email: string, token: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  let res: Response
  try {
    res = await fetchImpl(`${origin}/rest/api/3/myself`, {
      method: 'GET',
      headers: { Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`, Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    })
  } catch (e) {
    return fail('failed', failureOf(e))
  }
  if (res.status === 401 || res.status === 403) return fail('failed', JIRA_MESSAGES.rejected)
  if (res.status === 404 || res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return fail('failed', JIRA_MESSAGES.notFound)
  if (!res.ok) return fail('failed', JIRA_MESSAGES.other)
  await res.body?.cancel()
}

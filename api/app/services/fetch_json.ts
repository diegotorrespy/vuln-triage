import { withRetry } from '#services/retry'

/** Downloads JSON. An error carries the status and headers, so withRetry() can read them. */
export function fetchJson(url: string): Promise<unknown> {
  return withRetry(async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (response.ok) return response.json()

    const { status, headers } = response
    throw Object.assign(new Error(`HTTP ${status} from ${new URL(url).host}`), { status, headers })
  })
}

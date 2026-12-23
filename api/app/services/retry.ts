import { setTimeout as sleep } from 'node:timers/promises'

const ATTEMPTS = 3
const LONGEST_WAIT_SECONDS = 30

/**
 * Tries a request again when the problem may pass: 429, 5xx or a lost connection.
 * Waits as long as the server's Retry-After asks, or 1 and then 2 seconds.
 * Gives up at once if the server asks for more than 30 seconds.
 */
export async function withRetry<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request()
    } catch (error) {
      // A lost connection has no status, so it counts as 503.
      const { status = 503, headers } = error as { status?: number; headers?: Headers }
      const canPass = status === 429 || status >= 500
      const waitSeconds = Number(headers?.get('retry-after')) || attempt

      if (!canPass || attempt === ATTEMPTS || waitSeconds > LONGEST_WAIT_SECONDS) throw error
      await sleep(waitSeconds * 1000)
    }
  }
}

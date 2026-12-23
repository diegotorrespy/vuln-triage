import { Exception } from '@adonisjs/core/exceptions'
import { GoogleGenAI, type Interactions } from '@google/genai'
import { withRetry } from '#services/retry'
import env from '#start/env'

/** One entry in the conversation: a message, a tool call, a tool result… */
export type Step = Interactions.Step

export interface ModelRequest {
  system: string
  steps: Step[]
  tools: Interactions.Tool[]
}

/** The only code that talks to Gemini. Tests replace it with a scripted model. */
export class Gemini {
  constructor(private apiKey = env.get('GEMINI_API_KEY')?.release()) {}

  /** Sends the whole conversation and returns the steps the model adds to it. */
  async next({ system, steps, tools }: ModelRequest): Promise<Step[]> {
    if (!this.apiKey) throw new Exception('Set GEMINI_API_KEY to use the chat', { status: 503 })
    const client = new GoogleGenAI({ apiKey: this.apiKey })

    try {
      const interaction = await withRetry(() =>
        client.interactions.create(
          {
            model: env.get('GEMINI_MODEL') ?? 'gemini-helium',
            system_instruction: system,
            input: steps,
            tools,
            store: false, // Google shouldn't keep the conversation: we send all of it each time.
          },
          // The SDK's own retries would wait as long as Google asks, even hours.
          { maxRetries: 0, timeout: 60_000 }
        )
      )
      return interaction.steps ?? []
    } catch (error) {
      const { status, body } = error as { status?: number; body?: string }
      // The user gets a short message. Google's explanation goes to our log.
      throw new Exception(explain(status), { status: 503, cause: body ? new Error(body) : error })
    }
  }
}

function explain(status = 503): string {
  if (status === 429) return 'The Gemini limit is used up. The free tier has a daily one.'
  if (status >= 500) return 'Gemini is not available right now. Try again in a minute.'
  return 'Gemini refused the request. Check GEMINI_API_KEY and GEMINI_MODEL.'
}

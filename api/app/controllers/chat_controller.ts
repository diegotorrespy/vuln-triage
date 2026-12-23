import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import vine from '@vinejs/vine'
import { askAgent } from '#services/agent/agent'
import { Gemini } from '#services/agent/gemini'

const chatValidator = vine.create({
  messages: vine
    .array(
      vine.object({
        role: vine.enum(['user', 'assistant']),
        content: vine.string().minLength(1).maxLength(10_000),
      })
    )
    .minLength(1)
    .maxLength(50),
})

@inject()
export default class ChatController {
  constructor(private gemini: Gemini) {}

  /** The page sends the whole conversation each time; the API stores none of it. */
  async store({ auth, request }: HttpContext) {
    const { messages } = await request.validateUsing(chatValidator)
    return askAgent(this.gemini, auth.getUserOrFail().organizationId, messages)
  }
}

import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { readToken, type LoggedInUser } from '#services/jwt'

/** Reads "Authorization: Bearer <token>" and sets ctx.user, or answers 401. */
export default class AuthMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const token = ctx.request.header('authorization')?.replace('Bearer ', '') ?? ''
    try {
      ctx.user = await readToken(token)
    } catch {
      throw new Exception('Log in first', { status: 401 })
    }
    return next()
  }
}

declare module '@adonisjs/core/http' {
  interface HttpContext {
    /** Only set on routes that use the auth middleware. */
    user: LoggedInUser
  }
}

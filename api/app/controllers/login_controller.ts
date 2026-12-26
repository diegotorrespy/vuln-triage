import type { HttpContext } from '@adonisjs/core/http'
import vine from '@vinejs/vine'
import User from '#models/user'
import { createToken } from '#services/jwt'
import { withOrganization } from '#services/with_organization'

const loginValidator = vine.create({
  email: vine.string(),
  password: vine.string(),
})

export default class LoginController {
  async store({ request }: HttpContext) {
    const { email, password } = await request.validateUsing(loginValidator)
    const user = await User.verifyCredentials(email, password)
    const token = await createToken(user)

    // Returns the user's own organization: it's the only one Postgres shows here.
    const organization = await withOrganization(user.organizationId, (trx) =>
      trx.from('organizations').firstOrFail()
    )
    return { token, email: user.email, organization: organization.name }
  }
}

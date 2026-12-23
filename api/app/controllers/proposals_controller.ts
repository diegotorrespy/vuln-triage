import type { HttpContext } from '@adonisjs/core/http'
import { decideProposal, listProposals } from '#services/proposals'

export default class ProposalsController {
  async index({ auth }: HttpContext) {
    return { data: await listProposals(auth.getUserOrFail().organizationId) }
  }

  async approve({ auth, params }: HttpContext) {
    const user = auth.getUserOrFail()
    await decideProposal(user.organizationId, user.id, params.id, 'approved')
    return { id: params.id, status: 'approved' }
  }

  async reject({ auth, params }: HttpContext) {
    const user = auth.getUserOrFail()
    await decideProposal(user.organizationId, user.id, params.id, 'rejected')
    return { id: params.id, status: 'rejected' }
  }
}

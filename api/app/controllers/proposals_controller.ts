import type { HttpContext } from '@adonisjs/core/http'
import { decideProposal, listProposals } from '#services/proposals'

export default class ProposalsController {
  async index({ user }: HttpContext) {
    return { data: await listProposals(user.organizationId) }
  }

  async approve({ user, params }: HttpContext) {
    await decideProposal(user.organizationId, user.id, params.id, 'approved')
    return { id: params.id, status: 'approved' }
  }

  async reject({ user, params }: HttpContext) {
    await decideProposal(user.organizationId, user.id, params.id, 'rejected')
    return { id: params.id, status: 'rejected' }
  }
}

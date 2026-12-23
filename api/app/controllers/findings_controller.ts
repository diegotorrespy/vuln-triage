import type { HttpContext } from '@adonisjs/core/http'
import { findingFilters, searchFindings } from '#services/findings'

export default class FindingsController {
  /** GET /api/findings?kev=true&minEpss=0.5&page=1&perPage=10 */
  async index({ auth, request }: HttpContext) {
    const filters = await request.validateUsing(findingFilters, { data: request.qs() })
    return searchFindings(auth.getUserOrFail().organizationId, filters)
  }
}

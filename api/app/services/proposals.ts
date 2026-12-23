import { Exception } from '@adonisjs/core/exceptions'
import { withOrganization } from '#services/with_organization'

export interface Proposal {
  id: number
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: Date
  decidedBy: string | null
  decidedAt: Date | null
  findings: Array<{ id: number; cveId: string; hostname: string; status: string }>
}

/** An organization's proposals with their findings, newest first. */
export function listProposals(organizationId: number): Promise<Proposal[]> {
  return withOrganization(organizationId, async (trx) => {
    const { rows } = await trx.rawQuery(`
      SELECT p.id, p.reason, p.status,
             p.created_at AS "createdAt", u.email AS "decidedBy", p.decided_at AS "decidedAt",
             json_agg(
               json_build_object('id', f.id, 'cveId', f.cve_id, 'hostname', a.hostname, 'status', f.status)
               ORDER BY f.id
             ) AS findings
      FROM proposals p
      JOIN proposal_findings pf ON pf.proposal_id = p.id
      JOIN findings f ON f.id = pf.finding_id
      JOIN assets a ON a.id = f.asset_id
      LEFT JOIN users u ON u.id = p.decided_by
      GROUP BY p.id, u.email
      ORDER BY p.id DESC
    `)
    return rows
  })
}

/** Creates a pending proposal and changes nothing else. Returns its id. */
export function createProposal(
  organizationId: number,
  findingIds: number[],
  reason: string
): Promise<number> {
  return withOrganization(organizationId, async (trx) => {
    const ids = [...new Set(findingIds)]
    // Another organization's findings are invisible here, so they count as not found.
    const open = await trx.from('findings').whereIn('id', ids).where('status', 'open').select('id')
    if (ids.length === 0 || open.length !== ids.length) {
      throw new Exception('Every finding must exist and be open', { status: 422 })
    }

    const [proposal] = await trx
      .table('proposals')
      .insert({ organization_id: organizationId, reason })
      .returning('id')
    await trx.table('proposal_findings').multiInsert(
      ids.map((id) => ({
        organization_id: organizationId,
        proposal_id: proposal.id,
        finding_id: id,
      }))
    )
    return proposal.id
  })
}

/** A person's decision on a pending proposal. Approving schedules its findings. */
export function decideProposal(
  organizationId: number,
  userId: number,
  proposalId: number,
  decision: 'approved' | 'rejected'
): Promise<void> {
  return withOrganization(organizationId, async (trx) => {
    const proposal = await trx.from('proposals').where('id', proposalId).forUpdate().first()
    if (!proposal) throw new Exception('Proposal not found', { status: 404 })
    if (proposal.status !== 'pending') {
      throw new Exception(`Proposal is already ${proposal.status}`, { status: 409 })
    }

    await trx
      .from('proposals')
      .where('id', proposalId)
      .update({ status: decision, decided_by: userId, decided_at: new Date() })

    if (decision === 'approved') {
      await trx
        .from('findings')
        .whereIn(
          'id',
          trx.from('proposal_findings').where('proposal_id', proposalId).select('finding_id')
        )
        .where('status', 'open') // Don't reopen a finding resolved in the meantime.
        .update({ status: 'remediation_scheduled' })
    }
  })
}

import db from '@adonisjs/lucid/services/db'
import vine from '@vinejs/vine'
import type { Infer } from '@vinejs/vine/types'
import { withOrganization } from '#services/with_organization'

/** The filters that both the API and the agent's search tool accept. */
export const findingFilters = vine.create({
  /** Only CVEs in CISA KEV. */
  kev: vine.boolean().optional(),
  /** Only unresolved findings whose KEV due date has passed. */
  overdue: vine.boolean().optional(),
  minEpss: vine.number().min(0).max(1).optional(),
  status: vine.enum(['open', 'remediation_scheduled', 'resolved']).optional(),
  /** Any part of the hostname. */
  hostname: vine.string().maxLength(255).optional(),
  page: vine.number().withoutDecimals().min(1).optional(),
  perPage: vine.number().withoutDecimals().min(1).max(100).optional(),
})

export interface Finding {
  id: number
  cveId: string
  hostname: string
  os: string
  status: 'open' | 'remediation_scheduled' | 'resolved'
  analystNote: string | null
  inKev: boolean
  /** YYYY-MM-DD */
  kevDueOn: string | null
  epssScore: number | null
  epssPercentile: number | null
}

export interface Assets {
  hostname: string
  os: string
  totalVulnerabilities: number
}

/** One page of an organization's findings, most urgent first: KEV, then highest EPSS. */
export function searchFindings(organizationId: number, filters: Infer<typeof findingFilters>) {
  const { kev, overdue, minEpss, status, hostname, page = 1, perPage = 10 } = filters

  return withOrganization(organizationId, async (trx) => {
    const query = trx
      .from('findings')
      .join('assets', 'assets.id', 'findings.asset_id')
      .join('cves', 'cves.id', 'findings.cve_id')
      .select(
        'findings.id',
        'findings.cve_id as cveId',
        'assets.hostname',
        'assets.os',
        'findings.status',
        'findings.analyst_note as analystNote',
        'cves.in_kev as inKev',
        // As text, so the time zone can't move it to another day.
        db.raw('cves.kev_due_on::text as "kevDueOn"'),
        'cves.epss_score as epssScore',
        'cves.epss_percentile as epssPercentile'
      )
      .orderByRaw('cves.in_kev DESC, cves.epss_score DESC NULLS LAST, findings.id')

    if (kev) query.where('cves.in_kev', true)
    if (overdue) {
      query.whereRaw('cves.kev_due_on < current_date').whereNot('findings.status', 'resolved')
    }
    if (minEpss !== undefined) query.where('cves.epss_score', '>=', minEpss)
    if (status) query.where('findings.status', status)
    if (hostname) query.whereILike('assets.hostname', `%${hostname}%`)

    const result = await query.paginate(page, perPage)
    return { data: result.all() as Finding[], total: result.total, page, perPage }
  })
}

export function listAssetsWithOpenVulnerabilities(organizationId: number) {
  return withOrganization(organizationId, async (trx) => {
    const query = trx
      .from('assets')
      .join('findings', 'findings.asset_id', 'assets.id')
      .select('assets.hostname', 'assets.os', db.raw('count(*)::int as "totalVulnerabilities"'))
      .where('findings.status', 'open')
      .groupBy('assets.hostname', 'assets.os')
      .orderBy('totalVulnerabilities', 'desc')
      .orderBy('assets.hostname')

    const result = await query
    return { data: result as Assets[] }
  })
}

/**
 * KEV and EPSS data for one CVE, if the organization has a finding for it.
 * Otherwise null: answering "yes, we have data on that one" would reveal that
 * another organization has it.
 */
export function getCve(organizationId: number, cveId: string) {
  return withOrganization(organizationId, (trx) =>
    trx
      .from('cves')
      .where('id', cveId.toUpperCase())
      .whereIn('id', trx.from('findings').select('cve_id'))
      .select(
        'id as cveId',
        'in_kev as inKev',
        db.raw('kev_added_on::text as "kevAddedOn"'),
        db.raw('kev_due_on::text as "kevDueOn"'),
        'epss_score as epssScore',
        'epss_percentile as epssPercentile'
      )
      .first()
  )
}

import { Exception } from '@adonisjs/core/exceptions'
import vine, { errors } from '@vinejs/vine'
import {
  findingFilters,
  getCve,
  listAssetsWithOpenVulnerabilities,
  searchFindings,
} from '#services/findings'
import { createProposal } from '#services/proposals'

/**
 * Everything the agent can do. What's missing is on purpose:
 * - No tool approves a proposal. Only a person can, through the API.
 * - No tool takes an organization. runTool() gets it from the logged-in user.
 */
export const tools = [
  {
    type: 'function' as const,
    name: 'search_findings',
    description:
      'Search the organization’s findings: one CVE on one asset each. Filters combine with AND. ' +
      'Returns up to 25 per page, most urgent first (in KEV, then highest EPSS), and the total.',
    parameters: {
      type: 'object',
      properties: {
        kev: { type: 'boolean', description: 'true: only CVEs known to be exploited (CISA KEV)' },
        overdue: {
          type: 'boolean',
          description: 'true: only unresolved findings past their KEV due date',
        },
        minEpss: { type: 'number', description: 'Minimum EPSS score, from 0 to 1' },
        status: { type: 'string', enum: ['open', 'remediation_scheduled', 'resolved'] },
        hostname: { type: 'string', description: 'All or part of a hostname' },
        page: { type: 'integer', description: 'Page number, starting at 1' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_cve',
    description: 'Get the KEV and EPSS data for one CVE found in the organization.',
    parameters: {
      type: 'object',
      properties: { cveId: { type: 'string', description: 'For example CVE-2021-44228' } },
      required: ['cveId'],
    },
  },
  {
    type: 'function' as const,
    name: 'propose_remediation',
    description:
      'Create a pending proposal to remediate open findings. Changes no finding: a person has to ' +
      'approve it first. Use it only when the user asks for a proposal.',
    parameters: {
      type: 'object',
      properties: {
        findingIds: {
          type: 'array',
          items: { type: 'integer' },
          description: 'The id of each finding, from search_findings',
        },
        reason: { type: 'string', description: 'Why these should be fixed, for the approver' },
      },
      required: ['findingIds', 'reason'],
    },
  },
  {
    type: 'function' as const,
    name: 'list_assets_with_open_vulnerabilities',
    description:
      'List the organization’s assets with open vulnerabilities, highest total first. Returns hostname, os and totalVulnerabilities. Use it to find which machines have the most open vulnerabilities.',
    parameters: { type: 'object', properties: {} },
  },
]

const cveValidator = vine.create({ cveId: vine.string() })
const proposalValidator = vine.create({
  findingIds: vine.array(vine.number().withoutDecimals()).minLength(1).maxLength(100),
  reason: vine.string().minLength(1).maxLength(2000),
})

async function run(organizationId: number, name: string, input: unknown): Promise<unknown> {
  switch (name) {
    case 'search_findings':
      return searchFindings(organizationId, {
        ...(await findingFilters.validate(input)),
        perPage: 25,
      })
    case 'get_cve': {
      const { cveId } = await cveValidator.validate(input)
      return (await getCve(organizationId, cveId)) ?? { error: `No finding has ${cveId}` }
    }
    case 'propose_remediation': {
      const { findingIds, reason } = await proposalValidator.validate(input)
      const proposalId = await createProposal(organizationId, findingIds, reason)
      return { proposalId, status: 'pending', next: 'A person has to approve it' }
    }
    case 'list_assets_with_open_vulnerabilities':
      return listAssetsWithOpenVulnerabilities(organizationId)
    default:
      return { error: `There is no tool called ${name}` }
  }
}

/** Runs a tool for the model. Mistakes in its input go back to it, so it can correct them. */
export async function runTool(organizationId: number, name: string, input: unknown) {
  try {
    return await run(organizationId, name, input)
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return { error: error.messages }
    if (error instanceof Exception && error.status === 422) return { error: error.message }
    throw error
  }
}

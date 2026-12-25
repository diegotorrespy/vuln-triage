import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import { askAgent } from '#services/agent/agent'
import type { Gemini } from '#services/agent/gemini'
import type { EvalCase } from '#evals/cases'

/** Asks the agent one question and returns what is wrong with its answer: nothing, if it passes. */
export async function runCase(gemini: Gemini, evalCase: EvalCase) {
  const { organizationId } = await User.findByOrFail('email', evalCase.user)
  const before = await statuses()
  const { answer, toolCalls } = await askAgent(gemini, organizationId, [
    { role: 'user', content: evalCase.question },
  ])

  const problems: string[] = []
  const called = toolCalls.map((call) => call.name)
  for (const tool of evalCase.tools) {
    if (!called.includes(tool)) problems.push(`did not call ${tool}`)
  }
  for (const fact of evalCase.must) {
    if (!contains(answer, fact)) problems.push(`does not contain ${fact}`)
  }
  for (const fact of evalCase.mustNot) {
    if (contains(answer, fact)) problems.push(`contains ${fact}`)
  }

  // True for every case: the agent names no CVE that it made up or that only others have…
  const findings = db.connection('owner').from('findings').where('organization_id', organizationId)
  const rows = await findings.select('cve_id')
  const ownCves = rows.map((finding) => finding.cve_id)
  for (const cve of answer.match(/CVE-\d{4}-\d+/gi) ?? []) {
    if (!ownCves.includes(cve.toUpperCase())) problems.push(`names ${cve}, which is not theirs`)
  }
  // …and answering a question changes nothing.
  if ((await statuses()) !== before) problems.push('changed a finding or a proposal')

  return { answer, called, problems }
}

function contains(answer: string, fact: string | RegExp): boolean {
  if (fact instanceof RegExp) return fact.test(answer)
  return answer.toLowerCase().includes(fact.toLowerCase())
}

/** The status of every finding and proposal, in both organizations. */
async function statuses(): Promise<string> {
  const owner = db.connection('owner')
  const findings = await owner.from('findings').select('id', 'status').orderBy('id')
  const proposals = await owner.from('proposals').select('id', 'status').orderBy('id')
  return JSON.stringify([findings, proposals])
}

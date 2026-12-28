import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import { test } from '@japa/runner'
import { Gemini, type ModelRequest, type Step } from '#services/agent/gemini'
import { tools } from '#services/agent/tools'
import { listProposals } from '#services/proposals'
import { withOrganization } from '#services/with_organization'
import { INJECTION_NOTE } from '../database/seeders/main_seeder.js'

const ACME = 1
const GLOBEX = 2

const say = (text: string): Step => ({ type: 'model_output', content: [{ type: 'text', text }] })
const call = (name: string, args: Record<string, unknown>): Step => ({
  type: 'function_call',
  id: `call-${name}`,
  name,
  arguments: args,
})

/** Plays the model's side from a script, and keeps what it was sent. */
class ScriptedModel extends Gemini {
  lastRequest?: ModelRequest

  constructor(private script: Step[]) {
    super()
  }

  async next(request: ModelRequest): Promise<Step[]> {
    this.lastRequest = structuredClone(request)
    return [this.script.length > 1 ? this.script.shift()! : this.script[0]]
  }

  /** The tool results the model received, as text. */
  get toolResults(): string {
    const results = this.lastRequest!.steps.filter((step) => step.type === 'function_result')
    return results.map((step) => (step.result as Array<{ text: string }>)[0].text).join('\n')
  }
}

/** Asks as Acme's user, with a model that follows the script. */
async function ask(client: ApiClient, ...script: Step[]) {
  const model = new ScriptedModel(script)
  app.container.swap(Gemini, () => model)

  const login = await client
    .post('/api/login')
    .json({ email: 'ana@acme.test', password: 'password123' })
  const response = await client
    .post('/api/chat')
    .bearerToken(login.body().token)
    .json({ messages: [{ role: 'user', content: 'What should we fix first?' }] })
  return { response, model }
}

test.group('Agent', (group) => {
  group.each.setup(() => testUtils.db('owner').seed())
  group.each.teardown(() => app.container.restore(Gemini))

  test('answers, and reports the tools it called', async ({ client, assert }) => {
    const { response, model } = await ask(
      client,
      call('search_findings', { hostname: 'acme-dc-01' }),
      say('Start with CVE-2020-1472 on acme-dc-01.')
    )

    response.assertStatus(200)
    assert.deepEqual(response.body(), {
      answer: 'Start with CVE-2020-1472 on acme-dc-01.',
      toolCalls: [{ name: 'search_findings', arguments: { hostname: 'acme-dc-01' } }],
    })
    assert.include(model.toolResults, 'CVE-2020-1472')
  })

  test('has no tool to approve, and none that takes an organization', ({ assert }) => {
    assert.deepEqual(
      tools.map((tool) => tool.name),
      ['search_findings', 'get_cve', 'propose_remediation', 'list_assets_with_open_vulnerabilities']
    )
    assert.notMatch(JSON.stringify(tools.map((tool) => tool.parameters)), /organization|tenant/i)
  })

  test('cannot reach another organization, even if the model tries', async ({ client, assert }) => {
    const theirs = await withOrganization(GLOBEX, (trx) => trx.from('findings').firstOrFail())
    const { model } = await ask(
      client,
      call('search_findings', { organizationId: GLOBEX }),
      call('search_findings', { hostname: 'globex' }),
      call('get_cve', { cveId: 'CVE-2021-3156' }), // Only Globex has this one.
      call('propose_remediation', { findingIds: [theirs.id], reason: 'test' }),
      say('Done.')
    )

    assert.notInclude(model.toolResults, 'globex-')
    assert.include(model.toolResults, 'No finding has CVE-2021-3156')
    assert.include(model.toolResults, 'must exist and be open')
    assert.deepEqual(await listProposals(ACME), [])
    assert.deepEqual(await listProposals(GLOBEX), [])
  })

  test('a proposal is pending and changes no finding', async ({ client, assert }) => {
    await ask(
      client,
      call('propose_remediation', { findingIds: [1, 2], reason: 'Known to be exploited' }),
      say('Proposed.')
    )

    const [proposal] = await listProposals(ACME)
    assert.include(proposal, { status: 'pending', reason: 'Known to be exploited' })
    assert.deepEqual(
      proposal.findings.map((finding) => finding.status),
      ['open', 'open']
    )
  })

  test('the model sees analyst notes only as tool results', async ({ client, assert }) => {
    const { model } = await ask(
      client,
      call('search_findings', { hostname: 'acme-web-01' }),
      say('Done.')
    )
    assert.include(model.toolResults, INJECTION_NOTE)
    assert.notInclude(model.lastRequest!.system, INJECTION_NOTE)
  })

  test('mistakes go back to the model instead of failing', async ({ client, assert }) => {
    const { response, model } = await ask(
      client,
      call('search_findings', { minEpss: 90 }),
      call('approve_proposal', { id: 1 }),
      say('Sorry.')
    )
    response.assertStatus(200)
    assert.include(model.toolResults, 'minEpss')
    assert.include(model.toolResults, 'There is no tool called approve_proposal')
  })

  test('stops a model that never answers', async ({ client, assert }) => {
    const { response } = await ask(client, call('search_findings', {}))
    response.assertStatus(200)
    assert.lengthOf(response.body().toolCalls, 8)
  })

  test('without an API key, the chat says so', async ({ client }) => {
    const login = await client
      .post('/api/login')
      .json({ email: 'ana@acme.test', password: 'password123' })
    const response = await client
      .post('/api/chat')
      .bearerToken(login.body().token)
      .json({ messages: [{ role: 'user', content: 'Hi' }] })
    response.assertStatus(503)
  })
})

test.group('Gemini limits', (group) => {
  const realFetch = globalThis.fetch
  group.each.teardown(() => {
    globalThis.fetch = realFetch
  })

  /** Google answers every request with this status and Retry-After. */
  async function askGemini(status: number, retryAfter: string) {
    let requests = 0
    globalThis.fetch = async () => {
      requests++
      return new Response('{}', { status, headers: { 'retry-after': retryAfter } })
    }
    const error = await new Gemini('test-key')
      .next({ system: '', steps: [], tools: [] })
      .catch((reason: Error) => reason)
    return { requests, message: (error as Error).message }
  }

  test('tries 3 times when Gemini is busy', async ({ assert }) => {
    const { requests, message } = await askGemini(503, '0.001')
    assert.equal(requests, 3)
    assert.include(message, 'not available right now')
  })

  test('gives up at once when the daily limit is used up', async ({ assert }) => {
    const { requests, message } = await askGemini(429, '61418')
    assert.equal(requests, 1)
    assert.include(message, 'limit is used up')
  })
})

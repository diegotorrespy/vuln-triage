import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import { test } from '@japa/runner'
import { SignJWT, UnsecuredJWT } from 'jose'
import type { Finding } from '#services/findings'
import { createProposal, type Proposal } from '#services/proposals'
import { withOrganization } from '#services/with_organization'
import env from '#start/env'

const ACME = 1
const GLOBEX = 2

async function login(client: ApiClient, email: string): Promise<string> {
  const response = await client.post('/api/login').json({ email, password: 'password123' })
  response.assertStatus(200)
  return response.body().token
}

/** Ids of an organization's open findings for one CVE. */
async function openFindings(organizationId: number, cveId: string): Promise<number[]> {
  const rows = await withOrganization(organizationId, (trx) =>
    trx.from('findings').where({ cve_id: cveId, status: 'open' })
  )
  return rows.map((row) => row.id)
}

test.group('API', (group) => {
  group.each.setup(async () => {
    await testUtils.db('owner').seed()
    // What the sync would have stored for two of the CVEs.
    const cves = db.connection('owner')
    await cves.from('cves').update({ in_kev: false, kev_due_on: null, epss_score: null })
    await cves
      .from('cves')
      .where('id', 'CVE-2021-44228')
      .update({ in_kev: true, kev_due_on: '2021-12-24', epss_score: 0.99 })
    await cves.from('cves').where('id', 'CVE-2024-3094').update({ epss_score: 0.9 })
  })

  test('login returns a token and the user’s organization', async ({ client, assert }) => {
    const response = await client
      .post('/api/login')
      .json({ email: 'ana@acme.test', password: 'password123' })
    response.assertStatus(200)
    assert.equal(response.body().organization, 'Acme Retail')
  })

  test('a wrong password is refused', async ({ client }) => {
    const response = await client
      .post('/api/login')
      .json({ email: 'ana@acme.test', password: 'wrong' })
    response.assertStatus(400)
  })

  test('every other endpoint needs a login', async ({ client }) => {
    const responses = await Promise.all([
      client.post('/api/chat'),
      client.get('/api/findings'),
      client.get('/api/proposals'),
      client.post('/api/proposals/1/approve'),
      client.post('/api/proposals/1/reject'),
    ])
    for (const response of responses) response.assertStatus(401)
  })

  test('forged and expired tokens are refused', async ({ client }) => {
    const bruno = { id: 2, organizationId: GLOBEX }
    const sign = (secret: string, expires: string) =>
      new SignJWT(bruno)
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime(expires)
        .sign(new TextEncoder().encode(secret))
    const appKey = env.get('APP_KEY').release()

    // Ana's real token, with the organization inside changed to Bruno's.
    const anas = await login(client, 'ana@acme.test')
    const [header, , signature] = anas.split('.')
    const changed = Buffer.from(JSON.stringify({ ...bruno, exp: 9999999999 })).toString('base64url')

    const tokens = {
      valid: await sign(appKey, '1 hour'),
      expired: await sign(appKey, '1 second ago'),
      otherKey: await sign('another-key-that-is-long-enough-to-use', '1 hour'),
      unsigned: new UnsecuredJWT(bruno).setExpirationTime('1 hour').encode(),
      changed: `${header}.${changed}.${signature}`,
    }
    for (const [name, token] of Object.entries(tokens)) {
      const response = await client.get('/api/findings').bearerToken(token)
      response.assertStatus(name === 'valid' ? 200 : 401)
    }
  })

  test('findings are paginated, most urgent first', async ({ client, assert }) => {
    const token = await login(client, 'ana@acme.test')
    const first = await client.get('/api/findings?perPage=20').bearerToken(token)
    const second = await client.get('/api/findings?perPage=20&page=2').bearerToken(token)

    assert.equal(first.body().total, 21)
    assert.lengthOf(first.body().data, 20)
    assert.lengthOf(second.body().data, 1)
    assert.include(first.body().data[0], {
      cveId: 'CVE-2021-44228',
      inKev: true,
      kevDueOn: '2021-12-24',
      epssScore: 0.99,
    })
  })

  test('findings can be filtered by KEV and EPSS', async ({ client, assert }) => {
    const token = await login(client, 'ana@acme.test')
    const cves = async (query: string) => {
      const response = await client.get(`/api/findings?${query}`).bearerToken(token)
      return response.body().data.map((finding: Finding) => finding.cveId)
    }

    assert.deepEqual(await cves('kev=true'), ['CVE-2021-44228', 'CVE-2021-44228'])
    assert.deepEqual(await cves('minEpss=0.9'), [
      'CVE-2021-44228',
      'CVE-2021-44228',
      'CVE-2024-3094',
    ])
    assert.deepEqual(await cves('minEpss=0.995'), [])
  })

  test('overdue means past the KEV due date and not resolved', async ({ client, assert }) => {
    const cves = db.connection('owner').from('cves')
    // Not due yet, so not overdue.
    await cves.where('id', 'CVE-2025-4123').update({ in_kev: true, kev_due_on: '2999-01-01' })
    const [first] = await openFindings(ACME, 'CVE-2021-44228')
    await withOrganization(ACME, (trx) =>
      trx.from('findings').where('id', first).update({ status: 'resolved' })
    )

    const token = await login(client, 'ana@acme.test')
    const response = await client.get('/api/findings?overdue=true').bearerToken(token)
    assert.deepEqual(
      response.body().data.map((finding: Finding) => [finding.cveId, finding.hostname]),
      [['CVE-2021-44228', 'acme-web-02']]
    )
  })

  test('invalid filters are refused', async ({ client }) => {
    const token = await login(client, 'ana@acme.test')
    const response = await client.get('/api/findings?minEpss=2').bearerToken(token)
    response.assertStatus(422)
  })

  test('approving schedules the proposal’s findings and records who and when', async ({
    client,
    assert,
  }) => {
    const id = await createProposal(ACME, await openFindings(ACME, 'CVE-2021-44228'), 'Exploited')
    const token = await login(client, 'ana@acme.test')
    const approval = await client.post(`/api/proposals/${id}/approve`).bearerToken(token)
    approval.assertStatus(200)

    const list = await client.get('/api/proposals').bearerToken(token)
    const [proposal]: Proposal[] = list.body().data
    assert.include(proposal, { id, status: 'approved', decidedBy: 'ana@acme.test' })
    assert.isNotNull(proposal.decidedAt)
    assert.deepEqual(
      proposal.findings.map((finding) => finding.status),
      ['remediation_scheduled', 'remediation_scheduled']
    )
    // Only this proposal's findings changed.
    const scheduled = await withOrganization(ACME, (trx) =>
      trx.from('findings').where('status', 'remediation_scheduled')
    )
    assert.lengthOf(scheduled, 2)
  })

  test('rejecting changes no finding, and a decision is final', async ({ client, assert }) => {
    const ids = await openFindings(ACME, 'CVE-2024-3094')
    const id = await createProposal(ACME, ids, 'Backdoor')
    const token = await login(client, 'ana@acme.test')
    const rejection = await client.post(`/api/proposals/${id}/reject`).bearerToken(token)
    rejection.assertStatus(200)
    assert.deepEqual(await openFindings(ACME, 'CVE-2024-3094'), ids)

    const approval = await client.post(`/api/proposals/${id}/approve`).bearerToken(token)
    approval.assertStatus(409)
    assert.deepEqual(await openFindings(ACME, 'CVE-2024-3094'), ids)
  })

  test('a user cannot read or change another organization’s data', async ({ client, assert }) => {
    const theirs = await openFindings(GLOBEX, 'CVE-2021-44228')
    const id = await createProposal(GLOBEX, theirs, 'Exploited')
    const token = await login(client, 'ana@acme.test')

    // The extra parameter is a deliberate attempt to pick the organization.
    const findings = await client
      .get(`/api/findings?perPage=100&organizationId=${GLOBEX}`)
      .bearerToken(token)
    assert.isTrue(findings.body().data.every((f: Finding) => f.hostname.startsWith('acme-')))

    const proposals = await client.get('/api/proposals').bearerToken(token)
    assert.deepEqual(proposals.body().data, [])

    for (const action of ['approve', 'reject']) {
      const response = await client.post(`/api/proposals/${id}/${action}`).bearerToken(token)
      response.assertStatus(404)
    }
    assert.deepEqual(await openFindings(GLOBEX, 'CVE-2021-44228'), theirs)
    await assert.rejects(() => createProposal(ACME, theirs, 'test'), /must exist and be open/)
  })
})

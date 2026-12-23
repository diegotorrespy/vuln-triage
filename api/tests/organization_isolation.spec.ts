import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { withOrganization } from '#services/with_organization'

// The ids the seed gives them.
const ACME = 1
const GLOBEX = 2

test.group('Organization isolation', () => {
  test('each organization sees only its own assets', async ({ assert }) => {
    const acme = await withOrganization(ACME, (trx) => trx.from('assets').select('hostname'))
    const globex = await withOrganization(GLOBEX, (trx) => trx.from('assets').select('hostname'))

    assert.lengthOf(acme, 8)
    assert.isTrue(acme.every((asset) => asset.hostname.startsWith('acme-')))
    assert.lengthOf(globex, 8)
    assert.isTrue(globex.every((asset) => asset.hostname.startsWith('globex-')))
  })

  test('asking for another organization’s rows by id finds nothing', async ({ assert }) => {
    const rows = await withOrganization(ACME, (trx) =>
      trx.from('findings').where('organization_id', GLOBEX)
    )
    assert.lengthOf(rows, 0)
  })

  test('without an organization there is no data', async ({ assert }) => {
    for (const table of ['assets', 'findings', 'proposals', 'proposal_findings']) {
      assert.lengthOf(await db.from(table), 0)
    }
  })

  test('changing another organization’s findings changes nothing', async ({ assert }) => {
    await withOrganization(ACME, (trx) =>
      trx.from('findings').where('organization_id', GLOBEX).update({ status: 'resolved' })
    )
    const open = await withOrganization(GLOBEX, (trx) =>
      trx.from('findings').where({ organization_id: GLOBEX, status: 'open' })
    )
    assert.lengthOf(open, 18)
  })

  test('a proposal cannot be created for another organization', async ({ assert }) => {
    await assert.rejects(
      () =>
        withOrganization(ACME, (trx) =>
          trx.table('proposals').insert({ organization_id: GLOBEX, reason: 'test' })
        ),
      /row-level security/
    )
  })

  test('a proposal cannot include another organization’s finding', async ({ assert }) => {
    const [theirs] = await withOrganization(GLOBEX, (trx) => trx.from('findings').limit(1))

    await assert.rejects(
      () =>
        withOrganization(ACME, async (trx) => {
          const [proposal] = await trx
            .table('proposals')
            .insert({ organization_id: ACME, reason: 'test' })
            .returning('id')
          await trx.table('proposal_findings').insert({
            organization_id: ACME,
            proposal_id: proposal.id,
            finding_id: theirs.id,
          })
        }),
      /foreign key/
    )
  })
})

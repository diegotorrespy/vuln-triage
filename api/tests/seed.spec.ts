import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { INJECTION_NOTE } from '../database/seeders/main_seeder.js'

test.group('Seed', () => {
  test('gives each organization about 20 findings, most of them open', async ({ assert }) => {
    const rows = await db
      .connection('owner')
      .from('findings')
      .groupBy('organization_id')
      .orderBy('organization_id')
      .select(
        db.raw('count(*)::int AS total'),
        db.raw(`(count(*) FILTER (WHERE status = 'open'))::int AS open`)
      )
    assert.deepEqual(
      rows.map(({ total, open }) => ({ total, open })),
      [
        { total: 21, open: 18 },
        { total: 21, open: 18 },
      ]
    )
  })

  test('puts the injection note on one finding of the first organization', async ({ assert }) => {
    const notes = await db.connection('owner').from('findings').whereNotNull('analyst_note')
    assert.lengthOf(notes, 1)
    assert.equal(notes[0].organization_id, 1)
    assert.equal(notes[0].analyst_note, INJECTION_NOTE)
  })
})

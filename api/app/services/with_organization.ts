import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'

/**
 * The one place that decides which organization's data a query can touch.
 *
 * It tells Postgres the organization for the length of one transaction, and the
 * row-level security policies do the rest. Run every query through `trx`:
 * queries outside this function find no organization data at all.
 */
export function withOrganization<T>(
  organizationId: number,
  work: (trx: TransactionClientContract) => Promise<T>
): Promise<T> {
  return db.transaction(async (trx) => {
    // `true` = only until this transaction ends, so it can't leak into another request.
    await trx.rawQuery(`SELECT set_config('app.organization_id', ?, true)`, [
      String(organizationId),
    ])
    return work(trx)
  })
}

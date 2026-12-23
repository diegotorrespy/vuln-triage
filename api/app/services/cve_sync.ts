import db from '@adonisjs/lucid/services/db'
import vine from '@vinejs/vine'
import { fetchJson } from '#services/fetch_json'

/**
 * Fills in the CVEs our findings mention, from two public sources.
 *
 * Both functions download and check everything first, then save it with a single
 * UPDATE. If anything fails, the data from the last good sync stays as it was.
 * Running them again just writes the same values.
 */

const KEV_URL =
  'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json'
const EPSS_URL = 'https://api.first.org/data/v1/epss'
/** EPSS returns at most 100 CVEs per request by default. */
const EPSS_BATCH_SIZE = 100

const day = () => vine.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const kevValidator = vine.create({
  count: vine.number(),
  vulnerabilities: vine
    .array(vine.object({ cveID: vine.string(), dateAdded: day(), dueDate: day() }))
    .minLength(1),
})

const epssValidator = vine.create({
  data: vine.array(
    vine.object({
      cve: vine.string(),
      epss: vine.number().min(0).max(1),
      percentile: vine.number().min(0).max(1),
    })
  ),
})

/** The API's own database login can only read CVEs, so the sync uses the owner's. */
const owner = () => db.connection('owner')

/** Marks which of our CVEs are in CISA's catalog. Returns how many are. */
export async function syncKev(): Promise<number> {
  const catalog = await kevValidator.validate(await fetchJson(KEV_URL))
  if (catalog.count !== catalog.vulnerabilities.length) {
    throw new Error('The KEV catalog is incomplete: its count does not match its entries')
  }

  // LEFT JOIN: a CVE that isn't in the catalog (any more) is set to "not in KEV".
  const { rows } = await owner().rawQuery(
    `UPDATE cves
     SET in_kev = kev."cveID" IS NOT NULL, kev_added_on = kev."dateAdded", kev_due_on = kev."dueDate"
     FROM cves AS ours
     LEFT JOIN json_to_recordset(?) AS kev("cveID" text, "dateAdded" date, "dueDate" date)
       ON kev."cveID" = ours.id
     WHERE cves.id = ours.id
     RETURNING cves.in_kev`,
    [JSON.stringify(catalog.vulnerabilities)]
  )
  return rows.filter((row: { in_kev: boolean }) => row.in_kev).length
}

/** Updates the EPSS scores of our CVEs. Returns how many got one. */
export async function syncEpss(): Promise<number> {
  const cves = await owner().from('cves').select('id').orderBy('id')
  const ids: string[] = cves.map((cve) => cve.id)

  const scores = []
  for (let start = 0; start < ids.length; start += EPSS_BATCH_SIZE) {
    const batch = ids.slice(start, start + EPSS_BATCH_SIZE)
    const { data } = await epssValidator.validate(
      await fetchJson(`${EPSS_URL}?cve=${batch.join(',')}`)
    )
    scores.push(...data)
  }

  // A CVE that EPSS didn't return keeps the score it had.
  const { rowCount } = await owner().rawQuery(
    `UPDATE cves
     SET epss_score = new.epss, epss_percentile = new.percentile
     FROM json_to_recordset(?) AS new(cve text, epss double precision, percentile double precision)
     WHERE cves.id = new.cve`,
    [JSON.stringify(scores)]
  )
  return rowCount
}

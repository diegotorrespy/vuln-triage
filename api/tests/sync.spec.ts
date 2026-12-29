import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { syncEpss, syncKev } from '#services/cve_sync'
import { fetchJson } from '#services/fetch_json'

const LOG4SHELL = 'CVE-2021-44228'
const XZ = 'CVE-2024-3094'

const kevEntry = { cveID: LOG4SHELL, dateAdded: '2021-12-10', dueDate: '2021-12-24' }
const kevCatalog = { count: 1, vulnerabilities: [kevEntry] }
// The real API sends numbers as text.
const epssScores = { data: [{ cve: XZ, epss: '0.909', percentile: '0.9981' }] }

const allCves = () =>
  db
    .connection('owner')
    .from('cves')
    .orderBy('id')
    .select('*', db.raw('kev_added_on::text'), db.raw('kev_due_on::text'))
async function cve(id: string) {
  const rows = await allCves()
  return rows.find((row) => row.id === id)
}

test.group('Sync', (group) => {
  const realFetch = globalThis.fetch
  let requests: string[] = []

  /** Replaces the network: each request gets the next response, and the last one repeats. */
  function respondWith(...responses: Response[]) {
    requests = []
    globalThis.fetch = async (url) => {
      requests.push(String(url))
      const response = responses.length > 1 ? responses.shift()! : responses[0]
      return response.clone() // A response can only be read once.
    }
  }
  const json = (body: unknown) => Response.json(body)
  /** An error that asks to wait, but not long enough to slow the tests down. */
  const status = (code: number, retryAfter = '0.001') =>
    new Response('', { status: code, headers: { 'retry-after': retryAfter } })

  group.each.teardown(() => {
    globalThis.fetch = realFetch
  })

  test('KEV: stores the dates, and unmarks CVEs that left the catalog', async ({ assert }) => {
    await db.connection('owner').from('cves').where('id', XZ).update({ in_kev: true })
    respondWith(json(kevCatalog))

    assert.equal(await syncKev(), 1)
    assert.include(await cve(LOG4SHELL), {
      in_kev: true,
      kev_added_on: '2021-12-10',
      kev_due_on: '2021-12-24',
    })
    assert.include(await cve(XZ), { in_kev: false })
  })

  test('EPSS: asks for all CVEs in one request', async ({ assert }) => {
    respondWith(json(epssScores))

    assert.equal(await syncEpss(), 1)
    assert.lengthOf(requests, 1)
    const cves = await allCves()
    assert.lengthOf(requests[0].split(','), cves.length)
    assert.include(await cve(XZ), { epss_score: 0.909, epss_percentile: 0.9981 })
  })

  test('EPSS: splits more than 100 CVEs into several requests', async ({ assert }) => {
    const extra = Array.from({ length: 100 }, (_, i) => ({ id: `CVE-1999-${1000 + i}` }))
    await db.connection('owner').table('cves').multiInsert(extra)
    respondWith(json(epssScores))
    await syncEpss()
    await db.connection('owner').from('cves').whereLike('id', 'CVE-1999-%').delete()

    assert.lengthOf(requests, 2)
    assert.lengthOf(requests[0].split(','), 100)
  })

  test('running it twice gives the same result', async ({ assert }) => {
    respondWith(json(kevCatalog))
    await syncKev()
    respondWith(json(epssScores))
    await syncEpss()
    const before = await allCves()

    respondWith(json(kevCatalog))
    await syncKev()
    respondWith(json(epssScores))
    await syncEpss()
    assert.deepEqual(await allCves(), before)
  })

  test('a failed or incomplete download keeps the previous data', async ({ assert }) => {
    respondWith(json(kevCatalog))
    await syncKev()
    respondWith(json(epssScores))
    await syncEpss()
    const before = await allCves()

    const badResponses = [
      status(403),
      json({}),
      json({ count: 0, vulnerabilities: [] }),
      json({ count: 1800, vulnerabilities: [kevEntry] }),
      json({ data: [{ cve: XZ, epss: 'oops', percentile: '1' }] }),
    ]
    for (const response of badResponses) {
      respondWith(response)
      await assert.rejects(() => syncKev())
    }
    for (const response of [status(403), json({}), badResponses[4]]) {
      respondWith(response)
      await assert.rejects(() => syncEpss())
    }

    // A valid answer that lacks our CVEs doesn't erase their scores either.
    respondWith(json({ data: [] }))
    await syncEpss()
    assert.deepEqual(await allCves(), before)
  })

  test('retries 429 and 5xx, then succeeds', async ({ assert }) => {
    respondWith(status(429), status(503), json({ ok: true }))
    assert.deepEqual(await fetchJson('https://example.test'), { ok: true })
    assert.lengthOf(requests, 3)
  })

  test('gives up after 3 attempts', async ({ assert }) => {
    respondWith(status(500))
    await assert.rejects(() => fetchJson('https://example.test'), /HTTP 500/)
    assert.lengthOf(requests, 3)
  })

  test('does not retry an error that will not pass', async ({ assert }) => {
    respondWith(status(404))
    await assert.rejects(() => fetchJson('https://example.test'), /HTTP 404/)
    assert.lengthOf(requests, 1)
  })

  test('waits as long as Retry-After asks', async ({ assert }) => {
    respondWith(status(429, '1'), json({ ok: true }))
    const start = performance.now()
    await fetchJson('https://example.test')
    assert.isAbove(performance.now() - start, 950)
  })
})

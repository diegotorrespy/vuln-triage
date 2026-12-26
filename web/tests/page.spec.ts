import { expect, test, type Page } from '@playwright/test'

/**
 * Uses the page like a person would, in a real browser.
 *
 * The findings come from the real API and the development database, so run
 * `npm run seed` and `npm run sync` first. The chat and the proposals get
 * scripted answers instead, so the tests need no Gemini key and change no data.
 */

const rows = (page: Page) => page.locator('tbody tr')

async function ask(page: Page, question: string) {
  await page.getByLabel('Question').fill(question)
  await page.getByRole('button', { name: 'Send' }).click()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ana' }).click()
})

test('findings can be paged and filtered', async ({ page }) => {
  await expect(page.getByText('Page 1 of 3 (21 findings)')).toBeVisible()
  await expect(rows(page)).toHaveCount(10)

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Page 2 of 3')).toBeVisible()

  // A filter starts again from the first page.
  await page.getByLabel('KEV only').check()
  await expect(page.getByText('Page 1 of')).toBeVisible()
  await expect(page.getByText('(21 findings)')).toBeHidden()
  await expect(rows(page).filter({ hasNotText: 'KEV, due' })).toHaveCount(0)
  await expect(rows(page).first()).toBeVisible()

  await page.getByLabel('EPSS at least').fill('1')
  await expect(page.getByText('No findings match these filters.')).toBeVisible()
})

test('the chat shows the answer and the tools it used', async ({ page }) => {
  await page.route('**/api/chat', (route) =>
    route.fulfill({
      json: {
        answer: 'Fix acme-web-01 first.',
        toolCalls: [{ name: 'search_findings', arguments: { kev: true } }],
      },
    })
  )
  await ask(page, 'What should we fix first?')

  await expect(page.getByText('Fix acme-web-01 first.')).toBeVisible()
  await expect(page.getByText('search_findings({"kev":true})')).toBeVisible()
})

test('a failed question shows why and can be sent again', async ({ page }) => {
  await page.route('**/api/chat', (route) =>
    route.fulfill({ status: 503, json: { message: 'Gemini is not available' } })
  )
  await ask(page, 'What should we fix first?')

  await expect(page.getByText('Gemini is not available')).toBeVisible()
  await expect(page.getByLabel('Question')).toHaveValue('What should we fix first?')
})

test('a person approves a proposal', async ({ page }) => {
  const proposal = { id: 7, reason: 'In KEV', status: 'pending', decidedBy: null, findings: [] }
  await page.route('**/api/proposals', (route) => route.fulfill({ json: { data: [proposal] } }))
  await page.route('**/api/proposals/7/approve', (route) => {
    proposal.status = 'approved'
    return route.fulfill({ json: {} })
  })
  // Log in again, so the page asks for the proposals above.
  await page.getByRole('button', { name: 'Bruno' }).click()

  await page.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('approved')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approve' })).toBeHidden()
})

test('switching user leaves nothing of the previous one', async ({ page }) => {
  await page.route('**/api/chat', (route) =>
    route.fulfill({ json: { answer: 'Fix acme-web-01 first.', toolCalls: [] } })
  )
  await ask(page, 'What should we fix first?')
  await expect(page.getByText('acme-').first()).toBeVisible()

  await page.getByRole('button', { name: 'Bruno' }).click()
  await expect(page.getByText('globex-').first()).toBeVisible()
  await expect(page.getByText('acme-')).toHaveCount(0)
})

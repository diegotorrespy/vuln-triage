import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  // Uses the installed Google Chrome, so there is no browser to download.
  use: { baseURL: 'http://localhost:3000', channel: 'chrome' },
  // Uses the app if it's already running. Otherwise starts it, and stops it at the end.
  webServer: {
    command: 'npm run dev --prefix ..',
    // Goes through the page to the API, so it only answers when both are ready.
    url: 'http://localhost:3000/api/findings',
    reuseExistingServer: true,
  },
})

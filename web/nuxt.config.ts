import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  // Everything is behind the login, so there is nothing to render on the server.
  ssr: false,
  // The browser only talks to Nuxt, which passes /api on to AdonisJS. So no CORS is needed.
  routeRules: { '/api/**': { proxy: 'http://localhost:3333/api/**' } },
  css: ['~/main.css'],
  vite: { plugins: [tailwindcss()] },
  app: {
    head: {
      title: 'Vuln Triage',
      htmlAttrs: { lang: 'en' },
      bodyAttrs: { class: 'bg-slate-100 text-sm text-slate-800' },
    },
  },
  // So that `npm run typecheck` also reads the browser tests.
  typescript: { nodeTsConfig: { include: ['../playwright.config.ts', '../tests/**/*'] } },
  telemetry: false,
})

import env from '#start/env'
import { defineConfig } from '@adonisjs/lucid'

const server = {
  host: env.get('DB_HOST'),
  port: env.get('DB_PORT'),
  database: env.get('DB_DATABASE'),
}

/** One database, two logins: what each one may do is decided in the migration. */
export default defineConfig({
  connection: 'app',
  connections: {
    // The default. Restricted: row-level security limits it to one organization at a time.
    app: {
      client: 'pg',
      connection: {
        ...server,
        user: env.get('DB_USER'),
        password: env.get('DB_PASSWORD').release(),
      },
    },
    // Sees everything, so the API never uses it. For migrations, seed, sync, evals and tests.
    owner: {
      client: 'pg',
      connection: {
        ...server,
        user: env.get('DB_OWNER_USER'),
        password: env.get('DB_OWNER_PASSWORD').release(),
      },
      migrations: { paths: ['database/migrations'] },
      schemaGeneration: { enabled: false },
    },
  },
})

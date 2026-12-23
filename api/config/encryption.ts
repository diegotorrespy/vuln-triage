import env from '#start/env'
import { defineConfig, drivers } from '@adonisjs/core/encryption'

/** AdonisJS needs this to start, even though the app encrypts nothing itself. */
export default defineConfig({
  default: 'gcm',
  list: { gcm: drivers.aes256gcm({ id: 'gcm', keys: [env.get('APP_KEY')] }) },
})

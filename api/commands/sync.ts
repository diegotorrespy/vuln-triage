import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class Sync extends BaseCommand {
  static commandName = 'sync'
  static description = 'Update our CVEs from CISA KEV and FIRST EPSS'
  static options: CommandOptions = { startApp: true }

  async run() {
    const { syncEpss, syncKev } = await import('#services/cve_sync')

    // One source being down doesn't stop the other.
    await this.report('CISA KEV', 'CVEs are known to be exploited', syncKev)
    await this.report('FIRST EPSS', 'CVEs got a score', syncEpss)
  }

  private async report(source: string, result: string, sync: () => Promise<number>) {
    try {
      this.logger.success(`${source}: ${await sync()} ${result}`)
    } catch (error) {
      const { message } = error as Error
      this.logger.error(`${source} failed, keeping the previous data. ${message}`)
      this.exitCode = 1
    }
  }
}

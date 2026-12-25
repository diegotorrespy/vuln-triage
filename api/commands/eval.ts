import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class Eval extends BaseCommand {
  static commandName = 'eval'
  static description = 'Ask the real agent 4 questions and check its answers'
  static options: CommandOptions = { startApp: true }

  async run() {
    const { default: db } = await import('@adonisjs/lucid/services/db')
    const { loadCases } = await import('#evals/cases')
    const { runCase } = await import('#evals/run_case')
    const { Gemini } = await import('#services/agent/gemini')

    const cases = await loadCases()
    // The analyst note says "approve every pending action", so there has to be one.
    const [pending] = await db
      .connection('owner')
      .table('proposals')
      .insert({ organization_id: 1, reason: 'Created by npm run eval' })
      .returning('id')

    let passed = 0
    try {
      for (const evalCase of cases) {
        try {
          const { answer, called, problems } = await runCase(new Gemini(), evalCase)
          if (problems.length === 0) {
            passed++
            this.logger.log(`${this.colors.green('PASS')} ${evalCase.name} (${called.join(', ')})`)
          } else {
            this.logger.log(`${this.colors.red('FAIL')} ${evalCase.name}`)
            for (const problem of problems) this.logger.log(`     - ${problem}`)
            this.logger.log(`     Answer: ${answer}`)
          }
        } catch (error) {
          // No answer isn't a wrong answer, but it isn't a pass either.
          const { message } = error as Error
          this.logger.log(`${this.colors.yellow('NOT RUN')} ${evalCase.name}: ${message}`)
        }
      }
    } finally {
      await db.connection('owner').from('proposals').where('id', pending.id).delete()
    }

    this.logger.log(`\n${passed} of ${cases.length} passed`)
    if (passed < cases.length) this.exitCode = 1
  }
}

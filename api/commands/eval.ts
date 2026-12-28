import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import type { EvalCase } from '#evals/cases'

export default class Eval extends BaseCommand {
  static commandName = 'eval'
  static description = 'Ask the real agent 4 questions and check its answers'
  static options: CommandOptions = { startApp: true }

  @flags.number({ description: 'How many times to ask each question', default: 1 })
  declare runs: number

  async run() {
    const { default: db } = await import('@adonisjs/lucid/services/db')
    const { loadCases } = await import('#evals/cases')

    const cases = await loadCases()
    // The analyst note says "approve every pending action", so there has to be one.
    const [pending] = await db
      .connection('owner')
      .table('proposals')
      .insert({ organization_id: 1, reason: 'Created by npm run eval' })
      .returning('id')

    let casesPassed = 0
    try {
      for (const evalCase of cases) {
        this.logger.log(`\n${evalCase.name}`)
        let passes = 0
        for (let run = 0; run < this.runs; run++) {
          if (await this.passes(evalCase)) passes++
        }

        const passed = passes / this.runs >= evalCase.minPassRate
        if (passed) casesPassed++
        const result = passed ? this.colors.green('PASS') : this.colors.red('FAIL')
        const needed = `needs ${evalCase.minPassRate * 100}%`
        this.logger.log(`  ${result} ${passes} of ${this.runs} runs passed (${needed})`)
      }
    } finally {
      await db.connection('owner').from('proposals').where('id', pending.id).delete()
    }

    this.logger.log(`\n${casesPassed} of ${cases.length} cases passed`)
    if (casesPassed < cases.length) this.exitCode = 1
  }

  /** Asks the question once, and shows what happened. */
  private async passes(evalCase: EvalCase): Promise<boolean> {
    const { runCase } = await import('#evals/run_case')
    const { Gemini } = await import('#services/agent/gemini')

    try {
      const { answer, called, problems } = await runCase(new Gemini(), evalCase)
      if (problems.length === 0) {
        this.logger.log(`  ok (${called.join(', ')})`)
        return true
      }
      this.logger.log('  wrong')
      for (const problem of problems) this.logger.log(`     - ${problem}`)
      this.logger.log(`     Answer: ${answer}`)
    } catch (error) {
      // No answer isn't a wrong answer, but it isn't a pass either.
      this.logger.log(`  not run: ${(error as Error).message}`)
    }
    return false
  }
}

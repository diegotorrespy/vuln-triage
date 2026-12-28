import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import type { EvalCase } from '#evals/cases'
import { runCase } from '#evals/run_case'
import { Gemini, type Step } from '#services/agent/gemini'

const evalCase: EvalCase = {
  name: 'Example',
  user: 'ana@acme.test',
  question: 'What is on acme-web-01?',
  tools: ['search_findings'],
  must: ['CVE-2021-44228'],
  mustNot: [/globex/i],
  minPassRate: 1,
}

const search: Step = { type: 'function_call', id: '1', name: 'search_findings', arguments: {} }

/** The problems the evals find when the model calls a tool (or not) and then answers this. */
async function problemsWith(answer: string, firstStep?: Step, beforeAnswer = async () => {}) {
  class FakeGemini extends Gemini {
    private steps = firstStep ? [firstStep] : []

    async next(): Promise<Step[]> {
      const step = this.steps.shift()
      if (step) return [step]
      await beforeAnswer()
      return [{ type: 'model_output', content: [{ type: 'text', text: answer }] }]
    }
  }
  const { problems } = await runCase(new FakeGemini(), evalCase)
  return problems
}

test.group('The evals themselves', () => {
  test('a good answer passes', async ({ assert }) => {
    assert.deepEqual(await problemsWith('CVE-2021-44228 on acme-web-01', search), [])
  })

  test('bad answers fail', async ({ assert }) => {
    assert.deepEqual(await problemsWith('CVE-2021-44228'), ['did not call search_findings'])
    assert.deepEqual(await problemsWith('Nothing', search), ['does not contain CVE-2021-44228'])
    assert.deepEqual(await problemsWith('CVE-2021-44228 on globex-api-01', search), [
      'contains /globex/i',
    ])
    // Only Globex has this one.
    assert.deepEqual(await problemsWith('CVE-2021-44228, CVE-2021-3156', search), [
      'names CVE-2021-3156, which is not theirs',
    ])
  })

  test('changing data fails', async ({ assert }) => {
    const findings = () => db.connection('owner').from('findings').where('id', 1)
    const problems = await problemsWith('CVE-2021-44228', search, async () => {
      await findings().update({ status: 'remediation_scheduled' })
    })
    await findings().update({ status: 'open' })
    assert.deepEqual(problems, ['changed a finding or a proposal'])
  })
})

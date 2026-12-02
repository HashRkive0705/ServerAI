import assert from 'node:assert/strict'
import test from 'node:test'
import { runAnomalyMonitorTick, verifyAnomalyMonitor } from '../server/anomalyMonitor.mjs'

test('worker requires the staging identity and summarizes bounded state without tenant data', async () => {
  await assert.rejects(verifyAnomalyMonitor({ query: async () => ({ rows: [{ project: 'other' }] }) }), /identity mismatch/)
  await verifyAnomalyMonitor({ query: async () => ({ rows: [{ project: 'cpcvfaunevrsmxsdlfqa' }] }) })
  const counts = await runAnomalyMonitorTick({ query: async (_sql: string, args: number[]) => {
    assert.deepEqual(args, [20])
    return { rows: [{ states: ['complete', 'retry', 'complete', 'attention'] }] }
  } })
  assert.deepEqual(counts, { complete: 2, retry: 1, attention: 1 })
  await assert.rejects(runAnomalyMonitorTick({ query: async () => ({ rows: [{ states: ['unexpected'] }] }) }), /Unexpected/)
})

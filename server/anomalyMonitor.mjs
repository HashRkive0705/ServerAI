export async function verifyAnomalyMonitor(client) {
  const { rows } = await client.query('SELECT haysa_private.anomaly_monitor_project() AS project')
  if (rows[0]?.project !== 'cpcvfaunevrsmxsdlfqa') throw new Error('Anomaly monitor staging identity mismatch')
}

export async function runAnomalyMonitorTick(client) {
  const { rows } = await client.query('SELECT haysa_private.run_anomaly_monitor_tick($1) AS states', [20])
  const states = rows[0]?.states
  if (!Array.isArray(states) || states.some(state => !['complete', 'retry', 'attention'].includes(state))) {
    throw new Error('Unexpected anomaly monitor result')
  }
  const totals = { complete: 0, retry: 0, attention: 0 }
  for (const state of states) totals[state]++
  return totals
}

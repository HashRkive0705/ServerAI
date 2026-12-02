import { readFile } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { Client } from 'pg'
import { runAnomalyMonitorTick, verifyAnomalyMonitor } from './anomalyMonitor.mjs'

const { HAYSA_ANOMALY_MONITOR_ENABLED, PGHOST, PGUSER, PGPASSWORD, PGSSLROOTCERT } = process.env
if (HAYSA_ANOMALY_MONITOR_ENABLED !== '1' ||
  !/^aws-[0-9]+-[a-z0-9-]+.pooler.supabase.com$/.test(PGHOST ?? '') ||
  !/^haysa_anomaly_[a-z0-9_]+.cpcvfaunevrsmxsdlfqa$/.test(PGUSER ?? '') ||
  !PGPASSWORD || !PGSSLROOTCERT) {
  process.stderr.write('Anomaly monitor disabled or missing the approved staging worker configuration.\n')
  process.exit(2)
}

const controller = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => controller.abort())
while (!controller.signal.aborted) {
  let client
  try {
    client = new Client({
      host: PGHOST, user: PGUSER, password: PGPASSWORD, port: 5432, database: 'postgres',
      ssl: { rejectUnauthorized: true, ca: await readFile(PGSSLROOTCERT, 'utf8') },
      connectionTimeoutMillis: 5_000, statement_timeout: 20_000
    })
    client.on('error', () => {})
    await client.connect()
    await verifyAnomalyMonitor(client)
    const totals = await runAnomalyMonitorTick(client)
    process.stdout.write(JSON.stringify({ event: 'anomaly_monitor_tick', ...totals }) + '\n')
  } catch {
    process.stderr.write('Anomaly monitor tick failed. Check the staging worker connection and role.\n')
  } finally {
    await client?.end().catch(() => {})
  }
  await pause(120_000, undefined, { signal: controller.signal }).catch(() => {})
}

import { createHash } from 'node:crypto'

const reportSql = 'SELECT public.serverai_sandbox_merchant_reconciliation($1,$2,$3,$4) AS report'

// Supply a manager-scoped connection. A future sink must upsert by key
// and ignore snapshots older than its stored observedAt.
export function createSandboxRecoveryAlert({ scope, query, upsert }) {
  const { mode, venueId, provider, merchantId, currency } = scope ?? {}
  if (mode !== 'sandbox' || typeof venueId !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(venueId) ||
      ![provider, merchantId].every((value, i) => typeof value === 'string' &&
        value.trim() && value.length <= (i === 0 ? 64 : 160)) ||
      typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
      typeof query !== 'function' || typeof upsert !== 'function') {
    throw new TypeError('Authorized sandbox alert scope and sink required')
  }
  const key = createHash('sha256')
    .update(JSON.stringify(['sandbox-payment-recovery', venueId.toLowerCase(), provider, merchantId, currency]))
    .digest('hex')
  return async () => {
    let report
    try {
      const { rows } = await query(reportSql, [venueId, provider, merchantId, currency])
      report = rows[0]?.report
    } catch {
      return { state: 'unavailable' }
    }
    const { rejected_deliveries: rejected, exhausted_deliveries: exhausted, evaluated_at: observedAt } = report ?? {}
    if (report?.currency !== currency || ![rejected, exhausted].every(n => Number.isSafeInteger(n) && n >= 0) ||
        typeof observedAt !== 'string' || !Number.isFinite(Date.parse(observedAt))) {
      return { state: 'invalid_report' }
    }
    try {
      const confirmed = await upsert({
        key, observedAt: new Date(observedAt).toISOString(),
        state: rejected || exhausted ? 'open' : 'clear', rejected, exhausted
      })
      return { state: confirmed === true ? 'acknowledged' : 'unavailable' }
    } catch {
      return { state: 'unavailable' }
    }
  }
}

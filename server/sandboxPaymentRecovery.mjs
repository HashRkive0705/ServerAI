const recoverySql = 'SELECT haysa_private.recover_sandbox_payment_events($1,$2,$3) AS processed'

export function createSandboxPaymentRecovery({ adapter, limit = 10, query }) {
  if (adapter?.mode !== 'sandbox' || typeof adapter.provider !== 'string' ||
      !adapter.provider.trim() || adapter.provider.length > 64 ||
      typeof adapter.merchantId !== 'string' || !adapter.merchantId.trim() || adapter.merchantId.length > 160 ||
      !Number.isInteger(limit) || limit < 1 || limit > 20 || typeof query !== 'function') {
    throw new TypeError('A sandbox adapter, bounded batch and ledger connection are required')
  }
  const params = [adapter.provider, adapter.merchantId, limit]
  return async () => {
    try {
      const { rows } = await query(recoverySql, [...params])
      const processed = rows[0]?.processed
      if (Number.isInteger(processed) && processed >= 0 && processed <= limit) {
        return { state: 'completed', processed }
      }
    } catch {
      // No delivery or merchant details leave this operation on failure.
    }
    return { state: 'unavailable' }
  }
}

const retryable = new Set(['40001', '40P01'])
const connectionErrors = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT', '57P01'])
const ledgerSql = `SELECT haysa_private.record_sandbox_payment_event(
  $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
) AS outcome`
const receiptSql = 'SELECT haysa_private.sandbox_payment_event_receipt($1,$2,$3,$4,$5) AS outcome'
const queueSql = 'SELECT haysa_private.enqueue_sandbox_payment_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS outcome'
const recorded = new Set(['pending', 'failed', 'paid', 'partially_refunded', 'refunded', 'stale_evidence'])

// The process supplies a fixed sandbox adapter and an autocommit, ledger-only connection.
// A delivery is acknowledged only once the database statement has succeeded.
export function createSandboxPaymentIngestion({ adapter, query }) {
  if (adapter?.mode !== 'sandbox' || !adapter.provider || !adapter.merchantId ||
      typeof adapter.verify !== 'function' || typeof query !== 'function') {
    throw new TypeError('Sandbox adapter and ledger connection required')
  }
  return async packet => {
    let verified
    try {
      verified = await adapter.verify(packet)
    } catch {
      return { acknowledged: false, reason: 'unverified_delivery' }
    }
    const evidence = verified?.evidence
    if (!evidence || evidence.mode !== 'sandbox' || evidence.provider !== adapter.provider ||
        evidence.merchantId !== adapter.merchantId) {
      return { acknowledged: false, reason: 'unverified_delivery' }
    }
    const { eventId, providerPaymentId, currency, amount, status, refundedAmount } = evidence
    if (![eventId, providerPaymentId].every(id => typeof id === 'string' && id.length > 0 && id.length <= 160) ||
        typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
        !Number.isSafeInteger(amount) || amount < 1 || !Number.isSafeInteger(refundedAmount) ||
        refundedAmount < 0 || refundedAmount > amount || !['pending', 'paid', 'failed'].includes(status) ||
        typeof verified.bodySha256 !== 'string' || !/^[a-f0-9]{64}$/.test(verified.bodySha256)) {
      return { acknowledged: false, reason: 'invalid_evidence' }
    }
    const params = ['sandbox', adapter.provider, adapter.merchantId, providerPaymentId,
      eventId, verified.bodySha256, currency, amount, status, refundedAmount]
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await query(ledgerSql, params)
        const outcome = result.rows[0]?.outcome
        if (outcome !== 'duplicate' && !recorded.has(outcome)) {
          return { acknowledged: false, reason: 'ledger_unavailable' }
        }
        return { acknowledged: true, outcome }
      } catch (error) {
        if (error?.code === '22023' || error?.code === '23505') {
          return { acknowledged: false, reason: 'ledger_rejected' }
        }
        if (typeof error?.code === 'string' && (error.code.startsWith('08') || connectionErrors.has(error.code))) {
          try {
            const receipt = await query(receiptSql, [adapter.provider, adapter.merchantId,
              providerPaymentId, eventId, verified.bodySha256])
            if (recorded.has(receipt.rows[0]?.outcome)) return { acknowledged: true, outcome: 'duplicate' }
          } catch {
            // The sender can retry the original signed delivery.
          }
          break
        }
        if (!retryable.has(error?.code)) return { acknowledged: false, reason: 'ledger_unavailable' }
      }
    }
    try {
      const queued = await query(queueSql, params)
      const outcome = queued.rows[0]?.outcome
      if (outcome === 'queued') return { acknowledged: true, outcome }
      if (outcome === 'recorded') return { acknowledged: true, outcome: 'duplicate' }
      if (outcome === 'rejected') return { acknowledged: false, reason: 'ledger_rejected' }
    } catch (error) {
      if (error?.code === '22023' || error?.code === '23505') {
        return { acknowledged: false, reason: 'ledger_rejected' }
      }
    }
    return { acknowledged: false, reason: 'ledger_unavailable' }
  }
}

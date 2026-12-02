// Compare a persisted sandbox payment with evidence from a verified adapter.
// The caller is responsible for authenticating the provider evidence and for
// applying the result in a transaction that deduplicates provider events.
export function reconcileSandboxPayment(payment, evidence) {
  if (payment.mode !== 'sandbox' || evidence.mode !== 'sandbox') return 'wrong_environment'

  for (const key of ['provider', 'merchantId', 'providerPaymentId', 'currency']) {
    if (typeof payment[key] !== 'string' || !payment[key] || payment[key] !== evidence[key]) {
      return 'payment_mismatch'
    }
  }

  const { amount, refundedAmount } = evidence
  if (!Number.isSafeInteger(payment.amount) || payment.amount < 1 || amount !== payment.amount ||
      !Number.isSafeInteger(refundedAmount) || refundedAmount < 0 || refundedAmount > amount ||
      !Number.isSafeInteger(payment.refundedAmount) || payment.refundedAmount < 0 || payment.refundedAmount > amount) {
    return 'invalid_amount'
  }
  if (evidence.status === 'pending' || evidence.status === 'failed') {
    if (refundedAmount !== 0) return 'invalid_refund_state'
    return payment.status === 'paid' || payment.refundedAmount > 0 ||
      (payment.status === 'failed' && evidence.status === 'pending') ? 'stale_evidence' : evidence.status
  }
  if (evidence.status !== 'paid') return 'unknown_status'
  if (refundedAmount < payment.refundedAmount) return 'stale_evidence'
  if (refundedAmount === amount) return 'refunded'
  return refundedAmount > 0 ? 'partially_refunded' : 'paid'
}

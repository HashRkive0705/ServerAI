import assert from 'node:assert/strict'
import test from 'node:test'
import { reconcileSandboxPayment } from '../server/paymentReconciliation.mjs'

const settled = {
  mode: 'sandbox', provider: 'test-adapter', merchantId: 'merchant-a',
  providerPaymentId: 'payment-01', currency: 'INR',
  status: 'paid', amount: 9500, refundedAmount: 0
}

test('sandbox evidence must match the persisted provider, merchant, currency and amount', () => {
  assert.equal(reconcileSandboxPayment(settled, settled), 'paid')
  assert.equal(reconcileSandboxPayment(settled, { ...settled, mode: 'live' }), 'wrong_environment')
  assert.equal(reconcileSandboxPayment(settled, { ...settled, merchantId: 'merchant-b' }), 'payment_mismatch')
  assert.equal(reconcileSandboxPayment(settled, { ...settled, currency: 'USD' }), 'payment_mismatch')
  assert.equal(reconcileSandboxPayment(settled, { ...settled, amount: 9499 }), 'invalid_amount')
})

test('cumulative refunds never exceed the payment or regress on late evidence', () => {
  const partial = { ...settled, refundedAmount: 2000 }
  assert.equal(reconcileSandboxPayment(settled, partial), 'partially_refunded')
  assert.equal(reconcileSandboxPayment(partial, partial), 'partially_refunded')
  assert.equal(reconcileSandboxPayment(partial, settled), 'stale_evidence')
  assert.equal(reconcileSandboxPayment(partial, { ...settled, status: 'pending' }), 'stale_evidence')
  assert.equal(reconcileSandboxPayment(partial, { ...settled, refundedAmount: 9500 }), 'refunded')
  assert.equal(reconcileSandboxPayment(partial, { ...settled, refundedAmount: 9501 }), 'invalid_amount')
})

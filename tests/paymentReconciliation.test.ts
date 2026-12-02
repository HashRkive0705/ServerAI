import assert from 'node:assert/strict'
import test from 'node:test'
import { reconcileSandboxPayment } from '../server/paymentReconciliation.mjs'
import { createHmac, randomBytes } from 'node:crypto'
import { verifyMockPaymentWebhook } from '../server/mockPaymentWebhook.mjs'

const settled = {
  mode: 'sandbox', provider: 'test-adapter', merchantId: 'merchant-a',
  providerPaymentId: 'payment-01', currency: 'INR',
  status: 'paid', amount: 9500, refundedAmount: 0
}

test('mock webhook verifies exact bytes, freshness and sandbox mode', () => {
  const secret = randomBytes(32)
  const timestamp = '1780000000'
  const now = Number(timestamp) * 1000
  const sign = (body: Buffer) => createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex')
  const body = Buffer.from(JSON.stringify({ ...settled, eventId: 'event-01' }))
  const packet = { body, timestamp, now, secret, signature: sign(body) }
  assert.match(verifyMockPaymentWebhook(packet)!.bodySha256, /^[0-9a-f]{64}$/)
  assert.equal(verifyMockPaymentWebhook({ ...packet, body: Buffer.concat([body, Buffer.from(' ')]) }), null)
  assert.equal(verifyMockPaymentWebhook({ ...packet, now: now + 301_000 }), null)
  assert.equal(verifyMockPaymentWebhook({ ...packet, secret: randomBytes(32) }), null)
  const live = Buffer.from(JSON.stringify({ ...settled, eventId: 'event-01', mode: 'live' }))
  assert.equal(verifyMockPaymentWebhook({ ...packet, body: live, signature: sign(live) }), null)
})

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
  assert.equal(reconcileSandboxPayment({ ...settled, status: 'failed' }, { ...settled, status: 'pending' }), 'stale_evidence')
  assert.equal(reconcileSandboxPayment(partial, { ...settled, refundedAmount: 9500 }), 'refunded')
  assert.equal(reconcileSandboxPayment(partial, { ...settled, refundedAmount: 9501 }), 'invalid_amount')
})

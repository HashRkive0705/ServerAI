import assert from 'node:assert/strict'
import test from 'node:test'
import { reconcileSandboxPayment } from '../server/paymentReconciliation.mjs'
import { createHmac, randomBytes } from 'node:crypto'
import { createMockPaymentAdapter, verifyMockPaymentWebhook } from '../server/mockPaymentWebhook.mjs'
import { createSandboxPaymentIngestion } from '../server/sandboxPaymentIngestion.mjs'
import { createSandboxPaymentRecovery } from '../server/sandboxPaymentRecovery.mjs'
import { createSandboxRecoveryAlert } from '../server/sandboxRecoveryAlert.mjs'

const settled = {
  mode: 'sandbox', provider: 'test-adapter', merchantId: 'merchant-a',
  providerPaymentId: 'payment-01', currency: 'INR',
  status: 'paid', amount: 9500, refundedAmount: 0
}

test('sandbox recovery alerts upsert a stable redacted incident and require sink acknowledgment', async () => {
  const scope = {
    mode: 'sandbox', venueId: '00000000-0000-0000-0000-000000000001',
    provider: 'mock', merchantId: 'merchant-a', currency: 'INR'
  }
  const received: unknown[] = []
  const report = { currency: 'INR', evaluated_at: '2026-12-05T10:00:00Z', rejected_deliveries: 1, exhausted_deliveries: 0 }
  let next = { ...report, currency: 'USD' }
  const alert = createSandboxRecoveryAlert({ scope, query: async (_sql: string, params: string[]) => {
    assert.deepEqual(params, [scope.venueId, scope.provider, scope.merchantId, scope.currency])
    return { rows: [{ report: next }] }
  }, upsert: async event => {
    received.push(event)
    return received.length <= 2
  } })
  assert.deepEqual(await alert(), { state: 'invalid_report' })
  next = report
  assert.deepEqual(await alert(), { state: 'acknowledged' })
  next = { ...report, evaluated_at: '2026-12-05T11:00:00Z', rejected_deliveries: 0 }
  assert.deepEqual(await alert(), { state: 'acknowledged' })
  next = report
  assert.deepEqual(await alert(), { state: 'unavailable' })
  const [opened, cleared] = received as { key: string; state: string }[]
  assert.equal(opened.key, cleared.key)
  assert.equal(opened.state, 'open')
  assert.equal(cleared.state, 'clear')
  assert.equal(JSON.stringify(received).includes(scope.merchantId), false)
  assert.equal(JSON.stringify(received).includes(scope.venueId), false)
})

test('a mock alert sink does not reopen a cleared incident when an older delivery is replayed', async () => {
  const scope = { mode: 'sandbox', venueId: '00000000-0000-0000-0000-000000000001',
    provider: 'mock', merchantId: 'merchant-a', currency: 'INR' }
  const older = { currency: 'INR', evaluated_at: '2026-12-05T10:00:00Z', rejected_deliveries: 1, exhausted_deliveries: 0 }
  const newer = { ...older, evaluated_at: '2026-12-05T11:00:00Z', rejected_deliveries: 0 }
  let next = older
  const saved = new Map<string, { state: string; observedAt: string }>()
  const alert = createSandboxRecoveryAlert({
    scope, query: async () => ({ rows: [{ report: next }] }),
    upsert: async event => {
      const previous = saved.get(event.key)
      if (!previous || event.observedAt > previous.observedAt) saved.set(event.key, event)
      return true
    }
  })
  await alert()
  next = newer
  await alert()
  next = older
  assert.deepEqual(await alert(), { state: 'acknowledged' })
  assert.equal(saved.size, 1)
  assert.equal([...saved.values()][0].state, 'clear')
})

test('recovery binds an approved sandbox merchant and rejects unbounded inputs or results', async () => {
  const adapter = { mode: 'sandbox', provider: 'mock', merchantId: 'merchant-a' }
  const query = async (_sql: string, params: unknown[]) => {
    assert.deepEqual(params, ['mock', 'merchant-a', 3])
    return { rows: [{ processed: 4 }] }
  }
  assert.throws(() => createSandboxPaymentRecovery({ adapter: { ...adapter, mode: 'live' }, query }))
  assert.throws(() => createSandboxPaymentRecovery({ adapter, limit: 21, query }))
  const recover = createSandboxPaymentRecovery({ adapter, limit: 3, query })
  assert.deepEqual(await recover(), { state: 'unavailable' })
})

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

test('sandbox adapter verifies before forwarding, preserves retry identity and waits for the ledger', async () => {
  const secret = randomBytes(32)
  const timestamp = '1780000000'
  const adapter = createMockPaymentAdapter({ merchantId: 'merchant-a', secret, clock: () => Number(timestamp) * 1000 })
  const calls: unknown[][] = []
  const ingest = createSandboxPaymentIngestion({
    adapter,
    query: async (_sql, params: unknown[]) => {
      calls.push(params)
      if (calls.length === 1) throw Object.assign(new Error('retry'), { code: '40001' })
      if (calls.length === 2) return { rows: [{ outcome: 'paid' }] }
      throw Object.assign(new Error('conflict'), { code: '23505' })
    }
  })
  const packet = (merchantId: string) => {
    const body = Buffer.from(JSON.stringify({ ...settled, merchantId, provider: 'mock', eventId: 'event-01' }))
    const signature = createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex')
    return { body, timestamp, signature }
  }
  assert.deepEqual(await ingest(packet('merchant-b')), { acknowledged: false, reason: 'unverified_delivery' })
  assert.equal(calls.length, 0)
  assert.deepEqual(await ingest(packet('merchant-a')), { acknowledged: true, outcome: 'paid' })
  assert.deepEqual(calls[0], calls[1])
  assert.deepEqual(calls[0].slice(0, 5), ['sandbox', 'mock', 'merchant-a', 'payment-01', 'event-01'])
  assert.deepEqual(await ingest(packet('merchant-a')), { acknowledged: false, reason: 'ledger_rejected' })
})

test('an uncertain delivery without an exact ledger receipt remains retryable', async () => {
  const queries: string[] = []
  const ingest = createSandboxPaymentIngestion({
    adapter: {
      mode: 'sandbox', provider: settled.provider, merchantId: settled.merchantId,
      verify: () => ({ evidence: { ...settled, eventId: 'event-01' }, bodySha256: 'e'.repeat(64) })
    },
    query: async (sql: string) => {
      queries.push(sql)
      if (queries.length === 1) throw Object.assign(new Error('unknown commit'), { code: '08006' })
      return { rows: [{ outcome: null }] }
    }
  })
  assert.deepEqual(await ingest({}), { acknowledged: false, reason: 'ledger_unavailable' })
  assert.match(queries[1], /sandbox_payment_event_receipt/)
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

import assert from 'node:assert/strict'
import test from 'node:test'
import { dispatchSupplierPurchase } from '../server/supplierDispatch.mjs'

const purchase = { supplier: 'Synthetic supplier', quantity: '1.005', amountInr: '20.00' }
const job = { id: 'one-key', lease: 'one-lease', reconcile: false, canSend: true, purchase }
function fakeStore(next = job, persist = true) {
  const results: unknown[][] = []
  return { results, claim: async () => next, finish: async (...args: unknown[]) => { results.push(args); return persist } }
}
const configured = { approved: true, restaurantId: 'synthetic-venue', supplier: purchase.supplier }

test('disabled supplier routes never claim or transmit orders', async () => {
  const store = { claim: async () => { assert.fail('unapproved claim') } }
  assert.equal(await dispatchSupplierPurchase({ store, route: { ...configured, approved: false } }), 'disabled')
  assert.equal(await dispatchSupplierPurchase({ store, route: { ...configured, adapter: {} } }), 'disabled')
})

test('an ambiguous submit is reconciled by key without resending an acknowledged order', async () => {
  const submissions: string[] = []
  const refs = new Map<string, string>()
  const adapter = {
    supportsIdempotency: true,
    async submit({ key, purchase: payload }: { key: string; purchase: typeof purchase }) {
      submissions.push(key)
      assert.equal(payload.quantity, '1.005')
      refs.set(key, 'mock-ack-1')
      throw new Error('response lost after provider accepted')
    },
    async lookup({ key }: { key: string }) {
      return { state: 'acknowledged', reference: refs.get(key) }
    }
  }
  const route = { ...configured, adapter }
  assert.equal(await dispatchSupplierPurchase({ store: fakeStore(), route }), 'uncertain')
  const recovered = fakeStore({ ...job, reconcile: true, lease: 'retry-lease' })
  assert.equal(await dispatchSupplierPurchase({ store: recovered, route }), 'acknowledged')
  assert.deepEqual(submissions, [job.id])
  assert.deepEqual(recovered.results[0].slice(1), ['acknowledged', 'mock-ack-1'])
})

test('only authoritative not-found allows a same-key retry; stale orders go to attention', async () => {
  const calls: string[] = []
  const adapter = {
    supportsIdempotency: true,
    async submit({ key }: { key: string }) { calls.push(key); return { state: 'rejected' } },
    async lookup() { return { state: 'not_found' } }
  }
  const route = { ...configured, adapter }
  assert.equal(await dispatchSupplierPurchase({ store: fakeStore({ ...job, reconcile: true, canSend: false }), route }), 'attention')
  assert.equal(await dispatchSupplierPurchase({ store: fakeStore({ ...job, reconcile: true }), route }), 'rejected')
  assert.deepEqual(calls, [job.id])
  assert.equal(await dispatchSupplierPurchase({ store: fakeStore(job, false), route }), 'lease_lost')
})

test('supplier timeouts remain uncertain and abort the adapter request', async () => {
  let aborted = false
  const adapter = {
    supportsIdempotency: true,
    submit({ signal }: { signal: AbortSignal }) {
      signal.addEventListener('abort', () => { aborted = true })
      return new Promise(() => {})
    },
    async lookup() { return { state: 'pending' } }
  }
  assert.equal(await dispatchSupplierPurchase({
    store: fakeStore(), route: { ...configured, adapter }, timeoutMs: 5
  }), 'uncertain')
  assert.equal(aborted, true)
})

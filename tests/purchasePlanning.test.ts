import assert from 'node:assert/strict'
import test from 'node:test'
import { canConfirmPurchaseQuote } from '../src/lib/purchasePlanning'

test('only a reviewed, orderable, well-formed purchase quote can be confirmed', () => {
  const quote = { status: 'ready', quote_token: 'a'.repeat(64), quantity: 0.005 }
  assert.equal(canConfirmPurchaseQuote(quote, true), true)
  assert.equal(canConfirmPurchaseQuote(quote, false), false)
  assert.equal(canConfirmPurchaseQuote(null, true), false)
  for (const status of ['check_deliveries', 'insufficient_history', 'spoilage_risk', 'covered']) {
    assert.equal(canConfirmPurchaseQuote({ ...quote, status }, true), false)
  }
  assert.equal(canConfirmPurchaseQuote({ ...quote, quantity: 0 }, true), false)
  assert.equal(canConfirmPurchaseQuote({ ...quote, quantity: Infinity }, true), false)
  assert.equal(canConfirmPurchaseQuote({ ...quote, quote_token: 'wrong' }, true), false)
})

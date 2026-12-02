import assert from 'node:assert/strict'
import test from 'node:test'
import { customerGroupReview, stockCountReview } from '../src/lib/venueRecommendations'

test('cohort guidance requires a reportable group count', () => {
  for (const count of [null, 0, 4, 5.5, Infinity]) {
    assert.equal(customerGroupReview('recent_single', count), null)
  }
  assert.match(customerGroupReview('recent_single', 5)!, /first-visit feedback/)
  assert.match(customerGroupReview('recent_repeat', 8)!, /availability/)
  assert.match(customerGroupReview('inactive_30_days', 6)!, /before drawing conclusions/)
})

test('stock count guidance follows the direction of a verified discrepancy', () => {
  assert.match(stockCountReview({ previous_stock: 8, counted_stock: 6, difference: -2 })!, /spoilage/)
  assert.match(stockCountReview({ previous_stock: 6, counted_stock: 8, difference: 2 })!, /receipts/)
  assert.equal(stockCountReview({ previous_stock: 6, counted_stock: 8, difference: -2 }), null)
  assert.equal(stockCountReview({ previous_stock: 6, counted_stock: -1, difference: -7 }), null)
  assert.equal(stockCountReview({ previous_stock: 6, counted_stock: 6, difference: 0 }), null)
})

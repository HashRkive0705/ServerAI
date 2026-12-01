import assert from 'node:assert/strict'
import test from 'node:test'
import { ingredientDemand, ingredientStockGap } from '../src/lib/ingredientDemand'

const rows = Array.from({ length: 8 }, (_, index) => ({
  target_day: '2026-12-02',
  observed_day: new Date(Date.UTC(2026, 11, 2 - (8 - index) * 7)).toISOString().slice(0, 10),
  quantity: (index + 1) / 10
}))

test('ingredient forecast evaluates earlier weeks from prior observations only', () => {
  const demand = ingredientDemand(rows)!
  assert.equal(demand.date, '2026-12-02')
  assert.equal(demand.evaluationWeeks, 4)
  assert.ok(Math.abs(demand.estimate - 0.65) < 1e-12)
  assert.ok(Math.abs(demand.mae - 0.25) < 1e-12)
})

test('stock gap preserves the minimum and fails safely on invalid inventory inputs', () => {
  assert.equal(ingredientStockGap(5, 9, 6), 2)
  assert.equal(ingredientStockGap(5, 11, 6), 0)
  assert.equal(ingredientStockGap(5, -1, 2), 8)
  assert.equal(ingredientStockGap(5, NaN, 6), null)
  assert.equal(ingredientStockGap(5, 1, -1), null)
})

test('ingredient forecast withholds estimates for missing, misplaced or invalid history', () => {
  assert.equal(ingredientDemand(rows.slice(1)), null)
  assert.equal(ingredientDemand([...rows.slice(0, 7), { ...rows[7], quantity: null }]), null)
  assert.equal(ingredientDemand([...rows.slice(0, 7), { ...rows[7], quantity: Infinity }]), null)
  assert.equal(ingredientDemand([...rows].reverse()), null)
})

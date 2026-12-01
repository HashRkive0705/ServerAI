import assert from 'node:assert/strict'
import test from 'node:test'
import { inventoryReconciliationCsv } from '../src/lib/inventoryReconciliation'

test('inventory CSV preserves signed precision and blank physical counts', () => {
  const csv = inventoryReconciliationCsv([{
    id: 'rice-1', name: 'Rice, "long grain"', unit: 'kg', current_stock: 0.997,
    net_movement: -0.003, recipe_usage: 0.003, last_counted_stock: null, last_counted_at: null
  }])
  assert.match(csv, /\r\n"rice-1","Rice, ""long grain""","kg",0\.997,-0\.003,0\.003,,\r\n$/)
})

test('inventory CSV exports editable text as spreadsheet literals', () => {
  const csv = inventoryReconciliationCsv([{
    id: 'stock', name: ' =1+1', unit: '@sum', current_stock: 2,
    net_movement: -1, recipe_usage: 1, last_counted_stock: 0, last_counted_at: '2026-12-01T00:00:00Z'
  }])
  assert.ok(csv.includes(`"stock","' =1+1","'@sum",2,-1,1,0,"2026-12-01T00:00:00Z"`))
})

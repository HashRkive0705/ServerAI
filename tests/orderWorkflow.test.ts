import assert from 'node:assert/strict'
import test from 'node:test'
import { completeOrderLine, orderStatusPatch } from '../src/lib/orderWorkflow'

const timestamp = '2026-11-14T12:00:00.000Z'

test('ticket transitions preserve history and keep cancellation distinct from service', () => {
  const order = { status: 'Preparing' as const, timeline: { received: '11:45', preparing: '11:50' } }
  assert.deepEqual(orderStatusPatch(order, 'Ready', timestamp), {
    status: 'Ready', timeline: { ...order.timeline, ready: timestamp }
  })
  assert.deepEqual(orderStatusPatch(order, 'Cancelled', timestamp), { status: 'Cancelled', timeline: order.timeline })
  assert.equal(orderStatusPatch(order, 'Served', timestamp), null)
  assert.equal(orderStatusPatch({ ...order, status: 'Cancelled' }, 'Ready', timestamp), null)
  const served = { status: 'Served' as const, timeline: { ...order.timeline, served: timestamp } }
  assert.deepEqual(orderStatusPatch(served, 'Cancelled', timestamp), { status: 'Cancelled', timeline: served.timeline })
  assert.equal(orderStatusPatch(served, 'Preparing', timestamp), null)
})

test('duplicate item names are tracked separately and a completed line is idempotent', () => {
  const dish = { name: 'Soup', quantity: 1, price: 100 }
  const order = { status: 'Pending' as const, items: [dish, dish] }
  const items = completeOrderLine(order, 1, timestamp)
  assert.deepEqual(items, [dish, { ...dish, completedAt: timestamp }])
  assert.equal(completeOrderLine({ ...order, items: items! }, 1, timestamp), null)
  assert.equal(completeOrderLine({ ...order, status: 'Served' }, 0, timestamp), null)
})

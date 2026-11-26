import assert from 'node:assert/strict'
import test from 'node:test'
import { dashboardMetrics } from '../src/lib/dashboardMetrics'
import type { Order } from '../src/types'

test('dashboard counts persisted orders and occupancy by the venue business day', () => {
  const order = (createdAt: string | undefined, status: Order['status'], paymentStatus: Order['paymentStatus'], total: number): Order => ({
    id: '', customerName: '', tableNo: '', waiterName: '', items: [],
    time: '', timeline: { received: '' }, createdAt, status, paymentStatus, total
  })
  const now = new Date('2026-11-27T02:00:00Z')
  const metrics = dashboardMetrics([
    order('2026-11-26T18:30:00Z', 'Completed', 'Paid', 125),
    order('2026-11-26T18:29:59Z', 'Served', 'Paid', 80),
    order('2026-11-27T01:00:00Z', 'Cancelled', 'Paid', 20),
    order('2026-11-27T01:10:00Z', 'Preparing', 'Unpaid', 30),
    order('2026-11-27T03:00:00Z', 'Served', 'Paid', 20),
    order(undefined, 'Served', 'Paid', 45)
  ], [{ occupied: true }, { occupied: false }, { occupied: false }], now)
  assert.equal(metrics.todayRevenue, 125)
  assert.equal(metrics.sales.length, 7)
  assert.equal(metrics.sales[5].total, 80)
  assert.equal(metrics.activeOrders, 1)
  assert.equal(metrics.occupiedTables, 1)
  assert.equal(metrics.occupancyPercent, 33)
  assert.equal(dashboardMetrics([], [], now).occupancyPercent, 0)
})

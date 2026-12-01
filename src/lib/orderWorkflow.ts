import type { Order } from '../types'

const nextStatus: Partial<Record<Order['status'], Order['status']>> = {
  Pending: 'Preparing',
  Preparing: 'Ready',
  Ready: 'Served'
}

export function orderStatusPatch(order: Pick<Order, 'status' | 'timeline'>, status: Order['status'], timestamp: string) {
  const active = order.status in nextStatus
  const kitchenBump = order.status === 'Pending' && status === 'Ready'
  const reversal = status === 'Cancelled' && (order.status === 'Served' || order.status === 'Completed')
  if (!reversal && (!active || (status !== 'Cancelled' && !kitchenBump && nextStatus[order.status] !== status))) {
    return null
  }
  const timeline = { ...order.timeline }
  if (status === 'Preparing') timeline.preparing = timestamp
  if (status === 'Ready') timeline.ready = timestamp
  if (status === 'Served') timeline.served = timestamp
  return { status, timeline }
}

export function completeOrderLine(order: Pick<Order, 'status' | 'items'>, lineIndex: number, timestamp: string) {
  if (order.status !== 'Preparing' && order.status !== 'Pending') return null
  const item = order.items[lineIndex]
  if (!item || item.completedAt) return null
  return order.items.map((line, index) => index === lineIndex ? { ...line, completedAt: timestamp } : line)
}

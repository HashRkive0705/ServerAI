import type { Order } from '../types'
import { venueBusinessDay } from './venueBusinessDay'

const weekday = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short' })

export function dashboardMetrics(orders: Order[], tables: { occupied: boolean }[], now = new Date()) {
  const today = venueBusinessDay(now)
  const lastDay = new Date(today + 'T00:00:00Z')
  const sales = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(lastDay)
    day.setUTCDate(day.getUTCDate() + index - 6)
    return { date: day.toISOString().slice(0, 10), label: weekday.format(day), total: 0 }
  })
  const byDay = new Map(sales.map(day => [day.date, day]))
  let activeOrders = 0
  for (const order of orders) {
    if (order.status === 'Pending' || order.status === 'Preparing' || order.status === 'Ready') {
      activeOrders++
    }
    if (order.status === 'Cancelled' || order.paymentStatus !== 'Paid' || !order.createdAt) continue
    const created = new Date(order.createdAt)
    if (!Number.isFinite(created.valueOf()) || created > now) continue
    const day = byDay.get(venueBusinessDay(created))
    if (day && Number.isFinite(order.total)) day.total += order.total
  }
  const occupiedTables = tables.filter(table => table.occupied).length
  return {
    sales,
    todayRevenue: sales[6].total,
    activeOrders,
    occupiedTables,
    occupancyPercent: tables.length ? Math.round(100 * occupiedTables / tables.length) : 0
  }
}

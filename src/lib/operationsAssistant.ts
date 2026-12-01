import type { InventoryItem, WaitlistItem } from '../types'

interface OperationsSnapshot {
  inventory: readonly InventoryItem[]
  tables: readonly { status: string }[]
  waitlist: readonly Pick<WaitlistItem, 'status'>[]
}

const stockPriority: Record<InventoryItem['status'], number> = {
  'Out of Stock': 0, Critical: 1, 'Low Stock': 2, 'In Stock': 3
}

export function answerOperationsQuestion(question: string, snapshot: OperationsSnapshot): string {
  const query = question.toLowerCase()
  if (/^\s*(?:please\s+)?(?:delete|cancel|send|publish|place|update|mark|approve|transfer|override)\b/.test(query)) {
    return 'I can summarize recorded operations. Use the relevant workspace to make changes.'
  }
  const answer: string[] = []
  if (/\b(stock|inventory|ingredients?)\b/.test(query)) {
    const flagged = snapshot.inventory.filter(item => item.status !== 'In Stock')
      .sort((left, right) => stockPriority[left.status] - stockPriority[right.status])
    if (snapshot.inventory.length === 0) {
      answer.push('No inventory records are available in this session.')
    } else {
      answer.push(`${flagged.length} of ${snapshot.inventory.length} ingredients are flagged for stock review.`)
      for (const item of flagged.slice(0, 4)) {
        answer.push(`${item.name} has ${item.currentStock} ${item.unit} recorded.`)
      }
    }
  }
  if (/\b(seated|waitlist|tables?|floor)\b/.test(query)) {
    const occupied = snapshot.tables.filter(table => table.status.toLowerCase() === 'occupied').length
    const active = snapshot.waitlist.filter(party => party.status === 'Waiting' || party.status === 'Notified').length
    answer.push(snapshot.tables.length ? `${occupied} of ${snapshot.tables.length} loaded tables are occupied.`
      : 'No table records are available in this session.')
    answer.push(snapshot.waitlist.length ? `${active} loaded waitlist parties are active.`
      : 'No waitlist records are available in this session.')
  }
  if (/\b(forecasts?|predict|predictions?|covers)\b/.test(query)) {
    answer.push('The dashboard shows the covers forecast when you have access and enough history is available.')
  }
  return answer.join(' ') || 'I can summarize recorded stock, tables, and the waitlist. Open the dashboard for the covers forecast.'
}

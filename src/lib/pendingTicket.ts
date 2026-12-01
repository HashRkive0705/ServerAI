type TicketStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function storageKey(scope: string) {
  return `haysa:pending-ticket:${scope}`
}

export function pendingTicketId(scope: string, storage?: TicketStorage): string | null {
  try {
    const id = (storage ?? globalThis.sessionStorage)?.getItem(storageKey(scope))
    return id && /^ORD-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ? id : null
  } catch {
    return null
  }
}

export function rememberPendingTicket(scope: string, id: string, storage?: TicketStorage) {
  try { (storage ?? globalThis.sessionStorage)?.setItem(storageKey(scope), id) } catch { /* In-memory recovery still works. */ }
}

export function forgetPendingTicket(scope: string, id: string, storage?: TicketStorage) {
  try {
    if (pendingTicketId(scope, storage) === id) {
      (storage ?? globalThis.sessionStorage)?.removeItem(storageKey(scope))
    }
  } catch { /* A later readback can recover the same committed ticket. */ }
}

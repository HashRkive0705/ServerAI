import assert from 'node:assert/strict'
import test from 'node:test'
import { forgetPendingTicket, pendingTicketId, rememberPendingTicket } from '../src/lib/pendingTicket'

const first = 'ORD-00000000-0000-4000-8000-000000000001'
const second = 'ORD-00000000-0000-4000-8000-000000000002'

test('reload recovery stores only the opaque ticket ID and scopes it to the venue and user', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) }
  }
  rememberPendingTicket('venue-a:staff-a', first, storage)
  assert.deepEqual([...values.values()], [first])
  assert.equal(pendingTicketId('venue-a:staff-a', storage), first)
  assert.equal(pendingTicketId('venue-b:staff-a', storage), null)
  assert.equal(pendingTicketId('venue-a:staff-b', storage), null)
  forgetPendingTicket('venue-a:staff-a', second, storage)
  assert.equal(pendingTicketId('venue-a:staff-a', storage), first)
  forgetPendingTicket('venue-a:staff-a', first, storage)
  assert.equal(pendingTicketId('venue-a:staff-a', storage), null)
})

test('blocked and corrupted browser storage cannot prevent an in-memory submission', () => {
  const unavailable = () => { throw new Error('Storage disabled') }
  const storage = { getItem: unavailable, setItem: unavailable, removeItem: unavailable }
  assert.doesNotThrow(() => rememberPendingTicket('venue-a:staff-a', first, storage))
  assert.equal(pendingTicketId('venue-a:staff-a', storage), null)
  assert.doesNotThrow(() => forgetPendingTicket('venue-a:staff-a', first, storage))
  assert.equal(pendingTicketId('venue-a:staff-a', { ...storage, getItem: () => 'not an order ID' }), null)
})

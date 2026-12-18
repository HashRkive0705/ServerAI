import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

type Table = { id: string; tableReference: string; capacity: number; status: string }
export type AnonymousVisit = {
  id: string; table_id: string; guest_name: string; revision: string; status: string; party_size: number
}

export default function AnonymousArrival({ restaurantId, actorId, tables, onReady }: {
  restaurantId: string
  actorId: string
  tables: readonly Table[]
  onReady: (visit: AnonymousVisit) => void
}) {
  const [tableId, setTableId] = useState('')
  const [partySize, setPartySize] = useState(2)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const pending = useRef<{ table: string; size: number; request: string } | null>(null)
  const inFlight = useRef(false)

  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])

  async function seat(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    const table = tables.find(row => row.id === tableId)
    if (!pending.current && (!table || !Number.isInteger(partySize) || partySize < 1 || partySize > table.capacity)) {
      setMessage('Choose a table with enough seats.')
      return
    }
    const key = 'haysa:anonymous-arrival:' + restaurantId + ':' + actorId + ':' + tableId
    if (!pending.current) {
      let request: string | null = null
      try {
        const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
        if (saved && saved.size === partySize && typeof saved.request === 'string' &&
          /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(saved.request)) request = saved.request
      } catch { /* In-memory retries remain available if storage is disabled. */ }
      pending.current = { table: tableId, size: partySize, request: request ?? crypto.randomUUID() }
      try { sessionStorage.setItem(key, JSON.stringify(pending.current)) } catch { /* Keep the in-memory request. */ }
    }
    inFlight.current = true
    setBusy(true)
    setMessage('')
    try {
      const input = pending.current
      const { data, error } = await supabase.rpc('serverai_start_anonymous_visit', {
        p_venue: restaurantId, p_table: input.table, p_size: input.size, p_request: input.request
      })
      if (!active.current) return
      if (error || !data || typeof data.id !== 'string' || typeof data.table_id !== 'string' ||
        typeof data.revision !== 'string' || data.guest_name !== 'Walk-in party') throw new Error('Arrival not confirmed')
      if (data.status !== 'active') {
        setMessage('This arrival was already closed. Refresh the floor before starting another party.')
        pending.current = null
        try { sessionStorage.removeItem(key) } catch { /* No credential is stored. */ }
        return
      }
      try { sessionStorage.removeItem(key) } catch { /* The RPC remains idempotent. */ }
      pending.current = null
      onReady(data)
    } catch {
      if (!active.current) return
      setMessage('Arrival could not be confirmed. Retry the same table and party size to recover its recorded visit.')
    } finally {
      inFlight.current = false
      if (active.current) setBusy(false)
    }
  }

  return <section className="my-4 space-y-3 rounded-xl border border-[#285044] bg-[#123127] p-4">
    <h3 className="font-semibold">Seat an anonymous party</h3>
    <p className="text-sm text-gray-300">No name, phone number or customer account is required. This visit does not earn customer loyalty.</p>
    <form onSubmit={event => void seat(event)} className="flex flex-wrap items-end gap-3 text-sm">
      <label>Arrival table<select value={tableId} disabled={busy || Boolean(pending.current)}
        onChange={event => setTableId(event.target.value)} required className="block rounded bg-[#102A24] p-2">
        <option value="">Select a table</option>
        {tables.map(table => <option key={table.id} value={table.id}>{table.tableReference} · {table.capacity} seats</option>)}
      </select></label>
      <label>Arrival party size<input type="number" min={1} required step={1} value={partySize}
        disabled={busy || Boolean(pending.current)} onChange={event => setPartySize(Number(event.target.value))}
        className="block w-24 rounded bg-[#102A24] p-2" /></label>
      <button disabled={busy} className="rounded border border-[#285044] p-2">{pending.current ? 'Retry anonymous arrival' : 'Seat party and start order'}</button>
    </form>
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>
}

import { useEffect, useRef, useState } from 'react'
import type { InventoryItem } from '../types'
import { supabase } from '../lib/supabase'

type Lot = { id: string; lot_code: string; expires_on: string | null; quantity: number; expired: boolean }
type LotMovement = { movement_id: string; lot_code: string; quantity_change: number; reason: string; note: string | null; recorded_at: string }

export default function InventoryLots({ restaurantId, inventory, revision }: {
  restaurantId: string
  inventory: InventoryItem[]
  revision: number
}) {
  const [itemId, setItemId] = useState('')
  const [lots, setLots] = useState<Lot[] | null>(null)
  const [history, setHistory] = useState<LotMovement[]>([])
  const [historyError, setHistoryError] = useState(false)
  const [selected, setSelected] = useState('')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [refresh, setRefresh] = useState(0)
  const request = useRef<{ key: string; id: string } | null>(null)
  const item = inventory.find(row => row.id === itemId)
  const lot = lots?.find(row => row.id === selected)

  useEffect(() => {
    if (!itemId) return
    const controller = new AbortController()
    void supabase.rpc('serverai_inventory_lots', { p_restaurant: restaurantId, p_item: itemId })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return
        if (error || !Array.isArray(data)) {
          setLots(null)
          setMessage('Could not load lot balances.')
        } else {
          setLots(data)
        }
      })
    void supabase.rpc('serverai_inventory_lot_history', { p_restaurant: restaurantId, p_item: itemId })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return
        setHistoryError(Boolean(error))
        setHistory(error || !Array.isArray(data) ? [] : data)
      })
    return () => controller.abort()
  }, [restaurantId, itemId, revision, refresh, item?.currentStock])

  async function recordSpoilage(event: React.FormEvent) {
    event.preventDefault()
    const amount = Number(quantity)
    if (!lot || !Number.isFinite(amount) || amount <= 0 || amount > lot.quantity || !note.trim()) return
    const key = JSON.stringify([lot.id, amount, note.trim()])
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() }
    setBusy(true)
    setMessage('')
    try {
      const { error } = await supabase.rpc('serverai_record_lot_spoilage', {
        p_restaurant: restaurantId, p_item: itemId, p_lot: lot.id, p_quantity: amount,
        p_note: note.trim(), p_request: request.current.id
      })
      if (error) throw error
      request.current = null
      setSelected('')
      setQuantity('')
      setNote('')
      setRefresh(current => current + 1)
      setMessage('Spoilage recorded in the stock ledger.')
    } catch {
      setMessage('Spoilage could not be confirmed. Check the quantity and retry with the same details.')
    } finally { setBusy(false) }
  }

  return <section className="space-y-3 rounded-xl border border-[#285044] bg-[#123127] p-4 text-sm">
    <h3 className="font-semibold">Stock lots and spoilage</h3>
    <label>Ingredient <select value={itemId} disabled={busy} className="rounded bg-[#081A15] p-2" onChange={event => {
      setItemId(event.target.value)
      setSelected('')
      setLots(null)
      setHistory([])
      setHistoryError(false)
      setMessage('')
    }}>
      <option value="">Choose an ingredient</option>
      {inventory.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select></label>
    {itemId && !lots && !message && <p role="status">Loading lot balances…</p>}
    {lots && item && <>
      <p>{Math.max(0, item.currentStock - lots.reduce((total, row) => total + Number(row.quantity), 0)).toLocaleString()} {item.unit} without a tracked lot.</p>
      <ul className="divide-y divide-[#285044]">{lots.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span>{row.lot_code} · {row.quantity} {item.unit} · {row.expires_on ?? 'Expiry unknown'} {row.expired && <strong className="text-amber-300">Expired</strong>}</span>
        <button type="button" disabled={busy} onClick={() => {
          setSelected(row.id)
          setQuantity('')
          setNote('')
          setMessage('')
        }} className="rounded border border-[#285044] p-2">Review spoilage</button>
      </li>)}</ul>
      <details>
        <summary>Recent lot movements</summary>
        {historyError ? <p>Could not load lot movement history.</p> : history.length === 0
          ? <p>No lot movements recorded.</p> : <ul className="space-y-1">{history.map((row, index) =>
            <li key={`${row.movement_id}:${index}`} className="py-1 text-gray-300">
              {new Date(row.recorded_at).toLocaleString()} · {row.lot_code} · {row.quantity_change} {item.unit} · {row.reason}
              {row.note && <span> · {row.note}</span>}
            </li>
          )}</ul>}
      </details>
    </>}
    {lot && <form onSubmit={event => void recordSpoilage(event)} className="flex flex-wrap items-end gap-2">
      <label>Quantity from {lot.lot_code}<input type="number" required min="0.000001" step="any" max={lot.quantity}
        value={quantity} onChange={event => setQuantity(event.target.value)} disabled={busy} className="ml-2 rounded bg-[#081A15] p-2" /></label>
      <label>Reason<input required maxLength={500} value={note} onChange={event => setNote(event.target.value)}
        disabled={busy} className="ml-2 rounded bg-[#081A15] p-2" /></label>
      <button disabled={busy} className="rounded bg-[#E6B94F] p-2 text-black">Confirm spoilage</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </section>
}

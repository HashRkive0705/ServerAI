import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { InventoryItem } from '../types'
import { canConfirmPurchaseQuote } from '../lib/purchasePlanning'

const fields = [
  ['supplier', 'Supplier', true],
  ['lead_days', 'Lead time in calendar days (1–14)', true],
  ['pack_quantity', 'Quantity per pack', true],
  ['minimum_quantity', 'Minimum order quantity', true],
  ['price_per_pack', 'Price per pack (₹)', true],
  ['safety_stock', 'Safety stock override', false],
  ['max_receipt_stock', 'Maximum stock after arrival, if known', false]
] as const
type Draft = Record<typeof fields[number][0], string>
const empty = Object.fromEntries(fields.map(([name]) => [name, ''])) as Draft
type Quote = {
  status: 'ready' | 'missing_supplier' | 'unit_changed' | 'insufficient_history' | 'covered' | 'check_deliveries' | 'spoilage_risk' | 'order_limit'
  supplier?: string
  unit?: string
  stock?: number
  expired_stock?: number
  expiring_stock?: number
  unknown_expiry_stock?: number
  safety_stock?: number
  safety_source?: 'minimum' | 'supplier_terms'
  arrival?: string
  max_receipt_stock?: number | null
  projected_usage?: number
  expected_receipts?: number
  undated_receipts?: number
  early_shortage?: number
  gap?: number
  packs?: number
  pack_quantity?: number
  minimum_quantity?: number
  quantity?: number
  total_price?: number
  quote_token?: string
  daily?: { day: string; sample_count: number; projected_usage: number | null; expected_receipts: number }[]
}

const format = new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 8 })
const amount = (value: number | undefined) => value === undefined ? '—' : format.format(value)
const statusText: Record<Quote['status'], string> = {
  ready: 'Review the proposed purchase before confirming.',
  missing_supplier: 'Save verified supplier terms to get a recommendation.',
  unit_changed: 'The ingredient unit changed. Verify and resave supplier terms.',
  insufficient_history: 'One or more days lack eight matching weekdays of recipe usage. Review manually.',
  covered: 'Recorded stock and dated deliveries cover projected usage and safety stock.',
  check_deliveries: 'Verify overdue or undated deliveries before placing another order.',
  spoilage_risk: 'The rounded order would exceed your configured stock cap. Review spoilage risk and supplier terms.',
  order_limit: 'The proposed quantity or price exceeds the purchasing limit. Verify the stock and supplier terms.'
}

export default function PurchasePlanning({ restaurantId, item, onPurchaseCreated }: {
  restaurantId: string
  item: InventoryItem
  onPurchaseCreated: () => void
}) {
  const [draft, setDraft] = useState(empty)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(true)
  const [review, setReview] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [message, setMessage] = useState('')
  const request = useRef<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('serverai_supplier_terms', {
      p_restaurant: restaurantId, p_item: item.id
    }).abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return
      if (error) { setMessage('Could not load supplier terms.'); return }
      if (data) {
        setDraft(Object.fromEntries(fields.map(([name]) => [name, String(data[name] ?? '')])) as Draft)
        setEditing(false)
      }
      setLoaded(true)
    })
    return () => controller.abort()
  }, [restaurantId, item.id])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const optional = (value: string) => value === '' ? null : Number(value)
    setBusy(true)
    setMessage('')
    setQuote(null)
    setReview(false)
    try {
      const { error } = await supabase.rpc('serverai_save_supplier_terms', {
        p_restaurant: restaurantId, p_item: item.id, p_supplier: draft.supplier.trim(),
        p_lead_days: Number(draft.lead_days), p_pack: Number(draft.pack_quantity),
        p_minimum: Number(draft.minimum_quantity), p_price: Number(draft.price_per_pack),
        p_safety: optional(draft.safety_stock), p_max_stock: optional(draft.max_receipt_stock)
      })
      if (error) throw error
      setEditing(false)
      setMessage('Supplier terms saved.')
    } catch {
      setMessage('Supplier terms could not be saved. Check the entered values and your venue access.')
    } finally { setBusy(false) }
  }

  async function loadQuote() {
    setBusy(true)
    setMessage('')
    setReview(false)
    setQuote(null)
    request.current = null
    try {
      const { data, error } = await supabase.rpc('serverai_purchase_recommendation', {
        p_restaurant: restaurantId, p_item: item.id
      })
      if (error || !data || !Object.hasOwn(statusText, data.status)) throw new Error()
      setQuote(data)
    } catch {
      setMessage('Could not load a purchase recommendation.')
    } finally { setBusy(false) }
  }

  async function confirm() {
    if (!quote || !canConfirmPurchaseQuote(quote, review) || busy) return
    request.current ??= crypto.randomUUID()
    setBusy(true)
    setMessage('')
    try {
      const { error } = await supabase.rpc('serverai_confirm_planned_purchase', {
        p_restaurant: restaurantId, p_item: item.id,
        p_request: request.current, p_quote_token: quote.quote_token
      })
      if (error?.code === '40001') {
        setQuote(null)
        setReview(false)
        setMessage('The recommendation changed. Load and review the latest quantities.')
        return
      }
      if (error) throw error
      setQuote(null)
      setReview(false)
      setMessage('Purchase order recorded in Inventory.')
      onPurchaseCreated()
    } catch {
      setMessage('The purchase could not be confirmed. Retry this confirmation before starting another order.')
    } finally { setBusy(false) }
  }

  return <section className="mt-4 space-y-3 border-t border-[#285044] pt-4">
    <h4 className="font-semibold">Purchase planning</h4>
    {!loaded && !message && <p role="status" className="text-sm">Loading supplier terms…</p>}
    {loaded && editing && <form onSubmit={event => void save(event)} className="space-y-3">
      <p className="text-xs text-gray-300">Enter verified supplier terms. Quantities use {item.unit}. Leave optional values blank if unknown.</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {fields.map(([name, title, required]) => <label key={name} className="text-xs text-gray-300">
          {title}
          <input type={name === 'supplier' ? 'text' : 'number'} required={required}
            min={name === 'lead_days' ? 1 : 0} max={name === 'lead_days' ? 14 : undefined}
            step={name === 'lead_days' ? 1 : name === 'price_per_pack' ? 0.01 : 'any'}
            value={draft[name]} disabled={busy} onChange={event => setDraft({ ...draft, [name]: event.target.value })}
            className="mt-1 block w-full rounded border border-[#285044] bg-[#102A24] px-2 py-1.5 text-white" />
        </label>)}
      </div>
      <button type="submit" disabled={busy} className="rounded border border-[#285044] px-3 py-2 text-sm">Save supplier terms</button>
    </form>}
    {loaded && !editing && <div className="flex flex-wrap gap-3 text-sm text-[#E6B94F]">
      <button type="button" disabled={busy || review} onClick={() => { setEditing(true); setQuote(null) }}>Edit supplier terms</button>
      <button type="button" disabled={busy || review} onClick={() => void loadQuote()}>{busy && !quote ? 'Loading…' : 'Get purchase recommendation'}</button>
    </div>}
    {quote && <div className="space-y-2 text-sm text-gray-300">
      <p>{statusText[quote.status]}</p>
      {quote.daily && <>
        <p>Uses recorded stock now and forecasts demand from tomorrow through {quote.arrival}. Dated receipts count at day end.</p>
        <p>Stock after excluding known expired lots {amount(quote.stock)} {item.unit} · Safety stock {amount(quote.safety_stock)} {item.unit}{quote.safety_source === 'minimum' ? ' (recorded minimum)' : ''} · Dated receipts {amount(quote.expected_receipts)} {item.unit}</p>
        {(quote.expired_stock ?? 0) > 0 && <p>Expired stock excluded: {amount(quote.expired_stock)} {item.unit}.</p>}
        {(quote.expiring_stock ?? 0) > 0 && <p className="text-amber-200">{amount(quote.expiring_stock)} {item.unit} expires before arrival. Check whether it can be used before expiry.</p>}
        {(quote.unknown_expiry_stock ?? 0) > 0 && <p className="text-amber-200">
          This plan counts {amount(quote.unknown_expiry_stock)} {item.unit} with unknown expiry as available. Verify that stock before relying on the recommendation.
        </p>}
        <details><summary>Daily forecast and evidence</summary>
          <ul className="mt-1 space-y-1">{quote.daily.map(day => <li key={day.day}>
            {day.day} · {day.sample_count}/8 observed weekdays · Usage {amount(day.projected_usage ?? undefined)} · Expected deliveries {amount(day.expected_receipts)} {item.unit}
          </li>)}</ul>
        </details>
        {(quote.undated_receipts ?? 0) > 0 && <p>Overdue or undated receipts excluded: {amount(quote.undated_receipts)} {item.unit}.</p>}
        {(quote.early_shortage ?? 0) > 0 && <p className="text-amber-200">Check options for earlier supply. A stock shortage is projected before planned receipts arrive.</p>}
        {quote.max_receipt_stock === null && <p className="text-amber-200">No shelf-life stock cap is configured. Check dated lots and expected turnover before buying.</p>}
      </>}
      {quote.status === 'ready' && <>
        <p>Projected usage {amount(quote.projected_usage)} {item.unit} · Stock gap {amount(quote.gap)} {item.unit}</p>
        <p>Minimum supplier order {amount(quote.minimum_quantity)} {item.unit} · {amount(quote.packs)} packs × {amount(quote.pack_quantity)} {item.unit}</p>
        <p className="font-medium text-white">{amount(quote.quantity)} {item.unit} from {quote.supplier} for ₹{amount(quote.total_price)}, expected {quote.arrival}.</p>
        {review
          ? <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy || !canConfirmPurchaseQuote(quote, review)} onClick={() => void confirm()} className="rounded bg-[#E6B94F] px-3 py-2 font-medium text-black">Confirm purchase order</button>
            {!request.current && <button type="button" disabled={busy} onClick={() => setReview(false)}>Cancel review</button>}
          </div>
          : <button type="button" disabled={busy} onClick={() => setReview(true)} className="rounded border border-[#285044] px-3 py-2 text-white">Review purchase order</button>}
      </>}
    </div>}
    {message && <p role="status" className="text-sm text-gray-300">{message}</p>}
  </section>
}

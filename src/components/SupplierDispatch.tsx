import { useState } from 'react'
import { supabase } from '../lib/supabase'

const stateLabels: Record<string, string> = {
  queued: 'Queued for an approved supplier connection.',
  working: 'Checking the supplier connection.',
  uncertain: 'Supplier response is uncertain. The worker will reconcile before retrying.',
  acknowledged: 'Supplier acknowledged the purchase.',
  rejected: 'Supplier rejected the purchase.',
  attention: 'Review this dispatch with the supplier before sending another order.'
}

export default function SupplierDispatch({ restaurantId, purchaseId }: { restaurantId: string; purchaseId: string }) {
  const [checked, setChecked] = useState(false)
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<{ state: string; reference?: string } | null>(null)

  async function load(queue: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const params = { p_restaurant: restaurantId, p_purchase: purchaseId }
      if (queue) {
        const queued = await supabase.rpc('serverai_queue_supplier_dispatch', params)
        if (queued.error) throw queued.error
        setStatus({ state: 'queued' })
        setReview(false)
      }
      const result = await supabase.rpc('serverai_supplier_dispatch_status', params)
      if (result.error) throw result.error
      setStatus(result.data)
      setChecked(true)
    } catch {
      setError(queue ? 'Could not verify dispatch. Check the expected delivery date and refresh status before retrying.'
        : 'Dispatch status could not be loaded.')
    } finally { setBusy(false) }
  }

  return <div className="w-full space-y-1 text-xs text-gray-300">
    {status && <p role="status">{stateLabels[status.state] ?? 'Supplier dispatch status unavailable.'}
      {status.reference && <> Reference {status.reference}.</>}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="flex flex-wrap gap-3 text-[#E6B94F]">
      <button type="button" disabled={busy} onClick={() => void load(false)}>{busy ? 'Checking…' : 'Check supplier dispatch'}</button>
      {checked && !status && !review && <button type="button" disabled={busy} onClick={() => setReview(true)}>Review supplier dispatch</button>}
      {review && !status && <>
        <button type="button" disabled={busy} onClick={() => void load(true)}>Confirm dispatch queue</button>
        <button type="button" disabled={busy} onClick={() => setReview(false)}>Cancel</button>
      </>}
    </div>
  </div>
}

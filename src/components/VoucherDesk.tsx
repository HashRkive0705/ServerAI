import { useState } from 'react'
import { supabase } from '../lib/supabase'
import LoyaltyControls from './LoyaltyControls'

export default function VoucherDesk({ restaurantId }: { restaurantId: string }) {
  const [code, setCode] = useState('')
  const [reviewedCode, setReviewedCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [useRevision, setUseRevision] = useState(0)
  async function honor() {
    if (busy || !reviewedCode) return
    setBusy(true)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('serverai_honor_voucher', {
        p_restaurant: restaurantId, p_code: reviewedCode
      })
      if (error) throw error
      if (!['used', 'already_used', 'expired', 'refunded'].includes(data)) throw new Error('Unknown voucher status')
      setReviewedCode(null)
      setUseRevision(value => value + 1)
      setMessage(data === 'used' ? 'Voucher marked as used.' : data === 'already_used'
        ? 'This voucher was already used.' : data === 'expired' ? 'This voucher has expired.'
          : data === 'refunded' ? 'This voucher was refunded.' : 'Unknown voucher status.')
    } catch {
      setUseRevision(value => value + 1)
      setMessage('Voucher use could not be confirmed. Retry this code to check its recorded status before providing the reward.')
    } finally { setBusy(false) }
  }
  return <section className="space-y-2 rounded-xl border border-[#285044] bg-[#123127] p-5">
    <h3 className="font-semibold">Honor loyalty voucher</h3>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault()
      if (busy) return
      setMessage('')
      setReviewedCode(code.trim())
    }}>
      <label className="text-sm">Customer voucher code
        <input required pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}" value={code}
          onChange={event => { setCode(event.target.value); setReviewedCode(null); setMessage('') }} disabled={busy}
          className="mt-1 block rounded border border-[#285044] bg-[#102A24] p-2" />
      </label>
      <button disabled={busy} className="rounded border border-[#285044] p-2 text-sm">Review voucher use</button>
    </form>
    {reviewedCode && <div className="space-y-2 text-sm">
      <p className="break-all">Mark voucher {reviewedCode} as used for the current venue?</p>
      <button type="button" disabled={busy} onClick={() => void honor()}
        className="rounded border border-[#285044] p-2">Confirm voucher use</button>
      <button type="button" disabled={busy} onClick={() => setReviewedCode(null)}
        className="ml-3 underline">Cancel voucher use</button>
    </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
    <LoyaltyControls restaurantId={restaurantId} useRevision={useRevision} />
  </section>
}

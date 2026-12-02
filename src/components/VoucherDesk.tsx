import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function VoucherDesk({ restaurantId }: { restaurantId: string }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function honor(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('serverai_honor_voucher', {
        p_restaurant: restaurantId, p_code: code.trim()
      })
      if (error) throw error
      setMessage(data === 'used' ? 'Voucher marked as used.' : data === 'already_used'
        ? 'This voucher was already used.' : data === 'expired' ? 'This voucher has expired.' : 'Unknown voucher status.')
    } catch {
      setMessage('Voucher could not be confirmed for this venue.')
    } finally { setBusy(false) }
  }
  return <section className="space-y-2 rounded-xl border border-[#285044] bg-[#123127] p-5">
    <h3 className="font-semibold">Honor loyalty voucher</h3>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => void honor(event)}>
      <label className="text-sm">Customer voucher code
        <input required pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}" value={code}
          onChange={event => setCode(event.target.value)} disabled={busy}
          className="mt-1 block rounded border border-[#285044] bg-[#102A24] p-2" />
      </label>
      <button disabled={busy} className="rounded border border-[#285044] p-2 text-sm">Confirm voucher use</button>
    </form>
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>
}

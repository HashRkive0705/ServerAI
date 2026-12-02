import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Report = {
  canApprove: boolean
  summary: Record<'issued' | 'used' | 'refunded' | 'expiredUnused' | 'outstanding' | 'grossPoints' | 'refundedPoints' | 'netPoints', number>
  offers: { id: string; title: string; approval_state: string; points: number; expires_at: string; allow_unused_refund: boolean }[]
}

export default function LoyaltyControls({ restaurantId, useRevision }: { restaurantId: string; useRevision: number }) {
  const [report, setReport] = useState<Report | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('serverai_loyalty_reconciliation', { p_venue: restaurantId })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return
        if (error) setErr('Loyalty reconciliation could not be loaded.')
        else setReport(data)
      })
    return () => controller.abort()
  }, [restaurantId, revision, useRevision])

  async function save(name: string, args: Record<string, unknown>) {
    setBusy(true)
    setErr('')
    try {
      const { error } = await supabase.rpc(name, { p_venue: restaurantId, ...args })
      if (error) throw error
      setRevision(value => value + 1)
    } catch {
      setErr('The offer change could not be confirmed. Check the details and venue access.')
    } finally { setBusy(false) }
  }
  const summary = report?.summary

  return <section className="space-y-3 rounded-xl border border-[#285044] bg-[#123127] p-5 text-sm">
    <h3 className="font-semibold">Loyalty offers and reconciliation</h3>
    {err && <p role="alert">{err} <button type="button" className="underline" onClick={() => {
      setErr(''); setRevision(value => value + 1)
    }}>Refresh</button></p>}
    {!summary && !err && <p role="status">Loading loyalty reconciliation…</p>}
    {summary && <>
      <p>All-time vouchers for this venue: {summary.issued} issued, {summary.used} used, {summary.refunded} refunded, {summary.expiredUnused} expired unused, {summary.outstanding} outstanding.</p>
      <p>Points: {summary.grossPoints} gross spent, {summary.refundedPoints} returned, {summary.netPoints} net spent.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        void save('serverai_draft_loyalty_offer', {
          p_title: data.get('title'), p_points: Number(data.get('points')),
          p_expires: new Date(String(data.get('expiry'))).toISOString(), p_refundable: data.get('refund') === 'on'
        })
      }}>
        <label>Offer title<input required maxLength={120} name="title" className="block rounded bg-[#102A24] p-2" /></label>
        <label>Point cost<input required min={1} max={2147483647} type="number" name="points" className="block w-28 rounded bg-[#102A24] p-2" /></label>
        <label>Expiry in your local time<input required type="datetime-local" name="expiry" className="block rounded bg-[#102A24] p-2" /></label>
        <label className="p-2"><input type="checkbox" name="refund" /> Allow points refunds before use and expiry</label>
        <button disabled={busy} className="rounded border border-[#285044] p-2">Create draft</button>
      </form>
      <ul className="divide-y divide-[#285044]">
        {report?.offers.map(offer => <li key={offer.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>{offer.title} · {offer.points} points · {offer.approval_state} · {new Date(offer.expires_at).toLocaleString()}
            {offer.allow_unused_refund && ' · unused points refunds allowed'}</span>
          {report.canApprove && <button type="button" disabled={busy}
            onClick={() => void save('serverai_decide_loyalty_offer', {
              p_offer: offer.id, p_state: offer.approval_state === 'approved' ? 'paused' : 'approved'
            })} className="rounded border border-[#285044] p-2">{offer.approval_state === 'approved' ? 'Pause offer' : 'Approve offer'}</button>}
        </li>)}
      </ul>
    </>}
  </section>
}

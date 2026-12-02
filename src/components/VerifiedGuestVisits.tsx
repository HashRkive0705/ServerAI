import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

type SharingRequest = { request_id: string; status: 'pending' | 'approved' | 'expired'; expires_at: string | null }

export default function VerifiedGuestVisits({ restaurantId, guestId }: { restaurantId: string; guestId: string }) {
  const [dates, setDates] = useState<string[] | null | undefined>(undefined)
  const [loadFailed, setLoadFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [reservationId, setReservationId] = useState('')
  const [sharing, setSharing] = useState<SharingRequest | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let controller: AbortController | undefined
    let recheck: ReturnType<typeof setTimeout> | undefined
    function conceal() {
      controller?.abort()
      clearTimeout(recheck)
      setDates(undefined)
      setSharing(null)
      setLoadFailed(false)
    }
    function verifyAccess() {
      conceal()
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      const request = new AbortController()
      controller = request
      const scope = { p_venue: restaurantId, p_guest: guestId }
      void (async () => {
        const { data: status, error } = await supabase.rpc('serverai_guest_sharing_status', scope).abortSignal(request.signal)
        if (request.signal.aborted) return
        if (error || (status !== null && (typeof status.request_id !== 'string' ||
          !['pending', 'approved', 'expired'].includes(status.status)))) throw new Error('Invalid sharing status')
        if (status?.status !== 'approved') {
          setSharing(status)
          setDates(null)
        } else {
          const { data, error: visitError } = await supabase.rpc('serverai_guest_verified_visits', scope).abortSignal(request.signal)
          if (request.signal.aborted) return
          if (visitError || (data !== null && (!Array.isArray(data) ||
            data.some(date => typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date))))) throw new Error('Invalid visit history')
          setDates(data)
          setSharing(data === null ? null : status)
        }
        if (status && status.status !== 'expired') recheck = setTimeout(verifyAccess, 30_000)
      })().catch(() => { if (!request.signal.aborted) setLoadFailed(true) })
    }
    verifyAccess()
    document.addEventListener('visibilitychange', verifyAccess)
    window.addEventListener('focus', verifyAccess)
    window.addEventListener('blur', conceal)
    return () => {
      controller?.abort()
      clearTimeout(recheck)
      document.removeEventListener('visibilitychange', verifyAccess)
      window.removeEventListener('focus', verifyAccess)
      window.removeEventListener('blur', conceal)
    }
  }, [restaurantId, guestId, revision])

  async function propose(event: FormEvent) {
    event.preventDefault()
    if (pending || !reservationId.trim()) return
    setPending(true)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('serverai_propose_guest_identity', {
        p_venue: restaurantId, p_guest: guestId, p_reservation: reservationId.trim()
      })
      if (error || typeof data !== 'string') throw new Error('Request was not confirmed')
      setRevision(value => value + 1)
    } catch {
      setMessage('Could not create the request. Check the reservation reference and your venue access.')
    } finally {
      setPending(false)
    }
  }

  async function withdraw() {
    if (pending || !sharing || sharing.status === 'expired') return
    setPending(true)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('serverai_end_guest_identity', { p_link: sharing.request_id })
      if (error || data !== true) throw new Error('Withdrawal was not confirmed')
      setDates(undefined)
      setSharing(null)
      setRevision(value => value + 1)
      setMessage(sharing.status === 'approved' ? 'Visit access revoked.' : 'Sharing request withdrawn.')
    } catch {
      setMessage('Could not withdraw the request. Check your venue access and try again.')
    } finally {
      setPending(false)
    }
  }

  return <section className="space-y-2 border-t border-[#285044] pt-4 text-sm">
    <h5 className="font-medium">Verified reservation visits</h5>
    <button type="button" className="text-[#E6B94F]" onClick={() => {
      setDates(undefined)
      setLoadFailed(false)
      setRevision(value => value + 1)
    }}>Refresh visits</button>
    {loadFailed ? <p role="alert">Could not load verified visits.</p>
      : dates === undefined ? <p role="status">Loading verified visits…</p>
        : dates === null ? <p>Customer approval is required to see reservation dates.</p>
          : dates.length === 0 ? <p>No completed reservation dates were found at this venue.</p>
            : <ul className="list-disc pl-4" aria-label="Up to 20 completed reservation dates">{dates.map(date => <li key={date}>{date}</li>)}</ul>}
    {sharing?.status === 'expired' && <p>The previous request expired. You can create a new request.</p>}
    {dates === null && (!sharing || sharing.status === 'expired') && <form onSubmit={propose} className="space-y-2">
      <label className="block">Completed reservation reference
        <input className="mt-1 block w-full rounded border border-[#285044] bg-[#101B17] p-2"
          value={reservationId} onChange={event => setReservationId(event.target.value)}
          disabled={pending} maxLength={160} required />
      </label>
      <button type="submit" disabled={pending} className="text-[#E6B94F]">Create consent request</button>
    </form>}
    {sharing?.status === 'pending' && <p role="status" className="break-all">
      The customer can review this request in their Portal profile. Request code {sharing.request_id}.
      {sharing.expires_at && <> Expires {new Date(sharing.expires_at).toLocaleString()}.</>}
    </p>}
    {sharing && sharing.status !== 'expired' && <button type="button" disabled={pending} className="text-[#E6B94F]" onClick={() => void withdraw()}>
      {sharing.status === 'approved' ? 'Revoke visit access' : 'Withdraw sharing request'}
    </button>}
    {message && <p role="status">{message}</p>}
  </section>
}

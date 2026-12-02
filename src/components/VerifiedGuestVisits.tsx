import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

export default function VerifiedGuestVisits({ restaurantId, guestId }: { restaurantId: string; guestId: string }) {
  const [dates, setDates] = useState<string[] | null | undefined>(undefined)
  const [loadFailed, setLoadFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [reservationId, setReservationId] = useState('')
  const [requestCode, setRequestCode] = useState('')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let controller: AbortController | undefined
    let recheck: ReturnType<typeof setTimeout> | undefined
    function conceal() {
      controller?.abort()
      clearTimeout(recheck)
      setDates(undefined)
      setLoadFailed(false)
    }
    function verifyAccess() {
      conceal()
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      const request = new AbortController()
      controller = request
      void supabase.rpc('serverai_guest_verified_visits', { p_venue: restaurantId, p_guest: guestId })
        .abortSignal(request.signal).then(({ data, error }) => {
          if (request.signal.aborted) return
          if (error || (data !== null && (!Array.isArray(data) ||
            data.some(date => typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date))))) setLoadFailed(true)
          else {
            setDates(data)
            if (Array.isArray(data)) recheck = setTimeout(verifyAccess, 30_000)
          }
        }, () => { if (!request.signal.aborted) setLoadFailed(true) })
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
    setRequestCode('')
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('serverai_propose_guest_identity', {
        p_venue: restaurantId, p_guest: guestId, p_reservation: reservationId.trim()
      })
      if (error || typeof data !== 'string') throw new Error('Request was not confirmed')
      setRequestCode(data)
    } catch {
      setMessage('Could not create the request. Check the reservation reference and your venue access.')
    } finally {
      setPending(false)
    }
  }

  async function withdraw() {
    if (pending || !requestCode) return
    setPending(true)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('serverai_end_guest_identity', { p_link: requestCode })
      if (error || data !== true) throw new Error('Withdrawal was not confirmed')
      setRequestCode('')
      setRevision(value => value + 1)
      setMessage('Sharing request withdrawn.')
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
    {dates === null && <form onSubmit={propose} className="space-y-2">
      <label className="block">Completed reservation reference
        <input className="mt-1 block w-full rounded border border-[#285044] bg-[#101B17] p-2"
          value={reservationId} onChange={event => { setReservationId(event.target.value); setRequestCode('') }}
          disabled={pending} maxLength={160} required />
      </label>
      <button type="submit" disabled={pending} className="text-[#E6B94F]">Create consent request</button>
    </form>}
    {requestCode && <p role="status" className="break-all">Give this request code to the customer to review in their Portal profile. {requestCode}</p>}
    {requestCode && <button type="button" disabled={pending} className="text-[#E6B94F]" onClick={() => void withdraw()}>
      End sharing request
    </button>}
    {message && <p role="status">{message}</p>}
  </section>
}

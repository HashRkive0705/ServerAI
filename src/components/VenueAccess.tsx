import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const field = 'rounded border border-[#285044] bg-[#081A15] px-2 py-1'
type Venue = { id: string; name: string }
type Grant = { user_id: string; role: string; state: string }

export function VenueInvitation({ reload }: { reload: () => void }) {
  const [invitation, setInvitation] = useState<{ name: string; role: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('serverai_venue_invitation').abortSignal(controller.signal).maybeSingle().then(result => {
      if (!controller.signal.aborted && result.data) setInvitation(result.data as { name: string; role: string })
    })
    return () => controller.abort()
  }, [])
  if (!invitation) return null
  return <div className="space-y-2 rounded border border-[#285044] p-3">
    <p>{invitation.name} invited you to join as {invitation.role}.</p>
    <button type="button" disabled={busy} className={field} onClick={async () => {
      setBusy(true)
      setError(false)
      try {
        const result = await supabase.rpc('serverai_accept_venue_invitation')
        if (result.error) throw result.error
        reload()
      } catch { setError(true) }
      finally { setBusy(false) }
    }}>{busy ? 'Accepting…' : 'Accept invitation'}</button>
    {error && <p role="alert">The invitation could not be accepted.</p>}
  </div>
}

export default function VenueAccess({ restaurantId, role, reload }: {
  restaurantId: string
  role: 'admin' | 'manager'
  reload: () => void
}) {
  const [venues, setVenues] = useState<Venue[]>([])
  const [grants, setGrants] = useState<Grant[]>([])
  const [target, setTarget] = useState('')
  const [assignment, setAssignment] = useState('staff')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const owner = venues.length > 0
  const canManage = owner || role === 'manager'

  useEffect(() => {
    if (role !== 'admin') return
    const controller = new AbortController()
    void supabase.rpc('serverai_owner_venues').abortSignal(controller.signal).then(({ data }) => {
      if (!controller.signal.aborted) setVenues(data ?? [])
    })
    return () => controller.abort()
  }, [role, restaurantId])

  useEffect(() => {
    if (!canManage) return
    const controller = new AbortController()
    void supabase.rpc('serverai_venue_staff', { p_restaurant_id: restaurantId })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return
        if (error) setMessage('Venue access records could not be loaded.')
        else setGrants(data ?? [])
      })
    return () => controller.abort()
  }, [canManage, restaurantId, revision])

  async function run(operation: () => PromiseLike<{ error: unknown }>, done: () => void) {
    setBusy(true)
    setMessage('')
    try {
      if ((await operation()).error) throw new Error('Venue access update failed')
      done()
    } catch { setMessage('Could not update venue access. Check the account and selected venue.') }
    finally { setBusy(false) }
  }
  if (!canManage) return null

  function setState(userId: string, state: string) {
    void run(() => supabase.rpc('serverai_set_venue_staff_state', {
      p_restaurant_id: restaurantId, p_user_id: userId, p_state: state
    }), () => setRevision(value => value + 1))
  }

  return <section className="m-3 space-y-2 rounded-xl border border-[#285044] bg-[#123127] p-3 text-sm">
    {owner && <label className="flex flex-wrap items-center gap-2">Active owner venue
      <select className={field} disabled={busy} value={restaurantId} onChange={event => {
        const next = event.target.value
        void run(() => supabase.rpc('serverai_switch_owner_venue', { p_restaurant_id: next }), reload)
      }}>
        {venues.map(venue => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
      </select>
    </label>}
    <details>
      <summary className="cursor-pointer font-semibold">Venue staff access</summary>
      <form className="my-2 flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault()
        void run(() => supabase.rpc('serverai_invite_venue_staff', {
          p_restaurant_id: restaurantId, p_user_id: target.trim(), p_role: assignment
        }), () => {
          setTarget('')
          setMessage('Invitation recorded. The staff member can accept it after signing in.')
          setRevision(value => value + 1)
        })
      }}>
        <label className="grid gap-1">Verified staff account ID
          <input required className={field} pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}" disabled={busy}
            value={target} onChange={event => setTarget(event.target.value)} />
        </label>
        <label className="grid gap-1">Venue role
          <select className={field} disabled={busy} value={assignment} onChange={event => setAssignment(event.target.value)}>
            <option value="staff">Staff</option><option value="kitchen">Kitchen</option>
            {owner && <option value="manager">Manager</option>}
          </select>
        </label>
        <button disabled={busy} className={field}>Record invitation</button>
      </form>
      <ul className="divide-y divide-[#285044]">
        {grants.map(grant => <li key={grant.user_id} className="flex flex-wrap items-center gap-2 py-1">
          <span className="break-all">{grant.user_id} · {grant.role} · {grant.state}</span>
          {grant.state === 'active' && <button type="button" disabled={busy} className={field} onClick={() => setState(grant.user_id, 'suspended')}>Suspend</button>}
          {grant.state === 'suspended' && <button type="button" disabled={busy} className={field} onClick={() => setState(grant.user_id, 'invited')}>Invite again</button>}
          {grant.state !== 'revoked' && <button type="button" disabled={busy} className={field} onClick={() => {
            if (window.confirm('Revoke this account’s access to the venue?')) setState(grant.user_id, 'revoked')
          }}>Revoke</button>}
        </li>)}
      </ul>
    </details>
    {message && <p role="status">{message}</p>}
  </section>
}

import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Notification = { id: string; target_day: string; state: 'unread' | 'read';
  evidence: { observed: number; baseline: number } }

export default function AnomalyInbox({ restaurantId, onInvestigationOpened }: {
  restaurantId: string
  onInvestigationOpened: () => void
}) {
  const [items, setItems] = useState<Notification[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [message, setMessage] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('serverai_manager_anomaly_inbox', { p_venue: restaurantId })
      .abortSignal(controller.signal).then(({ data, error: failure }) => {
        if (controller.signal.aborted) return
        if (failure || !Array.isArray(data)) setError('Could not load anomaly notifications.')
        else setItems(data)
      }, () => { if (!controller.signal.aborted) setError('Could not load anomaly notifications.') })
    return () => controller.abort()
  }, [restaurantId, revision])

  async function markRead(id: string) {
    setBusy(true)
    setError('')
    try {
      const { error: failure } = await supabase.rpc('serverai_read_manager_anomaly', {
        p_venue: restaurantId, p_notification: id
      })
      if (failure) throw failure
      setItems(rows => rows?.map(row => row.id === id ? { ...row, state: 'read' } : row) ?? null)
    } catch { setError('Could not confirm that this notification was read.') }
    finally { setBusy(false) }
  }

  async function openInvestigation(day: string) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const { error: failure } = await supabase.rpc('serverai_open_cover_investigation', {
        p_venue: restaurantId, p_day: day
      })
      if (failure) throw failure
      setMessage(`Investigation available for ${day}.`)
      onInvestigationOpened()
    } catch { setError('Could not confirm the investigation. Refresh and try again.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-2 text-sm">
    <div className="flex flex-wrap justify-between gap-2">
      <h4 className="font-medium">Manager anomaly notifications</h4>
      <button type="button" disabled={busy} onClick={() => {
        setError(''); setRevision(value => value + 1)
      }} className="text-[#E6B94F]">Refresh inbox</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!items && !error && <p role="status">Loading notifications…</p>}
    {items?.length === 0 && <p>No manager anomaly notifications.</p>}
    <ul className="divide-y divide-[#285044]">{items?.map(item => <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2">
      <span>{item.target_day} · {item.evidence.observed} covers vs median {item.evidence.baseline} · {item.state === 'read' ? 'Read' : 'Unread'}</span>
      {item.state === 'unread' && <button type="button" disabled={busy} className="underline" onClick={() => void markRead(item.id)}>Mark as read</button>}
      <button type="button" disabled={busy} className="underline" onClick={() => void openInvestigation(item.target_day)}>Open investigation</button>
    </li>)}</ul>
  </div>
}

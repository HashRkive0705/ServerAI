import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { recommendCoverReview } from '../lib/anomalyRecommendations'

type Notification = { id: string; target_day: string; state: 'unread' | 'read';
  investigation_state: 'not_opened' | 'open' | 'resolved';
  evidence: { observed: number; baseline: number; threshold?: number; sampleCount?: number } }

export default function AnomalyInbox({ restaurantId, onInvestigationOpened, investigationRevision }: {
  restaurantId: string
  onInvestigationOpened: () => void
  investigationRevision: number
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
  }, [restaurantId, revision, investigationRevision])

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
      setRevision(value => value + 1)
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
    <ul className="divide-y divide-[#285044]">{items?.map(item => {
      const review = recommendCoverReview(item.evidence)
      return <li key={item.id} className="space-y-2 py-3">
        <p>{item.target_day} · {item.evidence.observed} covers vs median {item.evidence.baseline} · {item.state === 'read' ? 'Read' : 'Unread'}</p>
        <p className="text-gray-300">Investigation: {item.investigation_state === 'open' ? 'Open' :
          item.investigation_state === 'resolved' ? 'Resolved' : 'Not opened'}</p>
        {review && <details>
          <summary>Why this was flagged and what to check</summary>
          <p className="mt-1 text-gray-300">{Math.abs(review.difference)} covers {review.difference > 0 ? 'above' : 'below'} the median of eight matching weekdays.
            The review threshold was {item.evidence.threshold} covers. Thresholds have yet to be validated on real venue histories.</p>
          <ul className="list-inside list-disc text-gray-300">{review.steps.map(step => <li key={step}>{step}</li>)}</ul>
        </details>}
        <div className="flex flex-wrap gap-3">
          {item.state === 'unread' && <button type="button" disabled={busy} className="underline" onClick={() => void markRead(item.id)}>Mark as read</button>}
          {item.investigation_state === 'not_opened' &&
            <button type="button" disabled={busy} className="underline" onClick={() => void openInvestigation(item.target_day)}>Open investigation</button>}
        </div>
      </li>
    })}</ul>
  </div>
}

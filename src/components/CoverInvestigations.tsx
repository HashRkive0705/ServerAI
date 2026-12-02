import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Investigation = {
  id: string
  observed_day: string
  evidence: { observed: number; baseline: number; threshold: number }
  resolved_at: string | null
  resolution: string | null
}

export default function CoverInvestigations({ restaurantId, anomalyDay, inboxRevision, onInvestigationChanged }: {
  restaurantId: string
  anomalyDay?: string
  inboxRevision: number
  onInvestigationChanged: () => void
}) {
  const [rows, setRows] = useState<Investigation[] | null>(null)
  const [selected, setSelected] = useState('')
  const [note, setNote] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('serverai_cover_investigations', { p_venue: restaurantId })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return
        if (error || !Array.isArray(data)) setMessage('Could not load investigations.')
        else setRows(data)
      }, () => { if (!controller.signal.aborted) setMessage('Could not load investigations.') })
    return () => controller.abort()
  }, [restaurantId, revision, inboxRevision])

  async function save(name: string, args: Record<string, unknown>) {
    setBusy(true)
    setMessage('')
    try {
      const { error } = await supabase.rpc(name, { p_venue: restaurantId, ...args })
      if (error) throw error
      setSelected('')
      setNote('')
      setRevision(value => value + 1)
      onInvestigationChanged()
    } catch {
      setMessage('Could not confirm the change. Refresh to check the latest investigation state.')
    } finally { setBusy(false) }
  }

  return <div className="space-y-2 text-sm">
    <div className="flex flex-wrap justify-between gap-2">
      <h4 className="font-medium">Cover investigations</h4>
      <button type="button" disabled={busy} onClick={() => {
        setMessage(''); setRevision(value => value + 1)
      }} className="text-[#E6B94F]">Refresh investigations</button>
    </div>
    {message && <p role="status">{message}</p>}
    {!rows && !message && <p role="status">Loading investigations…</p>}
    {anomalyDay && rows && !rows.some(row => row.observed_day === anomalyDay) &&
      <button type="button" disabled={busy} className="rounded border border-[#285044] p-2"
        onClick={() => void save('serverai_open_cover_investigation', { p_day: anomalyDay })}>Open an investigation for {anomalyDay}</button>}
    {rows?.length === 0 && <p>No investigations recorded.</p>}
    <ul className="divide-y divide-[#285044]">{rows?.map(row => <li key={row.id} className="space-y-1 py-2">
      <p>{row.observed_day} · {row.resolved_at ? 'Resolved' : 'Open'} · {row.evidence.observed} covers vs median {row.evidence.baseline}</p>
      {row.resolved_at ? <p className="whitespace-pre-wrap text-gray-300">{row.resolution}</p>
        : selected === row.id ? <form className="space-y-1" onSubmit={event => {
          event.preventDefault()
          if (note.trim()) void save('serverai_resolve_cover_investigation', { p_id: row.id, p_note: note.trim() })
        }}>
          <label>Resolution note <textarea required maxLength={500} value={note} disabled={busy}
            onChange={event => setNote(event.target.value)} className="block w-full rounded bg-[#102A24] p-2" /></label>
          <p className="text-xs text-gray-300">Record what was checked. Leave out customer information.</p>
          <button disabled={busy || !note.trim()} className="rounded border border-[#285044] p-2">Confirm resolution</button>
          <button type="button" disabled={busy} className="ml-2 underline" onClick={() => setSelected('')}>Cancel</button>
        </form> : <button type="button" disabled={busy} className="underline" onClick={() => { setNote(''); setSelected(row.id) }}>Review resolution</button>}
    </li>)}</ul>
  </div>
}

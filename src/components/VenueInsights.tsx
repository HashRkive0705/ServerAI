import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const cohorts = [
  ['recent_single', 'One recorded visit, active in the last 30 days'],
  ['recent_repeat', 'Repeat visits, active in the last 30 days'],
  ['inactive_30_days', 'Last recorded visit more than 30 days ago']
] as const

type Insights = {
  through: string
  segments: Record<typeof cohorts[number][0], number | null>
  discrepancies: { id: string; name: string; unit: string; counted_at: string; difference: number; previous_stock: number; counted_stock: number }[]
}

export default function VenueInsights({ restaurantId, onOpenInventory }: { restaurantId: string; onOpenInventory: () => void }) {
  const [data, setData] = useState<Insights | null>(null)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('serverai_venue_insights', { p_restaurant: restaurantId })
      .abortSignal(controller.signal).then(({ data: result, error }) => {
        if (controller.signal.aborted) return
        if (error || !result?.segments || !Array.isArray(result.discrepancies)) setFailed(true)
        else setData(result)
      }, () => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [restaurantId, revision])

  return <section className="space-y-4 rounded-xl border border-[#285044] bg-[#123127] p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Venue activity and stock exceptions</h3>
      <button type="button" className="text-sm text-[#E6B94F]" onClick={() => {
        setFailed(false); setData(null); setRevision(previous => previous + 1)
      }}>Refresh</button>
    </div>
    {failed && <p role="alert" className="text-sm">Could not load venue insights. Check your access and try again.</p>}
    {!failed && !data && <p role="status" className="text-sm">Loading venue insights…</p>}
    {data && <>
      <div>
        <h4 className="font-medium">Reservation customer groups</h4>
        <p className="mt-1 text-sm text-gray-300">Identified customers with completed reservations in the 90 days through {data.through}. Groups with fewer than five customers are withheld.</p>
        <dl className="mt-2 divide-y divide-[#285044] text-sm">
          {cohorts.map(([key, label]) => <div key={key} className="flex justify-between gap-3 py-2">
            <dt>{label}</dt><dd>{data.segments[key] ?? 'Withheld'}</dd>
          </div>)}
        </dl>
      </div>
      <div>
        <h4 className="font-medium">Physical count discrepancies</h4>
        <p className="mt-1 text-sm text-gray-300">Up to 20 recent counts that differed from the ledger in the past 30 days.</p>
        {data.discrepancies.length ? <>
          <ul className="mt-2 divide-y divide-[#285044] text-sm">{data.discrepancies.map(row => <li key={row.id} className="py-2">
            {row.name} · counted {row.counted_stock} {row.unit} · ledger {row.previous_stock} {row.unit}
            {' '}· {row.difference > 0 ? '+' : ''}{row.difference} {row.unit} · {new Date(row.counted_at).toLocaleString()}
          </li>)}</ul>
          <button type="button" className="mt-2 text-sm text-[#E6B94F]" onClick={onOpenInventory}>Review stock ledger</button>
        </> : <p className="mt-2 text-sm">No discrepancies were recorded in this period.</p>}
      </div>
    </>}
  </section>
}

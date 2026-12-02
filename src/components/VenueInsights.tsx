import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import CoverInvestigations from './CoverInvestigations'
import AnomalyInbox from './AnomalyInbox'
import { customerGroupReview, stockCountReview } from '../lib/venueRecommendations'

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
type CoverCheck = {
  status: 'insufficient_history' | 'above' | 'below' | 'within_range'
  date: string
  observed: number | null
  sampleCount: number
  baseline?: number
  threshold?: number
}

export default function VenueInsights({ restaurantId, onOpenInventory }: { restaurantId: string; onOpenInventory: () => void }) {
  const [data, setData] = useState<Insights | null>(null)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [covers, setCovers] = useState<CoverCheck | null>(null)
  const [coversFailed, setCoversFailed] = useState(false)
  const [inboxRevision, setInboxRevision] = useState(0)
  const [investigationRevision, setInvestigationRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('serverai_venue_insights', { p_restaurant: restaurantId })
      .abortSignal(controller.signal).then(({ data: result, error }) => {
        if (controller.signal.aborted) return
        if (error || !result?.segments || !Array.isArray(result.discrepancies)) setFailed(true)
        else setData(result)
      }, () => { if (!controller.signal.aborted) setFailed(true) })
    void supabase.rpc('serverai_reservation_cover_anomaly', { p_venue: restaurantId })
      .abortSignal(controller.signal).then(({ data: result, error }) => {
        if (controller.signal.aborted) return
        if (error || !result) setCoversFailed(true)
        else setCovers(result)
      }, () => { if (!controller.signal.aborted) setCoversFailed(true) })
    return () => controller.abort()
  }, [restaurantId, revision])

  return <section className="space-y-4 rounded-xl border border-[#285044] bg-[#123127] p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Venue activity and stock exceptions</h3>
      <button type="button" className="text-sm text-[#E6B94F]" onClick={() => {
        setFailed(false); setData(null); setCovers(null); setCoversFailed(false); setRevision(previous => previous + 1)
      }}>Refresh</button>
    </div>
    {failed && <p role="alert" className="text-sm">Could not load venue insights. Check your access and try again.</p>}
    {!failed && !data && <p role="status" className="text-sm">Loading venue insights…</p>}
    <div className="space-y-1 text-sm">
      <h4 className="font-medium">Reservation cover anomaly check</h4>
      {coversFailed && <p role="alert">Could not check reservation covers.</p>}
      {!coversFailed && !covers && <p role="status">Checking reservation covers…</p>}
      {covers && <p className="text-gray-300">
        {covers.status === 'insufficient_history'
          ? `Insufficient recorded covers for ${covers.date}. Found ${covers.sampleCount} of eight matching prior weekdays.`
          : `${covers.date}: ${covers.observed} covers vs weekday median ${covers.baseline}. Review threshold: ${covers.threshold} covers.`}
      </p>}
      {covers && (covers.status === 'above' || covers.status === 'below') && <p className="text-amber-200">
        Recorded covers were {covers.status} the usual range. Review booking completion and service changes for that day.
      </p>}
    </div>
    <CoverInvestigations restaurantId={restaurantId} inboxRevision={inboxRevision}
      onInvestigationChanged={() => setInvestigationRevision(value => value + 1)}
      anomalyDay={covers?.status === 'above' || covers?.status === 'below' ? covers.date : undefined} />
    <AnomalyInbox restaurantId={restaurantId} investigationRevision={investigationRevision}
      onInvestigationOpened={() => setInboxRevision(value => value + 1)} />
    {data && <>
      <div>
        <h4 className="font-medium">Reservation customer groups</h4>
        <p className="mt-1 text-sm text-gray-300">Identified customers with completed reservations in the 90 days through {data.through}. Multiple bookings on the same venue-local date count as one visit day. Groups with fewer than five customers are withheld.</p>
        <dl className="mt-2 divide-y divide-[#285044] text-sm">
          {cohorts.map(([key, label]) => {
            const count = data.segments[key]
            const review = customerGroupReview(key, count)
            return <div key={key} className="py-2">
              <div className="flex justify-between gap-3"><dt>{label}</dt><dd>{count ?? 'Withheld'}</dd></div>
              {review && <dd className="mt-1 text-gray-300">{review}</dd>}
            </div>
          })}
        </dl>
        <p className="mt-2 text-sm text-gray-300">These counts cover identified reservation customers. Walk-ins and customers with no completed reservation may be missing. Withheld groups cannot support a recommendation.</p>
      </div>
      <div>
        <h4 className="font-medium">Physical count discrepancies</h4>
        <p className="mt-1 text-sm text-gray-300">Up to 20 recent counts that differed from the ledger in the past 30 days.</p>
        {data.discrepancies.length ? <>
          <ul className="mt-2 divide-y divide-[#285044] text-sm">{data.discrepancies.map(row => {
            const review = stockCountReview(row)
            return <li key={row.id} className="py-2">
              {row.name} · counted {row.counted_stock} {row.unit} · ledger {row.previous_stock} {row.unit}
              {' '}· {row.difference > 0 ? '+' : ''}{row.difference} {row.unit} · {new Date(row.counted_at).toLocaleString()}
              {review && <p className="mt-1 text-gray-300">{review}</p>}
            </li>
          })}</ul>
          <button type="button" className="mt-2 text-sm text-[#E6B94F]" onClick={onOpenInventory}>Review stock ledger</button>
        </> : <p className="mt-2 text-sm">No discrepancies were recorded in this period.</p>}
      </div>
    </>}
  </section>
}

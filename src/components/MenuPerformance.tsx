import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Report = { through: string; ticketCount: number; excludedLines: number;
  items: { menu_id: string; name: string; latest: number; previous: number }[] }

export default function MenuPerformance({ restaurantId }: { restaurantId: string }) {
  const [report, setReport] = useState<Report | null>(null)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void supabase.rpc('serverai_menu_performance', { p_venue: restaurantId })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return
        if (error || !Array.isArray(data?.items)) setFailed(true)
        else setReport(data)
      }, () => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [restaurantId, revision])

  return <section className="space-y-3 rounded-xl border border-[#285044] bg-[#123127] p-5 text-sm">
    <div className="flex justify-between gap-2">
      <h3 className="font-semibold">Menu item volume</h3>
      <button type="button" className="text-[#E6B94F]" onClick={() => {
        setReport(null); setFailed(false); setRevision(value => value + 1)
      }}>Refresh menu report</button>
    </div>
    {failed && <p role="alert">Could not load the menu report. Check venue access and retry.</p>}
    {!failed && !report && <p role="status">Loading menu report…</p>}
    {report && <>
      <p className="text-gray-300">Up to 20 items ranked by quantity on served or completed tickets. Compares two seven-day periods by ticket creation date through {report.through}.</p>
      <p>{report.ticketCount} tickets reviewed · {report.excludedLines} unmatched or invalid lines excluded.</p>
      {report.items.length ? <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr className="border-b border-[#285044]"><th className="py-2">Menu item</th><th>Latest 7 days</th><th>Prior 7 days</th></tr></thead>
          <tbody>{report.items.map(item => <tr key={item.menu_id} className="border-b border-[#285044]">
            <th scope="row" className="py-2 pr-2 font-normal">{item.name}</th><td>{item.latest}</td><td>{item.previous}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p>No eligible menu lines were recorded in this period.</p>}
    </>}
  </section>
}

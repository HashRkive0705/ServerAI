import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { inventoryReconciliationCsv, type ReconciliationRow } from '../lib/inventoryReconciliation'

export default function InventoryReconciliation({ restaurantId }: { restaurantId: string }) {
  const [rows, setRows] = useState<ReconciliationRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function refresh() {
    setBusy(true)
    setError('')
    try {
      const result = await supabase.rpc('serverai_inventory_reconciliation', { p_restaurant_id: restaurantId })
      if (result.error) throw result.error
      setRows(result.data ?? [])
    } catch {
      setRows(null)
      setError('Could not load the reconciliation report. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function download() {
    if (!rows?.length || busy) return
    const url = URL.createObjectURL(new Blob([inventoryReconciliationCsv(rows)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'inventory-reconciliation.csv'
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <details className="rounded-xl border border-[#285044] bg-[#123127] p-4">
    <summary className="cursor-pointer font-semibold text-white">Stock reconciliation report</summary>
    <button type="button" disabled={busy} onClick={() => void refresh()}
      className="my-3 rounded bg-[#E6B94F] px-3 py-2 text-sm text-black">
      {busy ? 'Loading…' : 'Refresh report'}
    </button>
    {rows && rows.length > 0 && <button type="button" disabled={busy} onClick={download}
      className="ml-2 rounded border border-[#285044] px-3 py-2 text-sm text-white">
      Download displayed CSV
    </button>}
    {error && <p role="alert" className="text-sm">{error}</p>}
    {rows?.length === 0 && <p role="status" className="text-sm">No inventory items to report.</p>}
    {rows && rows.length > 0 && <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b border-[#285044]">
          {['Ingredient', 'Current stock', 'Net movement · 30 days', 'Net recipe usage · 30 days', 'Last physical count']
            .map(label => <th key={label} className="px-2 py-2" scope="col">{label}</th>)}
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.id} className="border-b border-[#285044]">
          <th scope="row" className="px-2 py-2">{row.name}</th>
          <td className="px-2">{row.current_stock} {row.unit}</td>
          <td className="px-2">{row.net_movement} {row.unit}</td>
          <td className="px-2">{row.recipe_usage} {row.unit}</td>
          <td className="px-2">{row.last_counted_at
            ? `${row.last_counted_stock} ${row.unit} · ${new Date(row.last_counted_at).toLocaleString()}`
            : 'No count recorded'}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </details>
}

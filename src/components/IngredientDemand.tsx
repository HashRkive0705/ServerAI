import { useEffect, useState } from 'react'
import type { InventoryItem } from '../types'
import { ingredientDemand, ingredientStockGap } from '../lib/ingredientDemand'
import { supabase } from '../lib/supabase'
import PurchasePlanning from './PurchasePlanning'

export default function IngredientDemand({ restaurantId, inventory, onPurchaseCreated }: {
  restaurantId: string
  inventory: InventoryItem[]
  onPurchaseCreated: () => void
}) {
  const [itemId, setItemId] = useState('')
  const [history, setHistory] = useState<{ observed_day: string; quantity: number | null }[]>([])
  const [result, setResult] = useState<ReturnType<typeof ingredientDemand>>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'insufficient' | 'error'>('idle')
  const item = inventory.find(candidate => candidate.id === itemId)
  const gap = item && result ? ingredientStockGap(result.estimate, item.currentStock, item.minStock) : null

  useEffect(() => {
    if (!itemId) return
    const controller = new AbortController()
    void supabase.rpc('serverai_ingredient_demand_history', {
      p_restaurant_id: restaurantId, p_item_id: itemId
    }).abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return
      if (error || !Array.isArray(data)) {
        setStatus('error')
        return
      }
      const estimate = ingredientDemand(data)
      setHistory(data)
      setResult(estimate)
      setStatus(estimate ? 'ready' : 'insufficient')
    })
    return () => controller.abort()
  }, [itemId, restaurantId])

  const quantityFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 5 })
  return (
    <section className="space-y-3 rounded-xl border border-[#285044] bg-[#123127] p-5">
      <h3 className="font-semibold">Ingredient demand</h3>
      <label className="flex items-center gap-3 text-sm">
        Ingredient
        <select value={itemId} onChange={event => {
          setItemId(event.target.value)
          setHistory([])
          setResult(null)
          setStatus(event.target.value ? 'loading' : 'idle')
        }} className="max-w-full rounded border border-[#285044] bg-[#102A24] p-2">
          <option value="">Choose an ingredient</option>
          {inventory.map(ingredient => <option key={ingredient.id} value={ingredient.id}>{ingredient.name}</option>)}
        </select>
      </label>
      <div aria-live="polite" className="text-sm text-gray-300">
        {status === 'loading' && 'Loading recorded recipe usage…'}
        {status === 'error' && 'Ingredient history is unavailable. Check your venue access or select the ingredient again.'}
        {status === 'insufficient' && 'An estimate needs recorded recipe usage on each of the last eight matching weekdays.'}
        {history.length > 0 && item && <details className="my-2">
          <summary>Historical recipe usage</summary>
          <ul className="mt-1 space-y-1">{history.map(day => <li key={day.observed_day}>
            {day.observed_day} · {day.quantity === null ? 'Missing observation' : `${quantityFormat.format(day.quantity)} ${item.unit}`}
          </li>)}</ul>
        </details>}
        {status === 'ready' && item && result && <>
          <p>Estimated recipe usage for {result.date}: <strong>{quantityFormat.format(result.estimate)} {item.unit}</strong>.</p>
          <p className="mt-1">Average error over {result.evaluationWeeks} earlier weeks: {quantityFormat.format(result.mae)} {item.unit}.</p>
          {gap !== null && gap > 0 && <p className="mt-2 text-amber-200">
            Projected stock gap: {quantityFormat.format(gap)} {item.unit} to cover estimated usage and retain the recorded minimum.
            Check incoming deliveries and supplier lead times before ordering.
          </p>}
        </>}
      </div>
      {item && <PurchasePlanning key={item.id} restaurantId={restaurantId} item={item} onPurchaseCreated={onPurchaseCreated} />}
    </section>
  )
}

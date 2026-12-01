import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { InventoryItem, MenuItem } from '../types'

export default function RecipeEditor({ restaurantId, menuItems, inventory }: {
  restaurantId: string
  menuItems: MenuItem[]
  inventory: InventoryItem[]
}) {
  const [menuId, setMenuId] = useState('')
  const [itemId, setItemId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [revision, setRevision] = useState(0)
  const [ingredients, setIngredients] = useState<{ inventory_item_id: string; quantity: number; unit: string }[]>([])
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const item = inventory.find(row => row.id === itemId)
  const menu = menuItems.find(row => row.id === menuId)

  useEffect(() => {
    setIngredients([])
    if (!menuId) return
    const controller = new AbortController()
    void (async () => {
      const { data, error } = await supabase.from('recipes')
        .select('recipe_ingredients(inventory_item_id,quantity,unit)')
        .eq('restaurant_id', restaurantId).eq('menu_item_id', menuId)
        .abortSignal(controller.signal).maybeSingle()
      if (controller.signal.aborted) return
      if (error) setMessage('Could not read the recipe.')
      else setIngredients(data?.recipe_ingredients ?? [])
    })()
    return () => controller.abort()
  }, [menuId, restaurantId, revision])

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!menu || !item || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0) return
    setSaving(true)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('create_recipe', {
        p_menu_item_id: menu.id, p_name: menu.name,
        p_ingredients: [{ inventory_item_id: item.id, quantity: Number(quantity), unit: item.unit }]
      })
      if (error || !data) throw new Error('Could not save the ingredient quantity.')
      setMessage('Ingredient saved.')
      setRevision(value => value + 1)
    } catch {
      setMessage('Could not save the ingredient quantity.')
    } finally {
      setSaving(false)
    }
  }

  return <details className="rounded-xl border border-[#285044] bg-[#123127] p-4">
    <summary className="cursor-pointer font-semibold text-white">Recipe ingredients</summary>
    <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
      <label className="grid gap-1">Menu item
        <select required value={menuId} disabled={saving} onChange={event => {
          setMenuId(event.target.value)
          setItemId('')
          setQuantity('')
          setMessage('')
        }} className="max-w-52 rounded border border-[#285044] bg-[#081A15] p-2">
          <option value="">Choose a menu item</option>
          {menuItems.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1">Inventory ingredient
        <select required value={itemId} disabled={!menuId || saving} onChange={event => {
          const id = event.target.value
          setItemId(id)
          setQuantity(String(ingredients.find(row => row.inventory_item_id === id)?.quantity ?? ''))
        }} className="max-w-52 rounded border border-[#285044] bg-[#081A15] p-2">
          <option value="">Choose an ingredient</option>
          {inventory.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1">Quantity per serving{item?.unit ? ` (${item.unit})` : ''}
        <input required type="number" min="0" step="any" value={quantity} disabled={saving}
          onChange={event => setQuantity(event.target.value)}
          className="w-36 rounded border border-[#285044] bg-[#081A15] p-2" />
      </label>
      <button disabled={saving || !menu || !item || Number(quantity) <= 0} className="rounded bg-[#E6B94F] p-2 text-black">
        {saving ? 'Saving…' : 'Save ingredient'}
      </button>
    </form>
    {ingredients.length > 0 && <ul className="mt-3 space-y-1 text-sm">
      {ingredients.map(row => <li key={row.inventory_item_id}>
        {inventory.find(item => item.id === row.inventory_item_id)?.name ?? row.inventory_item_id} · {row.quantity} {row.unit}
      </li>)}
    </ul>}
    {message && <p role="status" className="mt-2 text-sm">{message}</p>}
  </details>
}

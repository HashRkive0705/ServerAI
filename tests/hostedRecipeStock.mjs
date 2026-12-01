import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { inventoryReconciliationCsv } from '../src/lib/inventoryReconciliation.ts'

const key = process.env.HAYSA_TEST_KEY
const tenant = process.env.HAYSA_RECIPE_TEST_VENUE
const menuId = process.env.HAYSA_RECIPE_TEST_MENU
const stockId = process.env.HAYSA_RECIPE_TEST_STOCK
const managerEmail = process.env.HAYSA_RECIPE_TEST_MANAGER
const otherEmail = process.env.HAYSA_RECIPE_TEST_OTHER_MANAGER
const password = process.env.HAYSA_TEST_PASSWORD
assert.match(key ?? '', /^sb_publishable_/)
assert.match(tenant ?? '', /^[a-f0-9-]{36}$/)
assert.match(managerEmail ?? '', /@example\.invalid$/)
assert.match(otherEmail ?? '', /@example\.invalid$/)
assert.ok(menuId && stockId && password, 'Set the synthetic recipe and fixture credentials')

const makeClient = () => createClient('https://cpcvfaunevrsmxsdlfqa.supabase.co', key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
})
const manager = makeClient()
const other = makeClient()
const orders = []
const get = ({ data, error }, action) => {
  if (error) throw new Error(`${action} failed (${error.code ?? 'unknown'})`)
  return data
}
const close = (actual, expected) => {
  assert.ok(Math.abs(actual - expected) < 1e-9, `Expected ${expected}, received ${actual}`)
}

try {
  get(await manager.auth.signInWithPassword({ email: managerEmail, password }), 'Manager sign-in')
  get(await other.auth.signInWithPassword({ email: otherEmail, password }), 'Other manager sign-in')
  const venue = get(await manager.from('restaurants').select('name').eq('id', tenant).single(), 'Fixture venue')
  assert.match(venue.name, /^Synthetic/)
  const recipe = get(await manager.from('recipes').select('recipe_ingredients(inventory_item_id,quantity)')
    .eq('restaurant_id', tenant).eq('menu_item_id', menuId).single(), 'Fixture recipe')
  assert.equal(recipe.recipe_ingredients.length, 1, 'Use a synthetic single-ingredient recipe')
  assert.equal(recipe.recipe_ingredients[0].inventory_item_id, stockId)
  const perServing = Number(recipe.recipe_ingredients[0].quantity)
  const report = async () => get(await manager.rpc('serverai_inventory_reconciliation', {
    p_restaurant_id: tenant
  }), 'Stock reconciliation').find(row => row.id === stockId)
  const initial = await report()
  assert.ok(initial, 'Fixture ingredient must appear in the reconciliation report')
  assert.ok(perServing > 0 && initial.current_stock >= perServing)
  const excess = Math.floor(initial.current_stock / perServing) + 2
  assert.ok(excess <= 10000, 'Choose a fixture with limited starting stock')
  assert.equal((await other.rpc('serverai_inventory_reconciliation', { p_restaurant_id: tenant })).error?.code, '42501')

  async function create(quantity) {
    const id = 'recipe-smoke-' + randomUUID()
    const order = { id, restaurant_id: tenant, customer_name: 'Synthetic recipe smoke',
      table_no: 'Fixture', status: 'Ready', total: 0, time: '12:00',
      items: [{ menuItemId: menuId, quantity }] }
    get(await manager.from('orders').insert(order), 'Create synthetic order')
    orders.push(id)
    return id
  }
  const change = (id, status) => manager.from('orders').update({ status })
    .eq('restaurant_id', tenant).eq('id', id).select('status').single()

  const shortfall = await create(excess)
  assert.equal((await change(shortfall, 'Served')).error?.code, '23514')
  assert.equal(get(await manager.from('orders').select('status').eq('id', shortfall).single(), 'Read shortfall').status, 'Ready')
  const order = await create(1)
  assert.deepEqual(get(await other.from('orders').select('id').eq('id', order), 'Cross-tenant order read'), [])
  assert.deepEqual(get(await other.from('orders').update({ status: 'Served' }).eq('id', order).select('id'),
    'Cross-tenant order update'), [])
  get(await change(order, 'Served'), 'Serve order')
  get(await change(order, 'Served'), 'Repeat serve')
  const after = await report()
  close(after.current_stock, initial.current_stock - perServing)
  close(after.recipe_usage, initial.recipe_usage + perServing)
  close(after.net_movement, initial.net_movement - perServing)
  const csv = inventoryReconciliationCsv([after])
  assert.ok(csv.includes(`,"${after.unit}",${after.current_stock},${after.net_movement},${after.recipe_usage},`),
    'CSV should preserve the exact hosted quantities')
  get(await change(order, 'Cancelled'), 'Reverse served order')
  get(await change(order, 'Cancelled'), 'Repeat reversal')
  const reversed = await report()
  close(reversed.current_stock, initial.current_stock)
  close(reversed.recipe_usage, initial.recipe_usage)
  assert.equal(inventoryReconciliationCsv([reversed]), inventoryReconciliationCsv([initial]))
  console.log('Hosted recipe deduction, retries, shortfall, reversal, tenant isolation, reporting, and CSV passed')
} finally {
  await Promise.allSettled(orders.map(id => manager.from('orders').update({ status: 'Cancelled' }).eq('restaurant_id', tenant).eq('id', id)))
  await Promise.allSettled([manager.auth.signOut(), other.auth.signOut()])
}

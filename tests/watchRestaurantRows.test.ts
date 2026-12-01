import assert from 'node:assert/strict'
import test from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { watchRestaurantRows } from '../src/lib/watchRestaurantRows'

test('restaurant snapshots refresh after changes and reconnect, coalesce events, and abort on cleanup', async () => {
  let notify = () => {}
  let status = (_state: string) => {}
  let removed = false
  const events: string[] = []
  const channel = {
    on(_event: string, filter: {event: string}, callback: () => void) {
      assert.deepEqual(filter, {
        event: filter.event, schema: 'public', table: 'inventory_items', filter: 'restaurant_id=eq.venue-a'
      })
      events.push(filter.event)
      notify = callback
      return this
    },
    subscribe(callback: typeof status) {
      status = callback
      return this
    }
  }
  const client = {
    channel(topic: string) {
      assert.equal(topic, 'serverai-inventory_items-venue-a')
      return channel
    },
    async removeChannel(value: typeof channel) {
      assert.equal(value, channel)
      removed = true
    }
  }
  const signals: AbortSignal[] = []
  const requests: (() => void)[] = []
  const cleanup = watchRestaurantRows(client as unknown as SupabaseClient, 'inventory_items', 'venue-a', signal => {
    signals.push(signal)
    return new Promise(resolve => requests.push(resolve))
  })
  try {
    assert.deepEqual(events, ['INSERT', 'UPDATE'])
    assert.equal(requests.length, 1)
    notify()
    notify()
    status('SUBSCRIBED')
    await cleanup.refresh()
    assert.equal(requests.length, 1)
    requests[0]()
    await Promise.resolve()
    assert.equal(requests.length, 2)
    cleanup()
    requests[1]()
    status('SUBSCRIBED')
    notify()
    await cleanup.refresh()
    await Promise.resolve()
    assert.equal(requests.length, 2)
    assert.ok(signals.every(signal => signal.aborted))
    assert.ok(removed)
  } finally {
    if (!removed) cleanup()
  }
})

test('a projected kitchen snapshot refreshes without subscribing to raw order changes', async () => {
  const client = {
    channel() { assert.fail('The kitchen must not subscribe to raw order changes') }
  }
  const scopes: AbortSignal[] = []
  const stop = watchRestaurantRows(client as unknown as SupabaseClient, 'orders', 'venue-a', async signal => {
    scopes.push(signal)
  }, { realtime: false })
  try {
    await Promise.resolve()
    await stop.refresh()
    assert.equal(scopes.length, 2)
  } finally {
    stop()
  }
  assert.ok(scopes.every(scope => scope.aborted))
})

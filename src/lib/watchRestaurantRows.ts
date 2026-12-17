import type { SupabaseClient } from '@supabase/supabase-js'

/** Realtime notifications invalidate the snapshot. Reads always go through RLS. */
export function watchRestaurantRows(
  client: SupabaseClient,
  table: 'orders' | 'reservations' | 'tables' | 'inventory_items' | 'waitlist_entries',
  restaurantId: string,
  load: (signal: AbortSignal) => Promise<void>,
  options: { realtime?: boolean; intervalMs?: number } = {}
) {
  const controller = new AbortController()
  let loading = false
  let queued = false

  async function refresh() {
    if (controller.signal.aborted) return
    if (loading) {
      queued = true
      return
    }
    loading = true
    try {
      do {
        queued = false
        try {
          await load(controller.signal)
        } catch (error) {
          if (!controller.signal.aborted) console.error('Restaurant snapshot refresh failed:', table, error)
        }
      } while (queued && !controller.signal.aborted)
    } finally {
      loading = false
    }
  }

  const channel = options.realtime === false ? null : client.channel(`serverai-${table}-${restaurantId}`)
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table, filter: `restaurant_id=eq.${restaurantId}`
    }, refresh)
    .on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table, filter: `restaurant_id=eq.${restaurantId}`
    }, refresh)
    .subscribe(status => {
      if (status === 'SUBSCRIBED') void refresh()
    })
  void refresh()
  const interval = setInterval(refresh, options.intervalMs ?? 30_000)
  globalThis.window?.addEventListener('focus', refresh)

  function stop() {
    controller.abort()
    clearInterval(interval)
    globalThis.window?.removeEventListener('focus', refresh)
    if (channel) void client.removeChannel(channel)
  }
  return Object.assign(stop, { refresh })
}

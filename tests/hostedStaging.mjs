import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { createClient } from '@supabase/supabase-js'

const url = 'https://cpcvfaunevrsmxsdlfqa.supabase.co'
const key = process.env.HAYSA_TEST_KEY
const password = process.env.HAYSA_TEST_PASSWORD
const fixtureRun = process.env.HAYSA_TEST_RUN
const restaurant = process.env.HAYSA_TEST_RESTAURANT
assert.match(key ?? '', /^sb_publishable_/)
assert.match(fixtureRun ?? '', /^[a-f0-9]{10}$/)
assert.match(restaurant ?? '', /^[a-f0-9-]{36}$/)
assert.ok(password, 'Synthetic staging fixture password required')

const makeClient = () => createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
})
const clients = Array.from({ length: 4 }, makeClient)
const [customerA, customerB, managerA, managerB] = clients
const customers = [customerA, customerB]
const channels = []
const events = [[], []]

function unwrap({ data, error }, operation) {
  if (error) throw new Error(`${operation} failed (${error.code ?? 'unknown'}): ${error.message}`)
  return data
}

try {
  await Promise.all(clients.map(async (client, index) => {
    const email = `acceptance-${fixtureRun}-${index}@example.invalid`
    const { session } = unwrap(await client.auth.signInWithPassword({ email, password }), `Hosted Auth login ${index}`)
    assert.ok(session?.access_token)
    await client.realtime.setAuth(session.access_token)
  }))
  console.log('Hosted Auth issued four JWT sessions')

  assert.ok((await makeClient().from('reservations').select('id').limit(1)).error)
  const { user } = unwrap(await customerA.auth.getUser(), 'Read customer identity')
  assert.ok((await customerA.from('profiles').update({ role: 'admin' }).eq('id', user.id)).error)
  await Promise.all(customers.map(async (client, index) => {
    unwrap(await client.rpc('customer_portal_save_profile', {
      p_name: `Synthetic customer ${index}`, p_city: 'Chennai'
    }), 'Save customer profile')
  }))

  await Promise.all([managerA, managerB].map((client, index) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Realtime subscription timed out for manager ${index}`)), 12_000)
    const channel = client.channel(`haysa-acceptance-${randomUUID()}`).on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'reservations', filter: `restaurant_id=eq.${restaurant}`
    }, payload => events[index].push(payload.new.id)).subscribe((status, error) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(timer)
        resolve()
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        clearTimeout(timer)
        reject(new Error(`Realtime ${status}: ${error?.message ?? 'No details'}`))
      }
    })
    channels.push([client, channel])
  })))

  const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  const attempts = await Promise.all(customers.map(client => client.rpc('customer_portal_create_reservation', {
    p_request_id: randomUUID(), p_restaurant_id: restaurant, p_time: `${date}T13:30:00Z`, p_party_size: 2
  })))
  for (const attempt of attempts) {
    if (attempt.error?.code !== '23P01') unwrap(attempt, 'Book reservation')
  }
  assert.equal(attempts.filter(attempt => !attempt.error).length, 1)
  const winner = attempts.findIndex(attempt => !attempt.error)
  const id = attempts[winner].data.id
  assert.equal(unwrap(await managerA.from('reservations').select('id').eq('id', id), 'Same-venue manager read').length, 1)
  assert.equal(unwrap(await managerB.from('reservations').select('id').eq('id', id), 'Foreign manager read').length, 0)
  assert.equal(unwrap(await customers[1 - winner].from('reservations').select('id').eq('id', id), 'Foreign customer read').length, 0)
  for (let retry = 0; retry < 20 && !events[0].includes(id); retry++) await delay(400)
  await delay(500)
  console.log('Hosted concurrent booking and tenant RLS passed')

  for (const status of ['Seated', 'Completed']) {
    assert.equal(unwrap(await managerA.from('reservations').update({ status }).eq('id', id).select('id'), `Staff ${status}`).length, 1)
  }
  const owner = customers[winner]
  const bookings = unwrap(await owner.rpc('customer_portal_reservations'), 'Customer booking history')
  assert.ok(bookings.some(row => row.id === id && row.status === 'Completed'))
  const notifications = unwrap(await owner.rpc('customer_portal_notifications'), 'Booking notifications')
  assert.ok(notifications.some(row => row.reservation_id === id && row.kind === 'completed'))
  unwrap(await owner.rpc('customer_portal_review', {
    p_id: id, p_rating: 5, p_feedback: 'Synthetic hosted review'
  }), 'Customer review')
  console.log('Hosted staff completion, customer history, notifications, and review passed')
  assert.equal(events[1].length, 0, 'Foreign manager received a reservation change')
  assert.ok(events[0].includes(id), 'Same-venue manager did not receive the Realtime insert')
  console.log('Hosted Realtime isolation passed')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await Promise.allSettled(channels.map(([client, channel]) => client.removeChannel(channel)))
  await Promise.allSettled(clients.map(client => client.auth.signOut()))
}

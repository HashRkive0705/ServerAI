import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

const venue = '00000000-0000-0000-0000-000000000001'
const actor = { id: '00000000-0000-0000-0000-000000000021', email: 'staff@example.invalid', app_metadata: {}, user_metadata: {}, aud: 'authenticated' }
const api = 'http://127.0.0.1:44071'
const tempRoot = await realpath(tmpdir())
const outDir = await mkdtemp(join(tempRoot, 'haysa-order-browser-'))
let server
let browser
try {
  process.env.VITE_SUPABASE_URL = api
  process.env.VITE_SUPABASE_ANON_KEY = 'synthetic-public-key'
  await build({ build: { outDir, emptyOutDir: true } })
  server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0, proxy: {} } })
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined })
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.routeWebSocket(/.*/, socket => socket.close())
  const ticket = {
    id: 'synthetic-order', restaurant_id: venue, status: 'Preparing', customer_name: 'Synthetic diner',
    table_no: 'A1', time: '12:00', created_at: '2026-10-01T12:00:00Z', timeline: {},
    items: [{ name: 'Soup', quantity: 1, price: 10 }, { name: 'Salad', quantity: 1, price: 5 }]
  }
  const committedStamp = '2026-10-01T12:05:00Z'
  const writes = []
  const fixtureErrors = []
  let membershipActive = true
  const reservation = {
    id: 'synthetic-reservation', restaurant_id: venue, guest_name: 'Synthetic reservation guest',
    time: '17:00', table_no: 'A1', party_size: 2, status: 'Expected', version: 1
  }
  const reservationVersions = []
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin) return route.continue()
    if (url.origin !== api) return route.abort()
    const reply = (json, status = 200) => route.fulfill({
      status, json,
      headers: { 'access-control-allow-origin': origin, 'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' }
    })
    if (request.method() === 'OPTIONS') return reply({})
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      return reply({ access_token: 'local-fixture-token', refresh_token: 'local-fixture-refresh',
        expires_in: 3600, token_type: 'bearer', user: actor })
    }
    if (url.pathname === '/rest/v1/profiles') {
      return reply({ id: actor.id, restaurant_id: membershipActive ? venue : null,
        full_name: 'Synthetic manager', role: 'manager' })
    }
    if (['/rest/v1/rpc/serverai_pending_purchases', '/rest/v1/rpc/serverai_venue_staff'].includes(url.pathname)) {
      return reply([])
    }
    if (url.pathname === '/rest/v1/rpc/serverai_venue_invitation') return reply(null)
    if (url.pathname === '/rest/v1/reservations') {
      if (url.searchParams.get('restaurant_id') !== 'eq.' + venue) {
        fixtureErrors.push('Reservation request omitted the authorized venue filter')
        return reply([], 403)
      }
      if (request.method() === 'GET') return reply([reservation])
      if (!reservationVersions.length) Object.assign(reservation, { table_no: 'Garden 2', party_size: 4, version: 2 })
      const version = url.searchParams.get('version')
      reservationVersions.push(version)
      if (url.searchParams.get('status') !== 'eq.Expected' || version !== 'eq.' + reservation.version) return reply([])
      reservation.status = request.postDataJSON().status
      reservation.version++
      return reply([{ status: reservation.status, version: reservation.version }])
    }
    if (url.pathname !== '/rest/v1/orders') {
      if (request.method() === 'GET') return reply([])
      fixtureErrors.push(`Unexpected ${request.method()} ${url.pathname}`)
      return reply({ message: 'Unexpected request' }, 400)
    }
    if (url.searchParams.get('restaurant_id') !== 'eq.' + venue) {
      fixtureErrors.push('Order request omitted the authorized venue filter')
      return reply({ message: 'Venue scope required' }, 403)
    }
    if (request.method() === 'GET') return reply([ticket])
    const patch = request.postDataJSON()
    writes.push(patch)
    if (writes.length === 1) {
      // Another terminal completed Salad before this stale compare-and-set.
      ticket.items[1].completedAt = committedStamp
      return reply([])
    }
    if (patch.items) {
      if (url.searchParams.get('items') !== 'eq.' + JSON.stringify(ticket.items)) {
        fixtureErrors.push('Line retry did not compare against the refreshed order')
        return reply([])
      }
      ticket.items = patch.items
      return reply([{ items: ticket.items }])
    }
    if (url.searchParams.get('status') !== 'eq.' + ticket.status) {
      fixtureErrors.push('Status update omitted the expected saved state')
      return reply([])
    }
    Object.assign(ticket, patch)
    if (patch.status === 'Served') {
      // The database committed, but the response was lost.
      return route.abort('connectionreset')
    }
    return reply([{ status: ticket.status, timeline: ticket.timeline }])
  })

  const page = await context.newPage()
  await page.setViewportSize({ width: 1400, height: 900 })
  page.setDefaultTimeout(8_000)
  const dialogs = []
  page.on('dialog', async dialog => {
    dialogs.push(dialog.message())
    await dialog.accept()
  })
  await page.goto(origin)
  await page.getByRole('button', { name: 'Staff Portal' }).click()
  await page.getByLabel('Email', { exact: false }).fill(actor.email)
  await page.getByLabel('Password', { exact: true }).fill('synthetic-password')
  await page.locator('button[type="submit"]').click()
  await page.getByRole('button', { name: 'Kitchen Display' }).click()
  const done = page.getByRole('button', { name: 'DONE', exact: true })
  await done.nth(1).waitFor()
  await done.first().click()
  await done.nth(1).waitFor({ state: 'hidden' })
  await done.first().click()
  await done.first().waitFor({ state: 'hidden' })
  assert.equal(writes[1].items[1].completedAt, committedStamp)
  await page.getByRole('button', { name: /POS & Orders/ }).click()
  await page.getByRole('button', { name: 'BUMP TO READY' }).click()
  const serve = page.getByRole('button', { name: 'BUMP TO SERVED' })
  await serve.click()
  await serve.waitFor({ state: 'hidden' })
  await page.reload()
  await page.getByRole('button', { name: /POS & Orders/ }).click()
  await page.getByRole('button', { name: /synthetic-order/i }).waitFor()
  assert.equal(await serve.count(), 0)
  assert.deepEqual(writes.filter(write => write.status).map(write => write.status), ['Ready', 'Served'])
  assert.equal(dialogs.length, 2)
  await page.getByRole('button', { name: 'Reservations', exact: true }).click()
  const booking = page.getByRole('row').filter({ hasText: 'Synthetic reservation guest' })
  const seat = booking.getByRole('button', { name: 'SEAT', exact: true })
  await seat.click()
  await booking.getByText('Garden 2', { exact: true }).waitFor()
  assert.equal(reservation.status, 'Expected')
  assert.match(dialogs[2], /Check the latest details/)
  await seat.click()
  await booking.getByText('Seated', { exact: true }).waitFor()
  assert.deepEqual(reservationVersions, ['eq.1', 'eq.2'])
  membershipActive = false
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('heading', { name: 'Restaurant access unavailable' }).waitFor()
  assert.equal(await page.getByText('Synthetic diner', { exact: true }).count(), 0)
  assert.deepEqual(fixtureErrors, [])
  console.log('Headless ServerAI passed order recovery, reservation edit conflicts and membership removal.')
} finally {
  try {
    await browser?.close()
  } finally {
    await server?.close()
    const resolved = await realpath(outDir)
    assert.equal(dirname(resolved), tempRoot)
    await rm(resolved, { recursive: true, force: true })
  }
}

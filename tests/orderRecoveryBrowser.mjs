import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

const venue = '00000000-0000-0000-0000-000000000001'
const otherVenue = '00000000-0000-0000-0000-000000000002'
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
    table_no: 'A1', time: '12:00', created_at: '2026-10-01T12:00:00Z', timeline: {}, payment_status: 'Unpaid', total: 15,
    items: [{ name: 'Soup', quantity: 1, price: 10 }, { name: 'Salad', quantity: 1, price: 5 }]
  }
  const committedStamp = '2026-10-01T12:05:00Z'
  const writes = []
  let servingAttempts = 0
  const fixtureErrors = []
  let membershipActive = true
  let activeVenue = venue
  let walkInSeated = false
  let walkInTable = venue
  let currentRole = 'manager'
  const revision = serial => '00000000-0000-0000-0000-' + String(serial).padStart(12, '0')
  const projectedTicket = {
    id: 'kitchen-revision-ticket', revision: revision(1), status: 'Preparing',
    table_no: 'Terrace B', time: '12:00',
    items: [{ name: 'Soup revision', quantity: 1 }, { name: 'Salad revision', quantity: 1 }]
  }
  const kitchenAttempts = []
  let kitchenFeedMode = 'current'
  const posTables = { [venue]: 'Tandoor A', [otherVenue]: 'Terrace B' }
  const submittedTickets = []
  const anonymousRequests = []
  const anonymousTickets = []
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
      return reply({ id: actor.id, restaurant_id: membershipActive ? activeVenue : null,
        full_name: 'Synthetic manager', role: currentRole })
    }
    if (['/rest/v1/rpc/serverai_pending_purchases', '/rest/v1/rpc/serverai_venue_staff'].includes(url.pathname)) {
      return reply([])
    }
    if (url.pathname === '/rest/v1/rpc/serverai_venue_invitation') return reply(null)
    if (url.pathname === '/rest/v1/waitlist_entries') {
      return reply(url.searchParams.get('restaurant_id') === 'eq.' + venue
        ? [{ id: 'walk-in', name: 'Concurrent walk-in', size: 2, status: walkInSeated ? 'Seated' : 'Waiting' }] : [])
    }
    if (url.pathname === '/rest/v1/rpc/serverai_start_anonymous_visit') {
      const body=request.postDataJSON()
      assert.equal(body.p_venue,otherVenue)
      assert.equal(body.p_table,otherVenue)
      assert.equal(body.p_size,2)
      anonymousRequests.push(body)
      if(anonymousRequests.length===1) return route.abort('connectionreset')
      assert.deepEqual(body,anonymousRequests[0])
      return reply({id:revision(93),table_id:otherVenue,guest_name:'Walk-in party',
        revision:revision(94),status:'active',party_size:2})
    }
    if (url.pathname === '/rest/v1/rpc/serverai_seat_waitlist') {
      const body = request.postDataJSON()
      assert.equal(body.p_restaurant_id, venue)
      assert.equal(body.p_waitlist_id, 'walk-in')
      assert.equal(body.p_table_id, venue)
      walkInSeated = true
      return route.abort('connectionreset')
    }
    if (url.pathname === '/rest/v1/rpc/serverai_walkin_visit_for_table') {
      const body = request.postDataJSON()
      assert.equal(body.p_venue, venue)
      assert.equal(body.p_table, walkInTable)
      return reply({ id: revision(91), guest_name: 'Concurrent walk-in', table_id: walkInTable, revision: revision(92) })
    }
    if (url.pathname === '/rest/v1/rpc/serverai_change_walkin_visit') {
      const body = request.postDataJSON()
      assert.equal(body.p_venue, venue)
      assert.equal(body.p_visit, revision(91))
      assert.equal(body.p_revision, revision(92))
      assert.equal(body.p_action, 'move')
      assert.equal(body.p_table, 'walkin-secondary-table')
      walkInTable = body.p_table
      return reply(true)
    }
    if (url.pathname === '/rest/v1/rpc/serverai_kitchen_tickets') {
      const body = request.postDataJSON()
      assert.equal(body.p_restaurant_id, otherVenue)
      if (kitchenFeedMode === 'missing') return reply({ code: 'PGRST202', message: 'RPC unavailable' }, 404)
      if (kitchenFeedMode === 'legacy') return reply([{
        ...projectedTicket, revision: undefined, status: 'Preparing',
        items: [{ name: 'Legacy kitchen item', quantity: 1 }]
      }])
      return reply(projectedTicket.status === 'Ready' ? [] : [projectedTicket])
    }
    if (url.pathname === '/rest/v1/rpc/serverai_kitchen_advance') {
      const body = request.postDataJSON()
      assert.equal(body.p_restaurant_id, otherVenue)
      assert.equal(body.p_order_id, projectedTicket.id)
      kitchenAttempts.push(body)
      if (kitchenAttempts.length === 1) {
        projectedTicket.items = [{ ...projectedTicket.items[1], completedAt: committedStamp },
          { ...projectedTicket.items[0], quantity: 2 }]
        projectedTicket.revision = revision(2)
      }
      if (body.p_expected_revision !== projectedTicket.revision) return reply(false)
      if (body.p_line_index === null) projectedTicket.status = 'Ready'
      else projectedTicket.items[body.p_line_index].completedAt = committedStamp
      projectedTicket.revision = revision(3)
      return reply(true)
    }
    if (['/rest/v1/tables', '/rest/v1/menu_items'].includes(url.pathname)) {
      const requestedVenue = url.searchParams.get('restaurant_id')?.slice(3)
      if (!Object.hasOwn(posTables, requestedVenue)) {
        fixtureErrors.push('POS catalog request omitted a fixture venue')
        return reply([], 403)
      }
      return url.pathname.endsWith('/tables')
        ? reply([{ id: requestedVenue, table_number: posTables[requestedVenue], capacity: 4,
          status: walkInSeated && requestedVenue === walkInTable ? 'Occupied' : 'Vacant',
          current_guest: walkInSeated && requestedVenue === walkInTable ? 'Concurrent walk-in' : null },
          ...(requestedVenue === venue ? [{ id: 'walkin-secondary-table', table_number: 'Garden walk-in',
            capacity: 4, status: walkInTable === 'walkin-secondary-table' ? 'Occupied' : 'Vacant',
            current_guest: walkInTable === 'walkin-secondary-table' ? 'Concurrent walk-in' : null }] : [])])
        : reply([{ id: 'soup-' + requestedVenue, name: 'House soup', is_available: true, category: 'Mains', price: 12.34 }])
    }
    if (url.pathname === '/rest/v1/reservations') {
      if (request.method() === 'GET' && url.searchParams.get('restaurant_id') === 'eq.' + venue && activeVenue !== venue) {
        return reply([])
      }
      if (url.searchParams.get('restaurant_id') !== 'eq.' + activeVenue) {
        fixtureErrors.push('Reservation request omitted the authorized venue filter')
        return reply([], 403)
      }
      if (request.method()==='GET' && url.searchParams.get('id')) {
      return reply(submittedTickets.find(order=>order.id===url.searchParams.get('id').slice(3))??null)
    }
    if (request.method() === 'GET') return reply(activeVenue === venue ? [reservation] : [])
      if (!reservationVersions.length) Object.assign(reservation, { table_no: 'Garden 2', party_size: 4, version: 2 })
      const version = url.searchParams.get('version')
      reservationVersions.push(version)
      if (url.searchParams.get('status') !== 'eq.' + reservation.status || version !== 'eq.' + reservation.version) return reply([])
      reservation.status = request.postDataJSON().status
      reservation.version++
      return reply([{ status: reservation.status, version: reservation.version }])
    }
    if (url.pathname !== '/rest/v1/orders') {
      if (request.method() === 'GET') return reply([])
      fixtureErrors.push(`Unexpected ${request.method()} ${url.pathname}`)
      return reply({ message: 'Unexpected request' }, 400)
    }
    if (request.method() === 'POST') {
      const submitted = request.postDataJSON()
      assert.equal(submitted.restaurant_id, activeVenue)
      const saved = { ...submitted, created_at: ticket.created_at, payment_status: 'Unpaid' }
      if(submitted.walkin_visit_id===revision(93)) {
        anonymousTickets.push(submitted)
        if(anonymousTickets.length>1) {
          for (const field of ['id','restaurant_id','walkin_visit_id','visit_table_id','items','total','customer_name','table_no'])
            assert.deepEqual(submitted[field],anonymousTickets[0][field])
          return reply([])
        }
        submittedTickets.push(saved)
        return route.abort('connectionreset')
      }
      submittedTickets.push(saved)
      return reply([saved], 201)
    }
    if (request.method() === 'GET' && url.searchParams.get('restaurant_id') === 'eq.' + venue && activeVenue !== venue) {
      return reply([])
    }
    if (url.searchParams.get('restaurant_id') !== 'eq.' + activeVenue) {
      fixtureErrors.push('Order request omitted the authorized venue filter')
      return reply({ message: 'Venue scope required' }, 403)
    }
    if (request.method()==='GET' && url.searchParams.get('id')) {
      return reply(submittedTickets.find(order=>order.id===url.searchParams.get('id').slice(3))??null)
    }
    if (request.method() === 'GET') return reply(activeVenue === venue
      ? [ticket, ...submittedTickets.filter(order => order.restaurant_id === venue)]
      : submittedTickets.filter(order => order.restaurant_id === otherVenue))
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
      assert.equal(url.searchParams.get('total'), 'eq.' + ticket.total)
      ticket.items = patch.items
      return reply([{ items: ticket.items }])
    }
    if (url.searchParams.get('status') !== 'eq.' + ticket.status) {
      fixtureErrors.push('Status update omitted the expected saved state')
      return reply([])
    }
    if (patch.status === 'Cancelled') {
      ticket.payment_status = 'Pending'
      if (url.searchParams.get('payment_status') !== 'eq.' + ticket.payment_status) return reply([])
    }
    if (patch.status === 'Ready' || patch.status === 'Served') {
      if (patch.status === 'Served') {
        servingAttempts++
        if (servingAttempts === 1) ticket.items[0].quantity = 2
        if (servingAttempts === 2) ticket.total = 25
      }
      if (url.searchParams.get('items') !== 'eq.' + JSON.stringify(ticket.items)) return reply([])
      if (patch.status === 'Served' && url.searchParams.get('total') !== 'eq.' + ticket.total) return reply([])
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
  await page.getByRole('button', { name: /2x Soup/ }).waitFor()
  assert.equal(ticket.status, 'Ready')
  await serve.click()
  await page.getByText('Saved order total:', { exact: true }).locator('..').getByText('₹25.00', { exact: true }).waitFor()
  assert.equal(ticket.status, 'Ready')
  await serve.click()
  await serve.waitFor({ state: 'hidden' })
  await page.reload()
  await page.getByRole('button', { name: /POS & Orders/ }).click()
  await page.getByRole('button', { name: /synthetic-order/i }).waitFor()
  assert.equal(await serve.count(), 0)
  assert.deepEqual(writes.filter(write => write.status).map(write => write.status), ['Ready', 'Served', 'Served', 'Served'])
  assert.equal(dialogs.length, 4)
  await page.getByRole('button', { name: 'Cancel and reverse stock' }).click()
  await page.locator('#order_detail_panel').getByText('PENDING', { exact: true }).waitFor()
  assert.equal(ticket.status, 'Served')
  assert.match(dialogs.at(-2), /Recorded payment status: Unpaid.*Refunds are handled separately/)
  assert.match(dialogs.at(-1), /order changed or could not be saved/i)
  await page.getByRole('button', { name: 'Reservations', exact: true }).click()
  const booking = page.getByRole('row').filter({ hasText: 'Synthetic reservation guest' })
  const seat = booking.getByRole('button', { name: 'SEAT', exact: true })
  await seat.click()
  await booking.getByText('Garden 2', { exact: true }).waitFor()
  assert.equal(reservation.status, 'Expected')
  assert.match(dialogs.at(-1), /Check the latest details/)
  await seat.click()
  await booking.getByText('Seated', { exact: true }).waitFor()
  assert.deepEqual(reservationVersions, ['eq.1', 'eq.2'])
  await page.getByRole('button', { name: 'Waitlist & Tables' }).click()
  await page.getByRole('heading', { name: /Concurrent walk-in/ }).click()
  await page.getByRole('button', { name: /Tandoor A.*VACANT/ }).click()
  await page.getByRole('button', { name: /Concurrent walk-in.*Seated/i }).waitFor()
  assert.match(dialogs.at(-1), /Could not confirm seating/)
  await page.getByText(/Waitlist queue is empty/).waitFor()
  await page.getByRole('button', { name: /Concurrent walk-in.*Start order/i }).click()
  assert.equal(await page.getByLabel('Customer Name').inputValue(), 'Concurrent walk-in')
  assert.equal(await page.getByLabel('Assign Table').inputValue(), posTables[venue])
  await page.getByRole('button', { name: 'Add to Ticket' }).click()
  await page.getByRole('button', { name: 'SUBMIT TICKET TO KITCHEN' }).click()
  await page.getByText('Ticket submitted', { exact: true }).waitFor()
  assert.equal(submittedTickets[0].customer_name, 'Concurrent walk-in')
  assert.equal(submittedTickets[0].table_no, posTables[venue])
  assert.equal(submittedTickets[0].walkin_visit_id, revision(91))
  assert.equal(submittedTickets[0].visit_table_id, venue)
  await page.getByRole('button', { name: 'Waitlist & Tables' }).click()
  await page.getByLabel('Manage walk-in').selectOption(venue)
  await page.getByLabel('Move walk-in to').selectOption('walkin-secondary-table')
  await page.getByRole('button', { name: 'Move visit', exact: true }).click()
  await page.getByRole('button', { name: /Garden walk-in.*Concurrent walk-in/i }).waitFor()
  await page.getByRole('button', { name: /Garden walk-in.*Concurrent walk-in/i }).click()
  assert.equal(await page.getByLabel('Assign Table').inputValue(),'Garden walk-in')
  await page.getByRole('button', { name: 'Kitchen Display' }).click()
  await page.getByRole('heading', { name: /House soup/ }).waitFor()
  reservation.table_no = venue
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('button', { name: 'Reservations', exact: true }).click()
  await booking.getByText(venue, { exact: true }).waitFor()
  await booking.getByRole('button', { name: 'Start order' }).click()
  assert.equal(await page.getByLabel('Customer Name').inputValue(), reservation.guest_name)
  assert.equal(await page.getByLabel('Assign Table').inputValue(), posTables[venue])
  assert.equal(await page.getByLabel('Assign Table').isDisabled(), true)
  await page.getByRole('button', { name: 'Add to Ticket' }).click()
  await page.getByRole('button', { name: 'SUBMIT TICKET TO KITCHEN' }).click()
  await page.getByText('Ticket submitted', { exact: true }).waitFor()
  assert.equal(submittedTickets[1].reservation_id, reservation.id)
  assert.equal(submittedTickets[1].visit_table_id, venue)
  await page.getByRole('button', { name: 'Reservations', exact: true }).click()
  await booking.getByRole('button', { name: 'Complete visit' }).click()
  await booking.getByText('Completed', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Kitchen Display' }).click()
  await page.getByRole('button', { name: 'NEW ORDER (POS)' }).click()
  const tableSelect = page.getByLabel('Assign Table')
  await tableSelect.getByRole('option', { name: posTables[venue] }).waitFor({ state: 'attached' })
  await tableSelect.selectOption(posTables[venue])
  activeVenue = otherVenue
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await tableSelect.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'NEW ORDER (POS)' }).click()
  await tableSelect.getByRole('option', { name: posTables[otherVenue] }).waitFor({ state: 'attached' })
  assert.equal(await tableSelect.getByRole('option', { name: posTables[venue] }).count(), 0)
  await page.getByLabel('Customer Name').fill('Second venue diner')
  await page.getByRole('button', { name: 'Add to Ticket' }).click()
  const submitTicket = page.getByRole('button', { name: 'SUBMIT TICKET TO KITCHEN' })
  assert.equal(await submitTicket.isDisabled(), true)
  await tableSelect.selectOption(posTables[otherVenue])
  await page.getByText('Ticket total:', { exact: true }).locator('..').getByText('₹12.34', { exact: true }).waitFor()
  await submitTicket.click()
  await page.getByText('Ticket submitted', { exact: true }).waitFor()
  assert.equal(submittedTickets.length, 3)
  assert.equal(submittedTickets[2].table_no, posTables[otherVenue])
  assert.equal(submittedTickets[2].total, 12.34)
  assert.equal(submittedTickets[2].waiter_name, 'Synthetic manager')
  await page.getByRole('button', { name: 'Kitchen Display' }).click()
  await page.getByRole('heading', { name: /House soup/ }).waitFor()
  await page.getByText(posTables[otherVenue], { exact: true }).first().waitFor()
  await page.getByRole('button', { name: /POS & Orders/ }).click()
  await page.getByText('Saved order total:', { exact: true }).locator('..').getByText('₹12.34', { exact: true }).waitFor()
  const [summary] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'DOWNLOAD ORDER SUMMARY' }).click(),
  ])
  const contents = await readFile(await summary.path(), 'utf8')
  assert.match(contents, /Saved order total: INR 12\.34/)
  assert.match(contents, /Recorded payment status: Unpaid/)
  assert.match(contents, /Table: Terrace B/)
  await page.getByRole('button',{name:'Waitlist & Tables'}).click()
  await page.getByLabel('Arrival table').selectOption(otherVenue)
  await page.getByRole('button',{name:'Seat party and start order'}).click()
  await page.getByRole('status').getByText(/Arrival could not be confirmed/).waitFor()
  await page.getByRole('button',{name:'Retry anonymous arrival'}).click()
  assert.equal(await page.getByLabel('Customer Name').inputValue(),'Walk-in party')
  assert.equal(await page.getByLabel('Customer Name').getAttribute('readonly'),'')
  assert.equal(await page.getByLabel('Assign Table').isDisabled(),true)
  await page.getByRole('button',{name:'Add to Ticket'}).click()
  await page.getByRole('button',{name:'SUBMIT TICKET TO KITCHEN'}).click()
  await page.getByRole('alert').getByText(/ticket could not be confirmed/).waitFor()
  await page.getByRole('button',{name:'RETRY TICKET',exact:true}).click()
  await page.getByText('Ticket submitted',{exact:true}).waitFor()
  assert.equal(anonymousRequests.length,2)
  assert.equal(anonymousTickets.length,2)
  assert.equal(submittedTickets.length,4)
  assert.equal(submittedTickets[3].walkin_visit_id,revision(93))
  assert.equal(submittedTickets[3].visit_table_id,otherVenue)
  assert.equal(submittedTickets[3].customer_name,'Walk-in party')
  assert.equal(submittedTickets[3].reservation_id,undefined)
  assert.equal(submittedTickets[3].customer_id,undefined)
  await page.getByRole('button',{name:'Kitchen Display'}).click()
  await page.getByRole('heading',{name:/House soup/}).first().waitFor()
  console.log('Headless full workspace anonymous arrival and linked POS recover two committed/lost responses without duplicate tickets')
  currentRole = 'staff'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('button', { name: 'Kitchen Display' }).waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'NEW ORDER (POS)' }).click()
  await page.getByRole('button', { name: 'Add to Ticket' }).click()
  await page.getByText('₹12.34 each', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: '₹12.34 each', exact: true }).count(), 0)
  currentRole = 'kitchen'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await done.nth(1).waitFor()
  assert.equal(await page.getByRole('button', { name: /POS & Orders/ }).count(), 0)
  await done.first().click()
  await page.getByRole('heading', { name: '2x Soup revision' }).waitFor()
  assert.equal(projectedTicket.items[1].completedAt, undefined)
  assert.match(dialogs.at(-1), /Review the refreshed ticket/)
  await done.first().click()
  await done.first().waitFor({ state: 'hidden' })
  assert.equal(projectedTicket.items[0].completedAt, committedStamp)
  await page.getByRole('button', { name: 'DISPATCH kitchen-revision-ticket' }).click()
  await page.getByRole('button', { name: 'DISPATCH kitchen-revision-ticket' }).waitFor({ state: 'hidden' })
  assert.deepEqual(kitchenAttempts.map(body => [body.p_line_index,body.p_expected_revision]),
    [[0,revision(1)],[1,revision(2)],[null,revision(3)]])
  kitchenFeedMode = 'missing'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('alert').getByText(/database and app are updated together/).waitFor()
  const retryKitchenFeed = page.getByRole('button', { name: 'Retry kitchen feed' })
  kitchenFeedMode = 'legacy'
  await retryKitchenFeed.click()
  await page.getByRole('heading', { name: '1x Legacy kitchen item' }).waitFor()
  assert.equal(await done.first().isDisabled(), true)
  assert.equal(await page.getByRole('button', { name: 'DISPATCH kitchen-revision-ticket' }).isDisabled(), true)
  assert.equal(kitchenAttempts.length, 3)
  kitchenFeedMode = 'current'
  await retryKitchenFeed.click()
  await retryKitchenFeed.waitFor({ state: 'hidden' })
  membershipActive = false
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('heading', { name: 'Restaurant access unavailable' }).waitFor()
  assert.equal(await page.getByText('Synthetic diner', { exact: true }).count(), 0)
  assert.deepEqual(fixtureErrors, [])
  console.log('Headless ServerAI passed order recovery, reservation conflicts, venue-specific POS and membership removal.')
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

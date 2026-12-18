import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from 'pg'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { createMockPaymentAdapter } from '../server/mockPaymentWebhook.mjs'
import { createSandboxPaymentRouter } from '../server/sandboxPaymentRouter.mjs'
import { createSandboxPaymentRecovery } from '../server/sandboxPaymentRecovery.mjs'

const port = Number(process.env.HAYSA_NATIVE_PG_PORT ?? '55432')
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid local PostgreSQL port')
const connect = application_name => new Client({
  host: '127.0.0.1', port, user: 'postgres', database: 'haysa_native_test',
  application_name, connectionTimeoutMillis: 5000, statement_timeout: 10000,
})
const admin = connect('haysa-test-admin')
const holder = connect('haysa-booking-holder')
const competitor = connect('haysa-booking-competitor')
const scalar = async sql => Object.values((await admin.query(sql)).rows[0])[0]
const read = path => readFile(new URL(path, import.meta.url), 'utf8')
const id = number => '00000000-0000-0000-0000-' + String(number).padStart(12, '0')
const actor = number => `SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub = '${id(number)}';`
const booking = (request, venue, daysAhead = 1) => `SELECT public.customer_portal_create_reservation(
  '${id(request)}', '${id(venue)}',
  to_char((now() AT TIME ZONE 'UTC')::date + make_interval(days => ${daysAhead}, hours => 13, mins => 30), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 2);`

async function waitForCompetitor(waitEvent) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await scalar(`SELECT EXISTS (SELECT FROM pg_stat_activity
      WHERE application_name = 'haysa-booking-competitor'
        AND wait_event_type = 'Lock' AND wait_event = '${waitEvent}')`)) return
    await delay(100)
  }
  assert.fail(`Competing operation did not wait for the ${waitEvent} lock`)
}

try {
  await admin.connect()
  assert.equal(await scalar(`SELECT to_regclass('public.reservations') IS NULL
    AND to_regrole('authenticated') IS NULL AND to_regrole('anon') IS NULL`), true,
  'Use a fresh disposable PostgreSQL cluster and empty haysa_native_test database')
  assert.equal(await scalar(`SELECT current_setting('server_version_num')::int / 10000`), 17)

  await admin.query("SET haysa.environment = 'isolated-staging'")
  for (const file of [
    './fixtures/shared-schema.sql',
    './fixtures/serverai-schema.sql',
    './fixtures/202610240001_customer_portal.sql',
    './fixtures/202610250002_customer_auth_provisioning.sql',
    '../supabase/staging/serverai-integration.sql',
    '../supabase/staging/serverai-inventory-receipts.sql',
    '../supabase/staging/serverai-daily-covers.sql',
    '../supabase/staging/serverai-staff-enrollment.sql',
    '../supabase/staging/serverai-purchase-receiving.sql',
    '../supabase/staging/serverai-stock-reconciliation.sql',
    '../supabase/staging/serverai-portal-auth-bridge.sql',
    '../supabase/staging/serverai-partial-receiving.sql',
  ]) await admin.query(await read(file))
  await admin.query(`CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations(version text, name text);
    INSERT INTO supabase_migrations.schema_migrations VALUES ('1','haysa_partial_purchase_receiving');`)
  const bootstrap = await read('../supabase/staging/bootstrap-direct-access.sql')
  await admin.query(bootstrap.replace("current_database() <> 'postgres'", "current_database() <> 'haysa_native_test'"))
  const migrator = new Client({
    host: '127.0.0.1', port, user: 'haysa_staging_migrator', database: 'haysa_native_test',
    connectionTimeoutMillis: 5000, statement_timeout: 10000,
  })
  try {
    await migrator.connect()
    await migrator.query("SET haysa.environment = 'isolated-staging'")
    await migrator.query(await read('../supabase/staging/serverai-order-consumption.sql'))
    await migrator.query(await read('../supabase/staging/staging-direct-acceptance.sql'))
    await migrator.query(await read('../supabase/staging/serverai-kitchen-order-access.sql'))
    await migrator.query(await read('../supabase/staging/staging-kitchen-acceptance.sql'))
    await assert.rejects(migrator.query('SELECT id FROM auth.users'), { code: '42501' })
  } finally {
    await migrator.end()
  }
  await admin.query('REVOKE USAGE ON SCHEMA auth FROM haysa_customer_api')
  assert.equal(await scalar("SELECT has_schema_privilege('haysa_customer_api','auth','USAGE')"), false)
  assert.equal(await scalar("SELECT has_column_privilege('haysa_customer_api','auth.users','phone','SELECT')"), false)
  assert.equal(await scalar("SELECT has_function_privilege('authenticated','haysa_private.request_verified_phone()','EXECUTE')"), false)
  const report = await admin.query(await read('../supabase/staging/security-acceptance.readonly.sql'))
  assert.deepEqual(report.flatMap(result => result.rows), [])

  await admin.query(`INSERT INTO haysa_private.booking_policy(restaurant_id,enabled,opens_at,closes_at)
    SELECT id,true,'12:00','23:30' FROM public.restaurants;
    BEGIN; ${actor(11)} SELECT public.customer_portal_save_profile('Customer A','Chennai'); COMMIT;
    BEGIN; ${actor(12)} SELECT public.customer_portal_save_profile('Customer B','Delhi'); COMMIT;`)
  await holder.connect()
  await competitor.connect()
  await holder.query(`BEGIN; ${actor(11)} ${booking(71, 1)}`)
  // A separate venue remains available while venue A's booking is uncommitted.
  await admin.query(`BEGIN; ${actor(12)} ${booking(72, 2)} COMMIT;`)
  const outcome = competitor.query(`BEGIN; ${actor(12)} ${booking(73, 1)} COMMIT;`)
    .then(() => null, error => error)
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  const denied = await outcome
  assert.equal(denied?.code, '23P01', denied?.message)
  assert.match(denied.message, /This time is no longer available/)
  assert.equal(await scalar(`SELECT count(*) || ':' || count(DISTINCT restaurant_id) FROM public.reservations`), '2:2')
  assert.equal(await scalar(`SELECT count(*) FROM public.reservations WHERE request_id = '${id(73)}'`), '0')
  const interruptedBooking = booking(200, 1, 3)
  await holder.query(`BEGIN; ${actor(11)} ${interruptedBooking}`)
  await holder.query('ROLLBACK')
  assert.equal(await scalar(`SELECT count(*) FROM public.reservations WHERE request_id='${id(200)}'`),'0')
  await holder.query(`BEGIN; ${actor(11)} ${interruptedBooking} ${interruptedBooking}`)
  assert.equal((await holder.query(`SELECT count(*) FROM public.customer_notifications n
    JOIN public.reservations r ON r.id=n.reservation_id WHERE r.request_id='${id(200)}' AND n.kind='submitted'`)).rows[0].count,'1')
  await holder.query('ROLLBACK')
  await admin.query(`BEGIN; ${actor(22)}`)
  assert.equal(await scalar(`SELECT count(*) FROM public.reservations WHERE request_id = '${id(71)}'`), '0')
  await admin.query('ROLLBACK')

  const reservation = await scalar(`SELECT id FROM public.reservations WHERE request_id = '${id(71)}'`)
  await admin.query(`BEGIN; ${actor(21)}`)
  for (const status of ['Seated', 'Completed']) {
    const update = await admin.query('UPDATE public.reservations SET status = $1 WHERE id = $2',
      [status, reservation])
    assert.equal(update.rowCount, 1)
  }
  await admin.query('COMMIT')
  await admin.query(`BEGIN; ${actor(11)}`)
  const { rows: [{ value: notifications }] } = await admin.query(
    'SELECT public.customer_portal_notifications() AS value')
  assert.ok(notifications.some(row => row.reservation_id === reservation && row.kind === 'completed'))
  await admin.query('SELECT public.customer_portal_review($1, 5, $2)', [reservation, 'Synthetic review'])
  await admin.query('COMMIT')
  assert.equal(await scalar('SELECT count(*) FROM public.customer_reviews'), '1')

  // Run the Portal/ServerAI conflict in both lock orders on the same table.
  await competitor.query('ROLLBACK')
  await admin.query(`UPDATE haysa_private.booking_policy SET opens_at='00:00', closes_at='23:59',
    duration_minutes=30 WHERE restaurant_id='${id(1)}'`)
  const nearTime = await scalar(`WITH proposed AS (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata') + interval '20 minutes' AS local_time
  )
  SELECT to_char(CASE WHEN local_time::time > time '23:20'
    THEN date_trunc('day',local_time) + interval '1 day 10 minutes'
    ELSE local_time END, 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') FROM proposed`)
  const bookNear = request => `SELECT public.customer_portal_create_reservation(
    '${id(request)}', '${id(1)}', '${nearTime}', 2);`
  const seatNear = `SELECT public.serverai_seat_waitlist('${id(1)}','party-a','synthetic-table-a');`
  await holder.query(`BEGIN; ${actor(11)} ${bookNear(74)}`)
  const deniedSeating = competitor.query(`BEGIN; ${actor(21)} ${seatNear} COMMIT;`)
    .then(() => null, error => error)
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  assert.match((await deniedSeating)?.message, /conflicts with a reservation/i)
  assert.equal(await scalar("SELECT status FROM public.waitlist_entries WHERE id='party-a'"), 'Waiting')
  assert.equal(await scalar("SELECT status FROM public.tables WHERE id='synthetic-table-a'"), 'Vacant')
  const nearReservation = await scalar(`SELECT id FROM public.reservations WHERE request_id='${id(74)}'`)
  await holder.query(`BEGIN; ${actor(11)}`)
  await holder.query('SELECT public.customer_portal_cancel_reservation($1)', [nearReservation])
  await holder.query('COMMIT')

  await competitor.query('ROLLBACK')
  await holder.query(`BEGIN; ${actor(21)} ${seatNear}`)
  const deniedBooking = competitor.query(`BEGIN; ${actor(11)} ${bookNear(75)} COMMIT;`)
    .then(() => null, error => error)
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  assert.equal((await deniedBooking)?.code, '23P01')
  assert.equal(await scalar(`SELECT count(*) FROM public.reservations WHERE request_id='${id(75)}'`), '0')
  assert.equal(await scalar("SELECT status FROM public.waitlist_entries WHERE id='party-a'"), 'Seated')

  await competitor.query('ROLLBACK')
  await admin.query(`INSERT INTO public.waitlist_entries(id, restaurant_id, name, size, status)
    VALUES ('party-race', '${id(2)}', 'Competing party', 2, 'Waiting')`)
  await holder.query(`BEGIN; ${actor(22)}
    SELECT public.serverai_seat_waitlist('${id(2)}', 'party-b', 'synthetic-table-b');`)
  const seating = competitor.query(`BEGIN; ${actor(22)}
    SELECT public.serverai_seat_waitlist('${id(2)}', 'party-race', 'synthetic-table-b'); COMMIT;`)
    .then(() => null, error => error)
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  assert.equal((await seating)?.code, '23P01')
  assert.equal(await scalar(`SELECT status || ':' || current_guest FROM public.tables
    WHERE id = 'synthetic-table-b'`), 'Occupied:Party B')
  assert.equal(await scalar(`SELECT string_agg(status, ':' ORDER BY id)
    FROM public.waitlist_entries WHERE id IN ('party-b', 'party-race')`), 'Seated:Waiting')
  await competitor.query('ROLLBACK')
  await holder.query(`BEGIN; ${actor(21)}
    SELECT public.serverai_receive_inventory('${id(1)}', 'item-a', 4, '${id(86)}');`)
  const receipt = competitor.query(`BEGIN; ${actor(21)}
    SELECT public.serverai_receive_inventory('${id(1)}', 'item-a', 7, '${id(87)}'); COMMIT;`)
    .then(() => null, error => error)
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  assert.equal(await receipt, null)
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id = 'item-a'"), '12')
  assert.equal(await scalar(`SELECT sum(quantity_change) FROM public.inventory_movements
    WHERE id IN ('${id(86)}', '${id(87)}')`), '11')
  await admin.query(`INSERT INTO public.purchase_orders
    (id, restaurant_id, inventory_item_id, supplier, quantity, total_price, status)
    VALUES ('concurrent-purchase','${id(1)}','item-a','Fixture supplier',3,30,'Placed')`)
  const receivePurchase = `SELECT current_stock FROM public.serverai_receive_purchase('${id(1)}','concurrent-purchase');`
  await holder.query(`BEGIN; ${actor(21)} ${receivePurchase}`)
  const repeatedReceipt = competitor.query(`BEGIN; ${actor(21)} ${receivePurchase} COMMIT;`)
    .then(result => ({ result }), error => ({ error }))
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  const repeated = await repeatedReceipt
  assert.ifError(repeated.error)
  assert.equal(repeated.result.find(result => result.command === 'SELECT').rows[0].current_stock, '15')
  assert.equal(await scalar("SELECT count(*) FROM public.inventory_movements WHERE reason = 'Purchase order receipt'"), '1')
  await holder.query(`BEGIN; ${actor(21)}
    SELECT public.serverai_receive_inventory('${id(1)}', 'item-a', 2, '${id(88)}');`)
  const countStock = (expected, request) => `SELECT public.serverai_reconcile_stock(
    '${id(1)}', 'item-a', ${expected}, 9, 'Witnessed closing count', '${id(request)}');`
  const staleCount = competitor.query(`BEGIN; ${actor(21)} ${countStock(15, 89)} COMMIT;`)
    .then(() => null, error => error)
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  const stale = await staleCount
  assert.equal(stale?.code, '40001', stale?.message)
  await competitor.query('ROLLBACK')
  assert.equal(await scalar('SELECT count(*) FROM haysa_private.stock_counts'), '0')
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id = 'item-a'"), '17')

  await holder.query(`BEGIN; ${actor(21)} ${countStock(17, 90)}`)
  const repeatedCount = competitor.query(`BEGIN; ${actor(21)} ${countStock(17, 90)} COMMIT;`)
    .then(() => null, error => error)
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  assert.ifError(await repeatedCount)
  assert.equal(await scalar('SELECT count(*) FROM haysa_private.stock_counts'), '1')
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id = 'item-a'"), '9')
  assert.equal(await scalar(`SELECT quantity_change FROM public.inventory_movements
    WHERE reason = 'Physical stock count'`), '-8')
  await admin.query(`INSERT INTO public.purchase_orders (id,restaurant_id,inventory_item_id,supplier,quantity,total_price,status)
    VALUES ('partial-race','${id(1)}','item-a','Fixture supplier',2,20,'Placed')`)
  const deliver = (quantity, request) => `SELECT public.serverai_receive_purchase_delivery(
    '${id(1)}','partial-race',${quantity},'${id(request)}');`
  await holder.query(`BEGIN; ${actor(21)} ${deliver(1, 91)}`)
  const excess = competitor.query(`BEGIN; ${actor(21)} ${deliver(2, 92)} COMMIT;`)
    .then(() => null, error => error)
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  assert.match((await excess)?.message ?? '', /remaining quantity/)
  await competitor.query('ROLLBACK')
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.purchase_deliveries WHERE purchase_order_id='partial-race'"), '1')
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='item-a'"), '10')
  await admin.query(`UPDATE public.recipes SET menu_item_id='item-a' WHERE id='item-a';
    UPDATE public.recipe_ingredients SET recipe_id='item-a',inventory_item_id='item-a',quantity=1,unit='kg' WHERE id='item-a';
    INSERT INTO public.orders(id,restaurant_id,status,items) VALUES
    ('stock-race-a','${id(1)}','Ready','[{"menuItemId":"item-a","quantity":8}]'),
    ('stock-race-b','${id(1)}','Ready','[{"menuItemId":"item-a","quantity":8}]');`)
  await holder.query(`BEGIN; ${actor(21)} UPDATE public.orders SET status='Served' WHERE id='stock-race-a';`)
  const competingOrder = competitor.query(`BEGIN; ${actor(21)}
    UPDATE public.orders SET status='Served' WHERE id='stock-race-b'; COMMIT;`).then(() => null, error => error)
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  assert.equal((await competingOrder)?.code, '23514')
  await competitor.query('ROLLBACK')
  assert.equal(await scalar("SELECT status FROM public.orders WHERE id='stock-race-b'"), 'Ready')
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='item-a'"), '2')
  await admin.query(`BEGIN; ${actor(21)} UPDATE public.orders SET status='Cancelled' WHERE id='stock-race-a'; COMMIT;`)
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='item-a'"), '10')
  await admin.query(`
    INSERT INTO auth.users(id) VALUES ('${id(55)}');
    UPDATE public.profiles SET restaurant_id='${id(1)}',role='kitchen' WHERE id='${id(55)}';
    INSERT INTO public.orders(id,restaurant_id,status,items,timeline) VALUES
    ('kitchen-write-a','${id(1)}','Pending','[{"name":"Soup","quantity":1,"price":10}]','{"received":"12:00"}'),
    ('kitchen-write-b','${id(2)}','Pending','[{"name":"Soup","quantity":1,"price":10}]','{"received":"12:00"}');`)
  const kitchenWrite = async statement => {
    await admin.query(`BEGIN; ${actor(55)}`)
    try { return await admin.query(statement) }
    finally { await admin.query('ROLLBACK') }
  }
  await assert.rejects(kitchenWrite(`INSERT INTO public.orders(id,restaurant_id,status)
    VALUES ('kitchen-fake','${id(1)}','Pending')`), /cannot create tickets/)
  await assert.rejects(kitchenWrite("UPDATE public.orders SET status='Served' WHERE id='kitchen-write-a'"), /mark tickets ready/)
  await assert.rejects(kitchenWrite("UPDATE public.orders SET items='[{\"name\":\"Soup\",\"quantity\":9,\"price\":10}]' WHERE id='kitchen-write-a'"), /cannot change ticket items/)
  await assert.rejects(kitchenWrite("UPDATE public.orders SET timeline='{\"received\":\"12:30\"}' WHERE id='kitchen-write-a'"), /only record the ready time/)
  assert.equal((await kitchenWrite("UPDATE public.orders SET status='Cancelled' WHERE id='kitchen-write-b'")).rowCount, 0)
  assert.equal((await kitchenWrite(`UPDATE public.orders SET status='Ready', timeline='{"received":"12:00","ready":"12:05"}',
    items='[{"name":"Soup","quantity":1,"price":10,"completedAt":"12:04"}]' WHERE id='kitchen-write-a'`)).rowCount, 1)

  await admin.query(await read('../supabase/staging/serverai-venue-membership.sql'))
  await admin.query(`
    INSERT INTO public.restaurants(id,name) VALUES ('${id(3)}','Synthetic Venue C');
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
      ('${id(56)}','owner@example.invalid',now()),('${id(57)}','invitee@example.invalid',now());
    SELECT haysa_private.grant_venue_owner('${id(56)}','${id(1)}');
    SELECT haysa_private.grant_venue_owner('${id(56)}','${id(2)}');`)
  async function withActor(who, sql) {
    await admin.query(`BEGIN; ${actor(who)}`)
    try {
      const result = await admin.query(sql)
      await admin.query('COMMIT')
      return result
    } catch (error) {
      await admin.query('ROLLBACK')
      throw error
    }
  }
  const visibleOrders = "SELECT id FROM public.orders WHERE id LIKE 'kitchen-write-%' ORDER BY id"
  assert.deepEqual((await withActor(56, 'SELECT id FROM public.serverai_owner_venues()')).rows.map(row => row.id), [id(1), id(2)])
  assert.deepEqual((await withActor(56, visibleOrders)).rows, [{ id: 'kitchen-write-a' }])
  await assert.rejects(withActor(56, `SELECT public.serverai_switch_owner_venue('${id(3)}')`), /Venue ownership/)
  await assert.rejects(withActor(21, `SELECT public.serverai_switch_owner_venue('${id(2)}')`), /Venue ownership/)
  await assert.rejects(withActor(11, `SELECT public.serverai_invite_venue_staff('${id(1)}','${id(57)}','staff')`), /management denied/)
  await assert.rejects(withActor(55, `SELECT public.serverai_invite_venue_staff('${id(1)}','${id(57)}','staff')`), /management denied/)
  await assert.rejects(withActor(21, `SELECT public.serverai_invite_venue_staff('${id(1)}','${id(57)}','manager')`), /management denied/)
  await withActor(56, `SELECT public.serverai_switch_owner_venue('${id(2)}')`)
  assert.deepEqual((await withActor(56, visibleOrders)).rows, [{ id: 'kitchen-write-b' }])
  await assert.rejects(withActor(56, `SELECT public.serverai_invite_venue_staff('${id(1)}','${id(57)}','staff')`), /management denied/)
  await withActor(56, `SELECT public.serverai_invite_venue_staff('${id(2)}','${id(57)}','staff')`)
  assert.deepEqual((await withActor(57, visibleOrders)).rows, [])
  assert.deepEqual((await withActor(57, 'SELECT restaurant_id FROM public.serverai_venue_invitation()')).rows,
    [{ restaurant_id: id(2) }])
  await withActor(57, 'SELECT public.serverai_accept_venue_invitation()')
  assert.deepEqual((await withActor(57, visibleOrders)).rows, [{ id: 'kitchen-write-b' }])
  await withActor(22, `SELECT public.serverai_set_venue_staff_state('${id(2)}','${id(57)}','suspended')`)
  assert.deepEqual((await withActor(57, visibleOrders)).rows, [])
  await assert.rejects(withActor(57, 'SELECT public.serverai_accept_venue_invitation()'), /No eligible/)
  await withActor(56, `SELECT public.serverai_set_venue_staff_state('${id(2)}','${id(57)}','invited')`)
  await withActor(57, 'SELECT public.serverai_accept_venue_invitation()')
  await withActor(56, `SELECT public.serverai_set_venue_staff_state('${id(2)}','${id(57)}','revoked')`)
  assert.deepEqual((await withActor(57, visibleOrders)).rows, [])
  assert.equal(await scalar(`SELECT count(*) FROM haysa_private.venue_access_audit WHERE subject_id='${id(57)}'`), '6')
  await admin.query(await read('../supabase/staging/serverai-operational-authorization.sql'))
  assert.equal((await withActor(55, "UPDATE public.menu_items SET price=1 WHERE id='item-a'")).rowCount, 0)
  await assert.rejects(withActor(55, "UPDATE public.orders SET payment_status='Paid' WHERE id='kitchen-write-a'"), /mark tickets ready/)
  await admin.query(`SELECT haysa_private.revoke_venue_owner('${id(56)}','${id(2)}')`)
  assert.deepEqual((await withActor(56, visibleOrders)).rows, [{ id: 'kitchen-write-a' }])
  await assert.rejects(withActor(56, `SELECT public.serverai_switch_owner_venue('${id(2)}')`), /Venue ownership/)
  await admin.query(await read('../supabase/staging/serverai-kitchen-workspace.sql'))
  assert.deepEqual((await withActor(55, visibleOrders)).rows, [])
  assert.deepEqual((await withActor(55, 'SELECT id FROM public.guests')).rows, [])
  assert.deepEqual((await withActor(55, 'SELECT id FROM public.menu_items')).rows, [])
  await assert.rejects(withActor(55, `SELECT public.serverai_kitchen_tickets('${id(2)}')`), /kitchen membership/)
  await assert.rejects(withActor(21, `SELECT public.serverai_kitchen_tickets('${id(1)}')`), /kitchen membership/)
  await assert.rejects(withActor(55, `SELECT public.serverai_receive_inventory('${id(1)}','item-a',1,'${id(91)}')`), /Manager membership/)
  const kitchenRows = await withActor(55, `SELECT public.serverai_kitchen_tickets('${id(1)}') AS ticket`)
  const kitchenTicket = kitchenRows.rows.find(row => row.ticket.id === 'kitchen-write-a').ticket
  assert.deepEqual(kitchenTicket.items, [{ name: 'Soup', quantity: 1, completedAt: null }])
  const completeLine = `SELECT public.serverai_kitchen_advance('${id(1)}','kitchen-write-a',0) AS updated`
  assert.deepEqual((await withActor(55, completeLine)).rows, [{ updated: true }])
  const completedAt = await scalar("SELECT items->0->>'completedAt' FROM public.orders WHERE id='kitchen-write-a'")
  assert.ok(completedAt)
  await withActor(55, completeLine)
  assert.equal(await scalar("SELECT items->0->>'completedAt' FROM public.orders WHERE id='kitchen-write-a'"), completedAt)
  await withActor(55, `SELECT public.serverai_kitchen_advance('${id(1)}','kitchen-write-a',NULL)`)
  assert.equal(await scalar("SELECT status FROM public.orders WHERE id='kitchen-write-a'"), 'Ready')
  await admin.query(`INSERT INTO public.orders(id,restaurant_id,status,items) VALUES
    ('two-terminal-a','${id(1)}','Pending','[{"name":"Soup","quantity":1},{"name":"Salad","quantity":1}]'),
    ('two-terminal-b','${id(2)}','Pending','[{"name":"Bread","quantity":1}]')`)
  const advanceLine = index => `SELECT public.serverai_kitchen_advance('${id(1)}','two-terminal-a',${index}) AS updated`
  await holder.query(`BEGIN; ${actor(55)}`)
  assert.equal((await holder.query(advanceLine(0))).rows[0].updated,true)
  await competitor.query(`BEGIN; ${actor(55)}`)
  const secondTerminal = competitor.query(advanceLine(1)).then(result => ({result}), error => ({error}))
  await waitForCompetitor('transactionid')
  assert.equal((await withActor(22,"UPDATE public.orders SET status='Preparing' WHERE id='two-terminal-b'")).rowCount,1)
  await holder.query('ROLLBACK')
  const secondLine = await secondTerminal
  if (secondLine.error) throw secondLine.error
  assert.equal(secondLine.result.rows[0].updated,true)
  await competitor.query('COMMIT')
  const readTerminal = async () => (await withActor(55,`SELECT public.serverai_kitchen_tickets('${id(1)}') AS ticket`))
    .rows.find(row => row.ticket.id === 'two-terminal-a').ticket.items
  const afterRollback = await readTerminal()
  assert.equal(afterRollback[0].completedAt,null)
  assert.ok(afterRollback[1].completedAt)
  assert.equal((await withActor(55,advanceLine(0))).rows[0].updated,true)
  const afterRetry = await readTerminal()
  assert.ok(afterRetry[0].completedAt)
  assert.equal(afterRetry[1].completedAt,afterRollback[1].completedAt)
  assert.equal(await scalar("SELECT status FROM public.orders WHERE id='two-terminal-b'"),'Preparing')
  await admin.query(await read('../supabase/staging/serverai-attendance-timezone.sql'))
  // Model the hosted legacy tenant settings policy. The operational overlay
  // still supplies the restrictive manager check.
  await admin.query(`GRANT UPDATE,SELECT ON public.restaurants TO authenticated;
    CREATE POLICY fixture_venue_settings ON public.restaurants FOR UPDATE TO authenticated
    USING (id=(SELECT restaurant_id FROM public.profiles WHERE id=auth.uid()));
  `)
  assert.equal(await scalar(`SELECT attendance_timezone FROM public.restaurants WHERE id='${id(1)}'`), 'Asia/Kolkata')
  assert.equal((await withActor(21, `UPDATE public.restaurants SET attendance_timezone='America/New_York' WHERE id='${id(1)}'`)).rowCount, 1)
  assert.equal((await withActor(21, `UPDATE public.restaurants SET attendance_timezone='UTC' WHERE id='${id(2)}'`)).rowCount, 0)
  assert.equal((await withActor(55, `UPDATE public.restaurants SET attendance_timezone='UTC' WHERE id='${id(1)}'`)).rowCount, 0)
  await assert.rejects(withActor(21, `UPDATE public.restaurants SET attendance_timezone='Invalid/Zone' WHERE id='${id(1)}'`), /valid venue time zone/)
  await admin.query(await read('../supabase/staging/serverai-ingredient-demand.sql'))
  await admin.query(`
    INSERT INTO public.orders(id,restaurant_id,status) VALUES ('demand-kept','${id(1)}','Pending'),('demand-reversed','${id(1)}','Pending');
    WITH movements AS (
      INSERT INTO public.inventory_movements(restaurant_id,inventory_item_id,order_id,quantity_change,reason,created_at)
      SELECT '${id(1)}','item-a',o,-q,'Order recipe consumption',
        ((((now() AT TIME ZONE 'America/New_York')::date-6)::timestamp)+interval '12 hours') AT TIME ZONE 'America/New_York'
      FROM (VALUES ('demand-kept',1.25),('demand-reversed',9.50)) AS fixtures(o,q)
      RETURNING id,order_id,restaurant_id,inventory_item_id
    ) INSERT INTO haysa_private.order_consumption(order_id,restaurant_id,inventory_item_id,consumed_movement_id)
      SELECT order_id,restaurant_id,inventory_item_id,id FROM movements;
    WITH reversal AS (
      INSERT INTO public.inventory_movements(restaurant_id,inventory_item_id,order_id,quantity_change,reason)
      VALUES ('${id(1)}','item-a','demand-reversed',9.50,'Order recipe reversal') RETURNING id
    ) UPDATE haysa_private.order_consumption SET reversal_movement_id=(SELECT id FROM reversal) WHERE order_id='demand-reversed';
  `)
  const ingredientHistory = `SELECT quantity FROM public.serverai_ingredient_demand_history('${id(1)}','item-a')`
  const observed = await withActor(21, ingredientHistory)
  assert.equal(observed.rows.length, 8)
  assert.deepEqual(observed.rows.map(row => row.quantity === null ? null : Number(row.quantity)),
    [null, null, null, null, null, null, null, 1.25])
  assert.equal((await withActor(56, ingredientHistory)).rowCount, 8)
  await assert.rejects(withActor(22, ingredientHistory), /manager membership/)
  await assert.rejects(withActor(55, ingredientHistory), /manager membership/)
  await assert.rejects(withActor(11, ingredientHistory), /manager membership/)
  await assert.rejects(withActor(21, `SELECT * FROM public.serverai_ingredient_demand_history('${id(1)}','item-b')`), /Ingredient unavailable/)
  await admin.query(await read('../supabase/staging/serverai-purchase-planning.sql'))
  await admin.query(`
    UPDATE public.restaurants SET attendance_timezone='UTC' WHERE id='${id(1)}';
    INSERT INTO public.inventory_items(id,restaurant_id,name,current_stock,min_stock,status)
      VALUES ('planning-item','${id(1)}','Synthetic ingredient',2,4,'Low Stock');
    INSERT INTO public.orders(id,restaurant_id,status)
      SELECT 'planning-history-'||week,'${id(1)}','Pending' FROM generate_series(1,8) week;
    WITH linked AS (
      INSERT INTO public.inventory_movements(restaurant_id,inventory_item_id,order_id,quantity_change,reason,created_at)
      SELECT '${id(1)}','planning-item','planning-history-'||week,-10,'Order recipe consumption',
        (((now() AT TIME ZONE 'UTC')::date+1-7*week)::timestamp+interval '12h') AT TIME ZONE 'UTC'
      FROM generate_series(1,8) week
      RETURNING id,order_id
    ) INSERT INTO haysa_private.order_consumption(order_id,restaurant_id,inventory_item_id,consumed_movement_id)
      SELECT order_id,'${id(1)}','planning-item',id FROM linked;
  `)
  const plan = async who => (await withActor(who, `SELECT public.serverai_purchase_recommendation('${id(1)}','planning-item') AS quote`)).rows[0].quote
  const terms = (max = 'NULL') => `SELECT public.serverai_save_supplier_terms('${id(1)}','planning-item','Synthetic supplier',1,5,9,25,NULL,${max})`
  assert.equal((await plan(21)).status, 'missing_supplier')
  await assert.rejects(plan(22), /manager membership/)
  await assert.rejects(withActor(55, terms()), /manager membership/)
  assert.deepEqual((await withActor(11, 'SELECT id FROM public.purchase_orders')).rows, [])
  await withActor(21, terms(3))
  assert.equal((await plan(21)).status, 'spoilage_risk')
  await withActor(21, terms())
  const firstPlan = await plan(21)
  assert.equal(firstPlan.quantity, 15)
  const inbound = (await withActor(21, `INSERT INTO public.purchase_orders(restaurant_id,inventory_item_id,supplier,quantity,total_price,status)
    VALUES('${id(1)}','planning-item','Synthetic inbound',4,16,'Placed') RETURNING id`)).rows[0].id
  assert.equal((await plan(21)).status, 'check_deliveries')
  await assert.rejects(withActor(22, `SELECT public.serverai_confirm_purchase_delivery_date('${id(1)}','${inbound}',current_date)`), /manager membership/)
  await withActor(21, `SELECT public.serverai_confirm_purchase_delivery_date('${id(1)}','${inbound}',(now() AT TIME ZONE 'UTC')::date+1)`)
  const current = await plan(21)
  assert.deepEqual([current.status,current.projected_usage,current.expected_receipts,current.gap,current.quantity,current.total_price],
    ['ready',10,4,8,10,50])
  const confirm = token => `SELECT public.serverai_confirm_planned_purchase('${id(1)}','planning-item','${id(92)}','${token}') AS id`
  await assert.rejects(withActor(21, confirm(firstPlan.quote_token)), /changed or cannot/)
  await assert.rejects(withActor(55, confirm(current.quote_token)), /manager membership/)
  const placed = (await withActor(21, confirm(current.quote_token))).rows[0].id
  assert.equal((await withActor(21, confirm(current.quote_token))).rows[0].id, placed)
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='planning-item'"), '2')
  assert.equal((await plan(21)).status, 'covered')
  assert.equal(await scalar(`SELECT count(*) FROM public.purchase_orders WHERE planning_request_id='${id(92)}'`),'1')
  await withActor(21, `SELECT public.serverai_receive_purchase_delivery('${id(1)}','${placed}',4,'${id(93)}')`)
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='planning-item'"), '6')
  await admin.query(await read('../supabase/staging/serverai-stock-lots.sql'))
  const takeLot = (request, code, days) => `SELECT public.serverai_receive_delivery_lot(
    '${id(1)}','${placed}',3,'${id(request)}','${code}',(now() AT TIME ZONE 'UTC')::date+${days})`
  await assert.rejects(withActor(22, takeLot(94,'short',2)), /Manager required/)
  await withActor(21, takeLot(94,'short',2))
  await withActor(21, takeLot(94,'short',2))
  await assert.rejects(withActor(21, takeLot(94,'changed',2)), /already used/)
  await withActor(21, takeLot(95,'long',5))
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='planning-item'"), '12')
  const lots = `SELECT * FROM public.serverai_inventory_lots('${id(1)}','planning-item')`
  await assert.rejects(withActor(55, lots), /manager membership/)
  const initial = (await withActor(21, lots)).rows
  assert.deepEqual(initial.map(row => [row.lot_code, Number(row.quantity)]), [['short',3],['long',3]])
  const spoil = `SELECT public.serverai_record_lot_spoilage('${id(1)}','planning-item',
    '${initial[0].id}',1,'Damaged package','${id(96)}')`
  await withActor(21, spoil)
  await withActor(21, spoil)
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='planning-item'"), '11')
  await admin.query(await read('../supabase/staging/serverai-supplier-dispatch.sql'))
  assert.equal((await plan(21)).unknown_expiry_stock, 6)
  const outbound = (await withActor(21, `INSERT INTO public.purchase_orders(restaurant_id,inventory_item_id,supplier,quantity,total_price,status,expected_delivery_on)
    VALUES('${id(1)}','planning-item','Mock supplier',1.005,20,'Placed',(now() AT TIME ZONE 'UTC')::date+1) RETURNING id`)).rows[0].id
  const queue = `SELECT public.serverai_queue_supplier_dispatch('${id(1)}','${outbound}') AS id`
  await assert.rejects(withActor(22, queue), /manager membership/)
  const dispatchId = (await withActor(21,queue)).rows[0].id
  assert.equal((await withActor(21, queue)).rows[0].id, dispatchId)
  assert.equal(await scalar("SELECT has_function_privilege('authenticated','haysa_private.claim_supplier_dispatch(uuid,text)','EXECUTE')"),false)
  await admin.query(`INSERT INTO haysa_private.supplier_worker_routes VALUES ('postgres','${id(1)}','Mock supplier')`)
  const claim = `SELECT haysa_private.claim_supplier_dispatch('${id(1)}','Mock supplier') AS job`
  const worker = async sql => {
    await admin.query('BEGIN; SET LOCAL ROLE haysa_supplier_worker')
    try { const result = await admin.query(sql); await admin.query('COMMIT'); return result }
    catch (error) { await admin.query('ROLLBACK'); throw error }
  }
  await assert.rejects(worker(`SELECT haysa_private.claim_supplier_dispatch('${id(2)}','Mock supplier')`), /route unavailable/)
  const firstJob = (await worker(claim)).rows[0].job
  assert.equal(firstJob.reconcile,false)
  assert.equal(firstJob.canSend,true)
  assert.equal(firstJob.purchase.quantity,'1.005')
  assert.equal((await worker(claim)).rows[0].job,null)
  await worker(`SELECT haysa_private.finish_supplier_dispatch('${dispatchId}','${firstJob.lease}','uncertain',NULL)`)
  await admin.query(`UPDATE haysa_private.supplier_dispatch SET next_attempt_at=clock_timestamp() WHERE id='${dispatchId}'`)
  const retry = (await worker(claim)).rows[0].job
  assert.equal(retry.reconcile,true)
  assert.notEqual(retry.lease,firstJob.lease)
  assert.equal((await worker(`SELECT haysa_private.finish_supplier_dispatch('${dispatchId}','${firstJob.lease}','acknowledged','stale') AS saved`)).rows[0].saved,false)
  await worker(`SELECT haysa_private.finish_supplier_dispatch('${dispatchId}','${retry.lease}','acknowledged','mock-reference')`)
  const dispatchStatus = (await withActor(21,`SELECT public.serverai_supplier_dispatch_status('${id(1)}','${outbound}') AS job`)).rows[0].job
  assert.equal(dispatchStatus.state,'acknowledged')
  assert.equal(dispatchStatus.reference,'mock-reference')
  await admin.query(`
    UPDATE public.inventory_items SET current_stock=8 WHERE id='planning-item';
    INSERT INTO public.inventory_movements(id,restaurant_id,inventory_item_id,order_id,quantity_change,reason)
      VALUES('${id(97)}','${id(1)}','planning-item','planning-history-1',-3,'Order recipe consumption');
  `)
  assert.deepEqual((await withActor(21, lots)).rows.map(row => [row.lot_code, Number(row.quantity)]), [['long',2]])
  await admin.query(`UPDATE haysa_private.order_consumption SET consumed_movement_id='${id(97)}' WHERE order_id='planning-history-1';
    UPDATE public.inventory_items SET current_stock=11 WHERE id='planning-item';
    INSERT INTO public.inventory_movements(id,restaurant_id,inventory_item_id,order_id,quantity_change,reason)
      VALUES('${id(98)}','${id(1)}','planning-item','planning-history-1',3,'Order recipe reversal');
    UPDATE haysa_private.inventory_lots SET expires_on=(now() AT TIME ZONE 'UTC')::date-1 WHERE id='${initial[0].id}';
  `)
  assert.deepEqual((await withActor(21, lots)).rows.map(row => [row.lot_code, Number(row.quantity), row.expired]),
    [['short',2,true],['long',3,false]])
  assert.equal((await plan(21)).expired_stock, 2)
  const history = `SELECT * FROM public.serverai_inventory_lot_history('${id(1)}','planning-item')`
  assert.ok((await withActor(21, history)).rows.some(row => row.reason === 'Lot spoilage' && row.note === 'Damaged package'))
  await assert.rejects(withActor(22, history), /manager membership/)
  await assert.rejects(admin.query(`BEGIN; UPDATE public.inventory_items SET current_stock=1 WHERE id='planning-item';
    INSERT INTO public.inventory_movements(restaurant_id,inventory_item_id,quantity_change,reason)
    VALUES('${id(1)}','planning-item',-10,'Order recipe consumption'); COMMIT;`), /Unexpired stock/)
  await admin.query('ROLLBACK')
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='planning-item'"), '11')
  await admin.query(await read('../supabase/staging/serverai-venue-insights.sql'))
  await admin.query(`
    INSERT INTO auth.users(id,email) SELECT ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,
      'cohort-'||n||'@example.invalid' FROM generate_series(160,165) n;
    INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,party_size,status,starts_at)
      SELECT 'cohort-'||n,'${id(1)}',('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,
        'Synthetic',2,'Completed',now()-interval '3 days' FROM generate_series(160,165) n;
    INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,party_size,status,starts_at)
      VALUES('cohort-repeat','${id(1)}','${id(165)}','Synthetic',2,'Completed',now()-interval '5 days');
  `)
  await withActor(21,`SELECT public.serverai_reconcile_stock('${id(1)}','planning-item',11,10,'Synthetic count','${id(168)}')`)
  const insight = `SELECT public.serverai_venue_insights('${id(1)}') AS result`
  const venueReport = (await withActor(21,insight)).rows[0].result
  assert.deepEqual(venueReport.segments,{recent_single:5,recent_repeat:null,inactive_30_days:null})
  assert.ok(venueReport.discrepancies.some(row => row.id===id(168) && row.difference===-1))
  assert.equal(JSON.stringify(venueReport).includes(id(165)),false)
  await assert.rejects(withActor(22,insight),/manager membership/)
  await assert.rejects(withActor(55,insight),/manager membership/)
  await assert.rejects(withActor(11,insight),/manager membership/)
  await admin.query(await read('../supabase/staging/serverai-guest-identity.sql'))
  await admin.query(await read('../supabase/staging/serverai-guest-sharing-status.sql'))
  const guestLink = (venue, guest, reservation) =>
    `SELECT public.serverai_propose_guest_identity('${id(venue)}','${guest}','${reservation}') AS link`
  const visits = `SELECT public.serverai_guest_verified_visits('${id(1)}','guest-a') AS days`
  assert.equal(await scalar("SELECT has_function_privilege('anon','public.customer_portal_approve_guest_identity(uuid)','EXECUTE')"), false)
  assert.equal(await scalar("SELECT has_table_privilege('authenticated','haysa_private.guest_identity_links','SELECT')"), false)
  await assert.rejects(withActor(22,guestLink(1,'guest-a','cohort-repeat')), /Venue manager required/)
  await assert.rejects(withActor(21,guestLink(1,'guest-b','cohort-repeat')), /Guest link unavailable/)
  const link = (await withActor(21,guestLink(1,'guest-a','cohort-repeat'))).rows[0].link
  const sharingStatus = `SELECT public.serverai_guest_sharing_status('${id(1)}','guest-a') AS sharing`
  const pendingSharing = (await withActor(21,sharingStatus)).rows[0].sharing
  assert.deepEqual(Object.keys(pendingSharing).sort(),['expires_at','request_id','status'])
  assert.equal(pendingSharing.request_id,link)
  assert.equal(pendingSharing.status,'pending')
  await assert.rejects(withActor(22,sharingStatus), /Venue manager required/)
  await assert.rejects(withActor(165,sharingStatus), /Venue manager required/)
  assert.equal((await withActor(21,guestLink(1,'guest-a','cohort-repeat'))).rows[0].link, link)
  assert.equal((await withActor(21,visits)).rows[0].days, null)
  const approveGuest = `SELECT public.customer_portal_approve_guest_identity('${link}')`
  const previewGuest = `SELECT public.customer_portal_guest_identity_preview('${link}') AS preview`
  const discover = 'SELECT public.customer_portal_guest_identity_requests() AS requests'
  assert.deepEqual((await withActor(164,discover)).rows[0].requests,[])
  assert.deepEqual((await withActor(21,discover)).rows[0].requests,[])
  assert.equal((await withActor(165,discover)).rows[0].requests[0].id,link)
  assert.equal((await withActor(164,previewGuest)).rows[0].preview, null)
  assert.equal((await withActor(21,previewGuest)).rows[0].preview, null)
  const preview = (await withActor(165,previewGuest)).rows[0].preview
  assert.deepEqual(Object.keys(preview).sort(), ['approved','expires_at','venue','visit_date'])
  assert.equal(preview.approved,false)
  await assert.rejects(withActor(21,approveGuest), /Guest link unavailable/)
  await assert.rejects(withActor(164,approveGuest), /Guest link unavailable/)
  await withActor(165,approveGuest)
  assert.equal((await withActor(21,sharingStatus)).rows[0].sharing.status,'approved')
  assert.equal((await withActor(165,previewGuest)).rows[0].preview.approved,true)
  assert.equal((await withActor(165,discover)).rows[0].requests[0].expires_at,null)
  assert.equal((await withActor(21,visits)).rows[0].days.length, 2)
  await assert.rejects(withActor(22,visits), /Venue manager required/)
  await assert.rejects(withActor(55,visits), /Venue manager required/)
  await withActor(165,`SELECT public.serverai_end_guest_identity('${link}')`)
  assert.equal((await withActor(21,sharingStatus)).rows[0].sharing,null)
  assert.equal((await withActor(165,previewGuest)).rows[0].preview, null)
  assert.deepEqual((await withActor(165,discover)).rows[0].requests,[])
  assert.equal((await withActor(21,visits)).rows[0].days, null)
  assert.equal(await scalar(`SELECT ended_by::text FROM haysa_private.guest_identity_links WHERE id='${link}'`), id(165))
  await assert.rejects(withActor(165,approveGuest), /Guest link unavailable/)
  const expiredLink = (await withActor(21,guestLink(1,'guest-a','cohort-repeat'))).rows[0].link
  await admin.query("UPDATE haysa_private.guest_identity_links SET proposed_at=now()-interval '25 hours' WHERE id=$1",[expiredLink])
  const expiredPreview = `SELECT public.customer_portal_guest_identity_preview('${expiredLink}') AS preview`
  assert.equal((await withActor(21,sharingStatus)).rows[0].sharing.status,'expired')
  assert.equal((await withActor(165,expiredPreview)).rows[0].preview, null)
  assert.deepEqual((await withActor(165,discover)).rows[0].requests,[])
  const replacement = (await withActor(21,guestLink(1,'guest-a','cohort-repeat'))).rows[0].link
  assert.notEqual(replacement, expiredLink)
  assert.equal(await scalar(`SELECT ended_by::text FROM haysa_private.guest_identity_links WHERE id='${expiredLink}'`),id(21))
  const endRequest = candidate => `SELECT public.serverai_end_guest_identity('${candidate}')`
  await assert.rejects(withActor(22,endRequest(replacement)), /Guest link unavailable/)
  await withActor(21,endRequest(replacement))
  assert.equal(await scalar(`SELECT ended_by::text FROM haysa_private.guest_identity_links WHERE id='${replacement}'`),id(21))
  const declined = (await withActor(21,guestLink(1,'guest-a','cohort-repeat'))).rows[0].link
  await withActor(165,endRequest(declined))
  assert.equal(await scalar(`SELECT ended_by::text FROM haysa_private.guest_identity_links WHERE id='${declined}'`),id(165))
  assert.equal(await scalar(`SELECT approved_at IS NULL FROM haysa_private.guest_identity_links WHERE id='${declined}'`),true)
  await admin.query(await read('../supabase/staging/serverai-sandbox-payment-ledger.sql'))
  const paymentRole = 'haysa_payment_worker'
  assert.equal(await scalar("SELECT has_table_privilege('authenticated','haysa_private.sandbox_payment_events','SELECT')"),false)
  assert.equal(await scalar("SELECT has_table_privilege('haysa_payment_worker','haysa_private.sandbox_payments','UPDATE')"),false)
  const registerSignature = 'haysa_private.register_sandbox_order_payment(text,uuid,text,text,text,text,text,bigint)'
  assert.equal(await scalar(`SELECT has_function_privilege('authenticated','${registerSignature}','EXECUTE')`),false)
  assert.equal(await scalar(`SELECT has_function_privilege('haysa_payment_worker','${registerSignature}','EXECUTE')`),false)
  assert.equal(await scalar("SELECT has_table_privilege('haysa_payment_registrar','haysa_private.sandbox_payments','INSERT')"),false)
  await admin.query(`INSERT INTO public.orders(id,restaurant_id,status,total,payment_status)
    VALUES ('payment-order','${id(1)}','Pending',95,'Unpaid'),
      ('foreign-payment-order','${id(2)}','Pending',95,'Unpaid'),
      ('cancelled-payment-order','${id(1)}','Cancelled',95,'Unpaid')`)
  const registerSql = "SELECT haysa_private.register_sandbox_order_payment($1,$2,$3,'mock','merchant-a',$4,$5,$6) AS id"
  const register = async (mode, venue, amount, order = 'payment-order', providerId = 'payment-one', currency = 'INR') => {
    await admin.query('BEGIN; SET LOCAL ROLE haysa_payment_registrar')
    try {
      const result = await admin.query(
        registerSql, [mode,id(venue),order,providerId,currency,amount]
      )
      await admin.query('COMMIT')
      return result.rows[0].id
    } catch (error) {
      await admin.query('ROLLBACK')
      throw error
    }
  }
  await admin.query('BEGIN; SET LOCAL ROLE haysa_payment_registrar')
  await admin.query(registerSql,['sandbox',id(1),'payment-order','payment-one','INR',9500])
  await admin.query('ROLLBACK')
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.sandbox_payments WHERE order_id='payment-order'"),'0')
  const paymentId = await register('sandbox',1,9500)
  assert.equal(await register('sandbox',1,9500),paymentId)
  await assert.rejects(register('sandbox',2,9500),{code:'22023'})
  await assert.rejects(register('sandbox',2,9500,'foreign-payment-order'),{code:'23505'})
  await assert.rejects(register('sandbox',1,9501),{code:'22023'})
  await assert.rejects(register('sandbox',1,9500,'payment-order','different-payment'),{code:'23505'})
  await assert.rejects(register('sandbox',1,9500,'payment-order','payment-one','USD'),{code:'22023'})
  await assert.rejects(register('sandbox',1,9500,'cancelled-payment-order'),{code:'22023'})
  await assert.rejects(register('live',1,9500),{code:'22023'})
  const recordPayment = async (event, hash, state, refund, mode = 'sandbox', merchant = 'merchant-a') => {
    await admin.query('BEGIN')
    try {
      await admin.query('SET LOCAL ROLE ' + paymentRole)
      const result = (await admin.query(
        "SELECT haysa_private.record_sandbox_payment_event($1,'mock',$2,'payment-one',$3,$4,'INR',9500,$5,$6) AS state",
        [mode,merchant,event,hash.repeat(64),state,refund]
      )).rows[0].state
      await admin.query('COMMIT')
      return result
    } catch (error) {
      await admin.query('ROLLBACK')
      throw error
    }
  }
  assert.equal(await recordPayment('pay','a','paid',0),'paid')
  assert.equal(await recordPayment('refund','b','paid',3000),'partially_refunded')
  assert.equal(await recordPayment('refund','b','paid',3000),'duplicate')
  await assert.rejects(recordPayment('refund','c','paid',3000),{code:'23505'})
  assert.equal(await recordPayment('late','d','pending',0),'stale_evidence')
  await assert.rejects(recordPayment('wrong','e','paid',0,'live'),{code:'22023'})
  await assert.rejects(recordPayment('wrong','e','paid',0,'sandbox','merchant-b'),{code:'22023'})
  assert.equal(await recordPayment('remaining','f','paid',9500),'refunded')
  assert.equal(await register('sandbox',1,9500),paymentId)
  assert.equal(await scalar("SELECT state FROM haysa_private.sandbox_payments WHERE provider_payment_id='payment-one'"),'refunded')
  assert.equal(await scalar('SELECT count(*) FROM haysa_private.sandbox_payment_events'),'4')
  const concurrentEvent = "SELECT haysa_private.record_sandbox_payment_event('sandbox','mock','merchant-a','payment-one','concurrent',repeat('1',64),'INR',9500,'paid',9500) AS state"
  await holder.query('BEGIN; SET LOCAL ROLE haysa_payment_worker')
  await competitor.query('BEGIN; SET LOCAL ROLE haysa_payment_worker')
  assert.equal((await holder.query(concurrentEvent)).rows[0].state,'refunded')
  const delivery = competitor.query(concurrentEvent)
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  assert.equal((await delivery).rows[0].state,'duplicate')
  await competitor.query('COMMIT')
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.sandbox_payment_events WHERE event_id='concurrent'"),'1')
  await admin.query(`INSERT INTO haysa_private.sandbox_payments(restaurant_id,business_reference,provider,merchant_id,provider_payment_id,currency,amount)
    VALUES ('${id(1)}','booking-ingest-fixture','mock','merchant-a','payment-signed','INR',9500)`)
  const secret = randomBytes(32)
  const timestamp = '1780000000'
  const adapter = createMockPaymentAdapter({ merchantId: 'merchant-a', secret, clock: () => Number(timestamp) * 1000 })
  let loseAcknowledgment = true
  let blockQueuedDelivery = true
  const routePayment = createSandboxPaymentRouter({
    routes: [{ route:'merchant-a', adapter }],
    query: async (sql, params) => {
      if (blockQueuedDelivery && params[4] === 'recovery-fixture' && sql.includes('record_sandbox_payment_event')) {
        throw Object.assign(new Error('Synthetic retry exhaustion'), { code:'40001' })
      }
      const result = await holder.query(sql, params)
      if (loseAcknowledgment) {
        loseAcknowledgment = false
        throw Object.assign(new Error('Synthetic lost response after commit'), { code:'08006' })
      }
      return result
    }
  })
  const body = Buffer.from(JSON.stringify({
    mode:'sandbox', provider:'mock', merchantId:'merchant-a', providerPaymentId:'payment-signed',
    eventId:'signed', currency:'INR', amount:9500, status:'paid', refundedAmount:0
  }))
  const signature = createHmac('sha256',secret).update(timestamp+'.').update(body).digest('hex')
  const deliveryRequest = (proof, route = 'merchant-a', payload = body) => new Request(
    'http://localhost/sandbox/payments/webhooks/' + route,
    { method:'POST', body:payload, headers:{ 'content-type':'application/json',
      'x-mock-payment-timestamp':timestamp, 'x-mock-payment-signature':proof } }
  )
  await holder.query('SET ROLE haysa_payment_worker')
  try {
    assert.equal((await routePayment(deliveryRequest(signature, 'foreign'))).status,404)
    assert.equal((await routePayment(deliveryRequest(signature, 'merchant-a', Buffer.alloc(16_385)))).status,413)
    assert.equal((await routePayment(deliveryRequest('0'.repeat(64)))).status,401)
    const reconciled = await routePayment(deliveryRequest(signature))
    assert.equal(reconciled.status,200)
    assert.deepEqual(await reconciled.json(),{code:'duplicate'})
    const receipt = async (merchant, payment, digest) => (await holder.query(
      "SELECT haysa_private.sandbox_payment_event_receipt('mock',$1,$2,'signed',$3) AS outcome",
      [merchant,payment,digest]
    )).rows[0].outcome
    const digest = createHash('sha256').update(body).digest('hex')
    assert.equal(await receipt('merchant-a','payment-signed',digest),'paid')
    assert.equal(await receipt('merchant-b','payment-signed',digest),null)
    assert.equal(await receipt('merchant-a','payment-one',digest),null)
    assert.equal(await receipt('merchant-a','payment-signed','0'.repeat(64)),null)
    assert.equal(await scalar("SELECT has_function_privilege('authenticated','haysa_private.sandbox_payment_event_receipt(text,text,text,text,text)','EXECUTE')"),false)
    const recovered = await routePayment(deliveryRequest(signature))
    assert.equal(recovered.status,200)
    assert.deepEqual(await recovered.json(),{ code:'duplicate' })
    const queuedBody = Buffer.from(JSON.stringify({ ...JSON.parse(body), eventId:'recovery-fixture', status:'pending' }))
    const sign = bytes => createHmac('sha256',secret).update(timestamp+'.').update(bytes).digest('hex')
    for (let attempt=0; attempt<2; attempt++) {
      const accepted = await routePayment(deliveryRequest(sign(queuedBody),'merchant-a',queuedBody))
      assert.equal(accepted.status,202)
      assert.deepEqual(await accepted.json(),{code:'queued'})
    }
    assert.equal(await scalar("SELECT count(*) FROM haysa_private.sandbox_payment_recovery WHERE event_id='recovery-fixture'"),'1')
    const differentBody = Buffer.concat([queuedBody,Buffer.from(' ')])
    blockQueuedDelivery = false
    assert.equal((await routePayment(deliveryRequest(sign(differentBody),'merchant-a',differentBody))).status,422)
    const recovery = merchant => `SELECT haysa_private.recover_sandbox_payment_events('mock','${merchant}',10) AS count`
    assert.equal((await holder.query(recovery('merchant-b'))).rows[0].count,0)
    await holder.query('BEGIN')
    assert.equal((await holder.query(recovery('merchant-a'))).rows[0].count,1)
    await holder.query('ROLLBACK')
    assert.equal(await scalar("SELECT count(*) FROM haysa_private.sandbox_payment_events WHERE event_id='recovery-fixture'"),'0')
    assert.equal((await holder.query(recovery('merchant-a'))).rows[0].count,1)
    assert.equal((await holder.query(recovery('merchant-a'))).rows[0].count,0)
    assert.equal(await scalar("SELECT result FROM haysa_private.sandbox_payment_events WHERE event_id='recovery-fixture'"),'stale_evidence')
    assert.equal(await scalar("SELECT state FROM haysa_private.sandbox_payment_recovery WHERE event_id='recovery-fixture'"),'recorded')
    assert.equal(await scalar("SELECT has_function_privilege('authenticated','haysa_private.recover_sandbox_payment_events(text,text,int)','EXECUTE')"),false)
    const lockQueue = "SELECT haysa_private.enqueue_sandbox_payment_event('sandbox','mock','merchant-a','payment-signed','recovery-lock',repeat('a',64),'INR',9500,'pending',0)"
    await holder.query(lockQueue)
    await admin.query("BEGIN; SELECT id FROM haysa_private.sandbox_payments WHERE provider_payment_id='payment-signed' FOR UPDATE")
    try {
      await holder.query("BEGIN; SET LOCAL lock_timeout='100ms'")
      assert.equal((await holder.query(recovery('merchant-a'))).rows[0].count,1)
      await holder.query('COMMIT')
    } finally {
      await admin.query('ROLLBACK')
    }
    assert.equal(await scalar("SELECT state='queued' AND attempts=1 AND next_attempt_at>now() FROM haysa_private.sandbox_payment_recovery WHERE event_id='recovery-lock'"),true)
    assert.equal((await holder.query(recovery('merchant-a'))).rows[0].count,0)
    await admin.query("UPDATE haysa_private.sandbox_payment_recovery SET next_attempt_at=now() WHERE event_id='recovery-lock'")
    const runRecovery = createSandboxPaymentRecovery({ adapter, query:holder.query.bind(holder) })
    assert.deepEqual(await runRecovery(),{ state:'completed', processed:1 })
    assert.equal(await scalar("SELECT state='recorded' AND attempts=2 FROM haysa_private.sandbox_payment_recovery WHERE event_id='recovery-lock'"),true)
    assert.deepEqual((await admin.query(`SELECT attempt,state,failure FROM haysa_private.sandbox_payment_recovery_attempts
      WHERE event_id='recovery-lock' ORDER BY attempt`)).rows,[
      {attempt:1,state:'queued',failure:'lock_contention'},
      {attempt:2,state:'recorded',failure:null}
    ])
    assert.equal(await scalar("SELECT has_table_privilege('haysa_payment_worker','haysa_private.sandbox_payment_recovery_attempts','UPDATE')"),false)
  } finally {
    await holder.query('RESET ROLE')
  }
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.sandbox_payment_events WHERE event_id='signed'"),'1')
  await admin.query(`INSERT INTO haysa_private.sandbox_payments(restaurant_id,business_reference,provider,merchant_id,provider_payment_id,currency,amount,state)
    VALUES ('${id(2)}','foreign-fixture','mock','merchant-a','payment-foreign','INR',17500,'paid'),
      ('${id(1)}','usd-fixture','mock','merchant-a','payment-usd','USD',2000,'paid'),
      ('${id(1)}','pending-fixture','mock','merchant-a','payment-pending','INR',3000,'pending')`)
  const sandboxTotals = `SELECT public.serverai_sandbox_payment_totals('${id(1)}','INR') AS totals`
  assert.deepEqual((await withActor(21,sandboxTotals)).rows[0].totals,{
    currency:'INR',linked_order_count:1,captured_count:2,pending_count:1,failed_count:0,
    captured_minor:'19000',refunded_minor:'9500',net_captured_minor:'9500'
  })
  await assert.rejects(admin.query("UPDATE haysa_private.sandbox_payments SET refunded_amount=1 WHERE provider_payment_id='payment-pending'"),
    { code:'23514' })
  await assert.rejects(withActor(22,sandboxTotals), /Venue manager required/)
  await assert.rejects(withActor(55,sandboxTotals), /Venue manager required/)
  await admin.query(`INSERT INTO haysa_private.sandbox_payment_recovery
    (provider,merchant_id,event_id,payment_id,body_sha256,reported_state,reported_refund,next_attempt_at,state)
    SELECT p.provider,p.merchant_id,x.event,p.id,repeat('a',64),'pending',0,now()+x.delay,x.state
    FROM (VALUES
      ('payment-pending','report-due',interval '-1 minute','queued'),
      ('payment-pending','report-waiting',interval '1 hour','queued'),
      ('payment-signed','report-rejected',interval '-1 minute','rejected'),
      ('payment-signed','report-exhausted',interval '-1 minute','exhausted'),
      ('payment-usd','ignore-currency',interval '-1 minute','exhausted'),
      ('payment-foreign','ignore-venue',interval '-1 minute','exhausted')) x(payment,event,delay,state)
    JOIN haysa_private.sandbox_payments p ON p.provider_payment_id=x.payment`)
  await admin.query(`UPDATE haysa_private.sandbox_payment_recovery
    SET last_failure=CASE WHEN state='rejected' THEN 'event_conflict' ELSE 'lock_contention' END
    WHERE event_id IN ('report-rejected','report-exhausted','ignore-venue','ignore-currency')`)
  const reconcileMerchant = `SELECT public.serverai_sandbox_merchant_reconciliation('${id(1)}','mock','merchant-a','INR') AS report`
  const reconciliation = (await withActor(21,reconcileMerchant)).rows[0].report
  assert.ok(reconciliation.oldest_queued_at)
  assert.ok(Number.isFinite(Date.parse(reconciliation.evaluated_at)))
  delete reconciliation.oldest_queued_at
  delete reconciliation.evaluated_at
  assert.deepEqual(reconciliation,{
    currency:'INR',pending_payments:1,captured_minor:'19000',refunded_minor:'9500',net_captured_minor:'9500',
    due_deliveries:1,waiting_deliveries:1,rejected_deliveries:1,exhausted_deliveries:1,attention_required:true,
    terminal_failures:{invalid_evidence:0,event_conflict:1,lock_contention:1,transaction_retry:0}
  })
  await assert.rejects(withActor(22,reconcileMerchant), /Venue manager required/)
  await assert.rejects(withActor(11,reconcileMerchant), /Venue manager required/)
  const reviewRecovery = `SELECT public.serverai_sandbox_recovery_review('${id(1)}','mock','merchant-a','INR') AS report`
  const terminalDeliveries = (await withActor(21,reviewRecovery)).rows[0].report
  assert.deepEqual(terminalDeliveries.map(row => [row.delivery_ref,row.next_action]),[
    ['report-exhausted','review_database_contention'],['report-rejected','review_event_identity']
  ])
  assert.deepEqual(Object.keys(terminalDeliveries[0]).sort(),
    ['attempts','delivery_ref','failure','next_action','processed_at','state'])
  await assert.rejects(withActor(22,reviewRecovery), /Venue manager required/)
  await assert.rejects(withActor(55,reviewRecovery), /Venue manager required/)
  await admin.query(`INSERT INTO supabase_migrations.schema_migrations(version,name)
    VALUES ('guest-sharing-fixture','haysa_guest_sharing_status'),('sandbox-ledger-fixture','haysa_sandbox_payment_ledger')`)
  const catalogSql = (await read('./hostedCandidateCatalog.sql'))
    .replace("current_database()<>'postgres'", "current_database()<>'haysa_native_test'")
  await admin.query(await read('../supabase/staging/serverai-loyalty-vouchers.sql'))
  await admin.query(`
    UPDATE haysa_private.loyalty_policy SET enabled=true WHERE singleton;
    INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,status)
      VALUES ('voucher-award','${id(1)}','${id(11)}','Synthetic','Completed');
    INSERT INTO public.customer_loyalty_ledger(customer_id,reservation_id,points)
      VALUES ('${id(11)}','voucher-award',75) ON CONFLICT(reservation_id) DO UPDATE SET points=75;
    INSERT INTO haysa_private.loyalty_reward_offers(id,restaurant_id,title,points,enabled,expires_at)
      VALUES ('${id(170)}','${id(1)}','Synthetic offer',50,true,now()+interval '1 day'),
             ('${id(171)}','${id(1)}','Expired offer',1,true,now()-interval '1 day');
  `)
  const issue = (offer, request) => `SELECT public.customer_portal_issue_voucher('${id(offer)}','${id(request)}') AS code`
  const code = (await withActor(11,issue(170,172))).rows[0].code
  assert.equal((await withActor(11,issue(170,172))).rows[0].code,code)
  assert.equal((await withActor(11,issue(170,173))).rows[0].code,code)
  await assert.rejects(withActor(11,issue(171,174)),/Offer unavailable/)
  await assert.rejects(withActor(12,issue(170,174)),/Insufficient points/)
  assert.deepEqual((await withActor(12,'SELECT public.customer_portal_vouchers() AS report')).rows[0].report.vouchers,[])
  const honor = venue => `SELECT public.serverai_honor_voucher('${id(venue)}','${code}') AS state`
  await assert.rejects(withActor(22,honor(2)),/Voucher unavailable/)
  await assert.rejects(withActor(55,honor(1)),/manager membership/)
  assert.equal((await withActor(21,honor(1))).rows[0].state,'used')
  assert.equal((await withActor(21,honor(1))).rows[0].state,'already_used')
  await admin.query(await read('../supabase/staging/serverai-loyalty-controls.sql'))
  const draftOffer = (await withActor(21,`SELECT public.serverai_draft_loyalty_offer(
    '${id(1)}','Refundable synthetic offer',20,now()+interval '1 day',true) AS id`)).rows[0].id
  const decide = state => `SELECT public.serverai_decide_loyalty_offer('${id(1)}','${draftOffer}','${state}')`
  const issueDraft = `SELECT public.customer_portal_issue_voucher('${draftOffer}','${id(175)}') AS code`
  await assert.rejects(withActor(11,issueDraft),/Offer unavailable/)
  await assert.rejects(withActor(21,decide('approved')),/Venue owner required/)
  await withActor(56,decide('approved'))
  const voucher = (await withActor(11,issueDraft)).rows[0].code
  const refund = `SELECT public.customer_portal_refund_voucher('${voucher}') AS status`
  await withActor(56,decide('paused'))
  await assert.rejects(withActor(12,refund),/Voucher unavailable/)
  await assert.rejects(withActor(11,`SELECT public.customer_portal_refund_voucher('${code}')`),/not eligible/)
  assert.equal((await withActor(11,refund)).rows[0].status,'refunded')
  assert.equal((await withActor(11,refund)).rows[0].status,'already_refunded')
  assert.equal((await withActor(21,`SELECT public.serverai_honor_voucher('${id(1)}','${voucher}') AS status`)).rows[0].status,'refunded')
  const totals = `SELECT public.serverai_loyalty_reconciliation('${id(1)}')->'summary' AS totals`
  assert.deepEqual((await withActor(21,totals)).rows[0].totals,
    {issued:2,used:1,refunded:1,expiredUnused:0,outstanding:0,grossPoints:70,refundedPoints:20,netPoints:50})
  await assert.rejects(withActor(22,totals),/manager membership/)
  await admin.query(await read('../supabase/staging/serverai-menu-performance.sql'))
  await admin.query(`
    INSERT INTO public.menu_items(id,restaurant_id,name) VALUES ('observed-menu','${id(1)}','Synthetic dish');
    INSERT INTO public.orders(id,restaurant_id,status,created_at,items) VALUES
    ('menu-new','${id(1)}','Served',now()-interval '3 days','[{"menuItemId":"observed-menu","quantity":5},{"name":"Legacy item","quantity":1}]'),
    ('menu-old','${id(1)}','Completed',now()-interval '10 days','[{"menuItemId":"observed-menu","quantity":2}]'),
    ('menu-cancelled','${id(1)}','Cancelled',now()-interval '3 days','[{"menuItemId":"observed-menu","quantity":100}]');
  `)
  const menuSql = `SELECT public.serverai_menu_performance('${id(1)}') AS result`
  const menuReport = (await withActor(21,menuSql)).rows[0].result
  assert.deepEqual(menuReport.items,[{menu_id:'observed-menu',name:'Synthetic dish',latest:5,previous:2}])
  assert.equal(menuReport.excludedLines,1)
  await assert.rejects(withActor(22,menuSql),/manager membership/)
  await assert.rejects(withActor(55,menuSql),/manager membership/)
  await assert.rejects(withActor(11,menuSql),/manager membership/)
  await admin.query(await read('../supabase/staging/serverai-covers-anomaly.sql'))
  const anomalySql = `SELECT public.serverai_reservation_cover_anomaly('${id(1)}') AS result`
  assert.equal((await withActor(21,anomalySql)).rows[0].result.status,'insufficient_history')
  await admin.query(`
    INSERT INTO public.reservations(id,restaurant_id,guest_name,party_size,status,starts_at)
    SELECT 'cover-anomaly-'||week,'${id(1)}'::uuid,'Synthetic',10,'Completed',
      (((now() AT TIME ZONE 'Asia/Kolkata')::date-1-7*week)::timestamp+interval '12h') AT TIME ZONE 'Asia/Kolkata'
    FROM generate_series(1,8) week
    UNION ALL
    SELECT 'cover-anomaly-target-'||ticket,'${id(1)}'::uuid,'Synthetic',10,'Completed',
      (((now() AT TIME ZONE 'Asia/Kolkata')::date-1)::timestamp+interval '12h') AT TIME ZONE 'Asia/Kolkata'
    FROM generate_series(1,3) ticket;
  `)
  const coverCheck = (await withActor(21,anomalySql)).rows[0].result
  assert.deepEqual([coverCheck.status,coverCheck.observed,coverCheck.baseline,coverCheck.threshold,coverCheck.sampleCount],
    ['above',30,10,5,8])
  await assert.rejects(withActor(11,anomalySql),/manager membership/)
  await assert.rejects(withActor(22,anomalySql),/manager membership/)
  await admin.query(await read('../supabase/staging/serverai-anomaly-investigations.sql'))
  await admin.query(`INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,party_size,status,starts_at)
    SELECT 'same-day-cohort',restaurant_id,customer_id,guest_name,party_size,status,starts_at
    FROM public.reservations WHERE id='cohort-160'`)
  assert.equal((await withActor(21,insight)).rows[0].result.segments.recent_single,5)
  const openReview = `SELECT public.serverai_open_cover_investigation('${id(1)}','${coverCheck.date}') AS id`
  await assert.rejects(withActor(22,openReview),/manager membership/)
  await assert.rejects(withActor(21,`SELECT public.serverai_open_cover_investigation('${id(1)}','2000-01-01')`),/Current anomaly evidence/)
  const reviewId = (await withActor(21,openReview)).rows[0].id
  assert.equal((await withActor(21,openReview)).rows[0].id,reviewId)
  const resolveReview = note => `SELECT public.serverai_resolve_cover_investigation('${id(1)}','${reviewId}','${note}') AS result`
  await assert.rejects(withActor(55,resolveReview('Synthetic note')),/manager membership/)
  await assert.rejects(withActor(21,resolveReview('   ')),/resolution note/)
  assert.equal((await withActor(21,resolveReview('Synthetic note'))).rows[0].result,'resolved')
  assert.equal((await withActor(21,resolveReview('Synthetic note'))).rows[0].result,'resolved')
  await assert.rejects(withActor(21,resolveReview('Overwrite')),/already resolved/)
  const reviews = (await withActor(21,`SELECT public.serverai_cover_investigations('${id(1)}') AS result`)).rows[0].result
  assert.equal(reviews.length,1)
  assert.deepEqual(reviews[0].evidence,coverCheck)
  assert.equal(reviews[0].resolution,'Synthetic note')
  await admin.query(await read('../supabase/staging/serverai-anomaly-monitoring.sql'))
  await admin.query(`INSERT INTO haysa_private.anomaly_monitor_routes VALUES ('postgres','${id(1)}');
    ALTER TABLE haysa_private.manager_anomaly_notifications ADD CONSTRAINT synthetic_failure CHECK (published_at<'2000-01-01');`)
  const runTick = async () => {
    await admin.query('BEGIN; SET LOCAL ROLE haysa_anomaly_worker')
    try {
      const result = await admin.query('SELECT haysa_private.run_anomaly_monitor_tick(20) AS states')
      await admin.query('COMMIT')
      return result.rows[0].states
    } catch (error) {
      await admin.query('ROLLBACK')
      throw error
    }
  }
  assert.equal(await scalar("SELECT has_function_privilege('authenticated','haysa_private.run_anomaly_monitor_tick(integer)','EXECUTE')"),false)
  assert.deepEqual(await runTick(),['retry'])
  assert.deepEqual(await runTick(),[])
  assert.equal(await scalar('SELECT count(*) FROM haysa_private.manager_anomaly_notifications'),'0')
  await admin.query(`ALTER TABLE haysa_private.manager_anomaly_notifications DROP CONSTRAINT synthetic_failure;
    UPDATE haysa_private.anomaly_monitor_runs SET next_attempt_at=clock_timestamp();`)
  assert.deepEqual(await runTick(),['complete'])
  assert.deepEqual(await runTick(),[])
  assert.equal(await scalar('SELECT attempts FROM haysa_private.anomaly_monitor_runs'),2)
  const inbox = `SELECT public.serverai_manager_anomaly_inbox('${id(1)}') AS inbox`
  const anomalyNotifications = (await withActor(21,inbox)).rows[0].inbox
  assert.equal(anomalyNotifications.length,1)
  assert.equal(anomalyNotifications[0].state,'unread')
  assert.deepEqual(anomalyNotifications[0].evidence,coverCheck)
  const markRead = `SELECT public.serverai_read_manager_anomaly('${id(1)}','${anomalyNotifications[0].id}')`
  await assert.rejects(withActor(22,markRead),/manager membership/)
  await withActor(21,markRead)
  await withActor(21,markRead)
  assert.equal((await withActor(21,inbox)).rows[0].inbox[0].state,'read')
  assert.equal((await withActor(56,inbox)).rows[0].inbox[0].state,'unread')
  await admin.query(await read('../supabase/staging/serverai-anomaly-inbox-context.sql'))
  assert.equal((await withActor(21,inbox)).rows[0].inbox[0].investigation_state,'resolved')
  const historicalDay = await scalar(`SELECT ('${coverCheck.date}'::date-1)::text`)
  await admin.query(`INSERT INTO haysa_private.anomaly_monitor_runs(restaurant_id,target_day,state)
    VALUES('${id(1)}','${historicalDay}','complete');
    INSERT INTO haysa_private.manager_anomaly_notifications(restaurant_id,target_day,evidence)
    SELECT restaurant_id,'${historicalDay}',jsonb_set(evidence,'{date}',to_jsonb('${historicalDay}'::text))
    FROM haysa_private.manager_anomaly_notifications WHERE restaurant_id='${id(1)}' AND target_day='${coverCheck.date}';`)
  const historicalAlert = async () => (await withActor(21,inbox)).rows[0].inbox.find(row => row.target_day===historicalDay)
  assert.equal((await historicalAlert()).investigation_state,'not_opened')
  const historicalReview = (await withActor(21,`SELECT public.serverai_open_cover_investigation('${id(1)}','${historicalDay}') AS id`)).rows[0].id
  assert.equal((await historicalAlert()).investigation_state,'open')
  await withActor(21,`SELECT public.serverai_resolve_cover_investigation('${id(1)}','${historicalReview}','Private review note')`)
  const closedAlert = await historicalAlert()
  assert.equal(closedAlert.investigation_state,'resolved')
  assert.equal(JSON.stringify(closedAlert).includes('Private review note'),false)
  await assert.rejects(withActor(22,inbox),/manager membership/)

  // Compose a single synthetic restaurant lifecycle after all candidates are installed.
  await admin.query(`
    INSERT INTO public.restaurants(id,name,attendance_timezone) VALUES('${id(197)}','Lifecycle venue','UTC');
    INSERT INTO haysa_private.booking_policy(restaurant_id,enabled,opens_at,closes_at)
      VALUES('${id(197)}',true,'12:00','23:30');
    INSERT INTO public.tables(id,restaurant_id,capacity,table_number)
      VALUES('lifecycle-table','${id(197)}',4,'1');
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
      ('${id(195)}','lifecycle-kitchen@example.invalid',now()),
      ('${id(196)}','lifecycle-manager@example.invalid',now()),
      ('${id(198)}','lifecycle-staff@example.invalid',now());
    SELECT haysa_private.enroll_staff('${id(195)}','${id(197)}','kitchen');
    SELECT haysa_private.enroll_staff('${id(196)}','${id(197)}','manager');
    SELECT haysa_private.enroll_staff('${id(198)}','${id(197)}','staff');
    INSERT INTO public.guests(id,restaurant_id,name) VALUES('lifecycle-guest','${id(197)}','Synthetic diner');
    INSERT INTO public.menu_items(id,restaurant_id,name,price) VALUES('lifecycle-menu','${id(197)}','Lifecycle soup',95);
    INSERT INTO public.inventory_items(id,restaurant_id,name,current_stock,min_stock,status)
      VALUES('lifecycle-stock','${id(197)}','Lifecycle ingredient',5,1,'In Stock');
    INSERT INTO public.recipes(id,restaurant_id,name,menu_item_id)
      VALUES('lifecycle-recipe','${id(197)}','Lifecycle recipe','lifecycle-menu');
    INSERT INTO public.recipe_ingredients(id,restaurant_id,name,recipe_id,inventory_item_id,quantity,unit)
      VALUES('lifecycle-line','${id(197)}','Lifecycle ingredient','lifecycle-recipe','lifecycle-stock',0.5,'kg');
  `)
  const entry = (await withActor(11,`SELECT public.customer_portal_create_reservation(
    '${id(199)}','${id(197)}',
    to_char(date_trunc('day',now() AT TIME ZONE 'UTC')+interval '7 days 13 hours 30 minutes','YYYY-MM-DD"T"HH24:MI:SS"Z"'),2
  ) AS booking`)).rows[0].booking
  assert.equal(entry.status,'Expected')
  assert.ok(entry.table_no)
  const diningBooking = entry.id
  const seat = `UPDATE public.reservations SET status='Seated' WHERE id='${diningBooking}' RETURNING id`
  assert.equal((await withActor(22,seat)).rowCount,0)
  assert.equal((await withActor(198,seat)).rowCount,1)
  const insertTicket = `INSERT INTO public.orders(id,restaurant_id,status,total,payment_status,items)
    VALUES('lifecycle-order','${id(197)}','Pending',190,'Unpaid',
    '[{"menuItemId":"lifecycle-menu","name":"Lifecycle soup","quantity":2,"price":95}]')
    ON CONFLICT(id) DO NOTHING RETURNING id`
  assert.equal((await withActor(198,insertTicket)).rowCount,1)
  assert.equal((await withActor(198,insertTicket)).rowCount,0)
  const lifecycleKitchen = `SELECT public.serverai_kitchen_tickets('${id(197)}') AS ticket`
  const kitchenEntry = (await withActor(195,lifecycleKitchen)).rows.find(row=>row.ticket.id==='lifecycle-order').ticket
  assert.deepEqual(kitchenEntry.items,[{name:'Lifecycle soup',quantity:2,completedAt:null}])
  await withActor(195,`SELECT public.serverai_kitchen_advance('${id(197)}','lifecycle-order',0)`)
  await withActor(195,`SELECT public.serverai_kitchen_advance('${id(197)}','lifecycle-order',NULL)`)
  assert.equal(await scalar("SELECT status FROM public.orders WHERE id='lifecycle-order'"),'Ready')

  await admin.query('BEGIN; SET LOCAL ROLE haysa_payment_registrar')
  try {
    await admin.query("SELECT haysa_private.register_sandbox_order_payment($1,$2,$3,$4,$5,$6,$7,$8)",
      ['sandbox',id(197),'lifecycle-order','mock','lifecycle-merchant','lifecycle-payment','INR',19000])
    await admin.query('COMMIT')
  } catch (error) {
    await admin.query('ROLLBACK')
    throw error
  }
  await admin.query('BEGIN; SET LOCAL ROLE haysa_payment_worker')
  try {
    assert.equal(await scalar(`SELECT haysa_private.record_sandbox_payment_event(
      'sandbox','mock','lifecycle-merchant','lifecycle-payment','lifecycle-captured',repeat('a',64),'INR',19000,'paid',0)`),'paid')
    await admin.query('COMMIT')
  } catch (error) {
    await admin.query('ROLLBACK')
    throw error
  }
  assert.equal(await scalar("SELECT payment_status FROM public.orders WHERE id='lifecycle-order'"),'Unpaid')
  const serveOnce = `UPDATE public.orders SET status='Served'
    WHERE restaurant_id='${id(197)}' AND id='lifecycle-order' AND status='Ready' RETURNING id`
  assert.equal((await withActor(22,serveOnce)).rowCount,0)
  assert.equal((await withActor(198,serveOnce)).rowCount,1)
  assert.equal((await withActor(198,serveOnce)).rowCount,0)
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='lifecycle-stock'"),'4.0')
  assert.equal(await scalar("SELECT count(*) FROM public.inventory_movements WHERE order_id='lifecycle-order'"),'1')
  assert.equal(await scalar(`SELECT count(*) FROM public.customer_loyalty_ledger WHERE reservation_id='${diningBooking}'`),'0')
  await holder.query(`BEGIN; ${actor(196)}
    UPDATE public.orders SET payment_status='Pending' WHERE id='lifecycle-order'`)
  await competitor.query(`BEGIN; ${actor(196)}`)
  const staleCancel = competitor.query(`UPDATE public.orders SET status='Cancelled'
    WHERE id='lifecycle-order' AND restaurant_id='${id(197)}' AND status='Served'
      AND payment_status='Unpaid' RETURNING id`).then(result => ({result}), error => ({error}))
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  const cancelAfterPayment = await staleCancel
  if (cancelAfterPayment.error) throw cancelAfterPayment.error
  assert.equal(cancelAfterPayment.result.rowCount,0)
  await competitor.query('COMMIT')
  assert.equal(await scalar("SELECT status FROM public.orders WHERE id='lifecycle-order'"),'Served')
  assert.equal(await scalar("SELECT payment_status FROM public.orders WHERE id='lifecycle-order'"),'Pending')
  assert.equal(await scalar("SELECT count(*) FROM public.inventory_movements WHERE order_id='lifecycle-order'"),'1')
  await admin.query("UPDATE public.orders SET payment_status='Unpaid' WHERE id='lifecycle-order'")
  await withActor(196,"UPDATE public.orders SET status='Cancelled' WHERE id='lifecycle-order'")
  assert.equal(await scalar("SELECT current_stock FROM public.inventory_items WHERE id='lifecycle-stock'"),'5.0')

  const completeBooking = `UPDATE public.reservations SET status='Completed' WHERE id='${diningBooking}'`
  await withActor(198,completeBooking)
  await withActor(198,completeBooking)
  assert.equal(await scalar(`SELECT count(*) FROM public.customer_loyalty_ledger WHERE reservation_id='${diningBooking}'`),'1')
  const lifecycleNotifications = (await withActor(11,'SELECT public.customer_portal_notifications() AS report')).rows[0].report
  assert.ok(lifecycleNotifications.some(row=>row.reservation_id===diningBooking && row.kind==='completed'))
  assert.equal((await withActor(12,'SELECT public.customer_portal_reservations() AS report')).rows[0].report
    .some(row=>row.id===diningBooking),false)
  // Move the synthetic completed reservation into the past for the visit report.
  await admin.query("UPDATE public.reservations SET starts_at=now()-interval '2 days',ends_at=now()-interval '47 hours' WHERE id=$1",[diningBooking])
  const lifecycleLink = (await withActor(196,guestLink(197,'lifecycle-guest',diningBooking))).rows[0].link
  const lifecycleVisits = `SELECT public.serverai_guest_verified_visits('${id(197)}','lifecycle-guest') AS days`
  assert.equal((await withActor(196,lifecycleVisits)).rows[0].days,null)
  await withActor(11,`SELECT public.customer_portal_approve_guest_identity('${lifecycleLink}')`)
  assert.ok((await withActor(196,lifecycleVisits)).rows[0].days.length)
  await withActor(11,endRequest(lifecycleLink))
  assert.equal((await withActor(196,lifecycleVisits)).rows[0].days,null)
  const lifecycleReport = `SELECT public.serverai_sandbox_merchant_reconciliation('${id(197)}','mock','lifecycle-merchant','INR') AS totals`
  assert.equal((await withActor(196,lifecycleReport)).rows[0].totals.net_captured_minor,'19000')
  await assert.rejects(withActor(22,lifecycleReport),/Venue manager required/)
  const editable = (await withActor(11,`SELECT public.customer_portal_create_reservation(
    '${id(201)}','${id(197)}',
    to_char(date_trunc('day',now() AT TIME ZONE 'UTC')+interval '8 days 13 hours 30 minutes','YYYY-MM-DD"T"HH24:MI:SS"Z"'),2
  ) AS booking`)).rows[0].booking
  const staleSeat = `UPDATE public.reservations SET status='Seated' WHERE restaurant_id='${id(197)}'
    AND id='${editable.id}' AND status='Expected' AND version=${editable.version} RETURNING id`
  await holder.query(`BEGIN; ${actor(11)}`)
  const edited = (await holder.query('SELECT public.customer_portal_update_reservation($1,p_party_size=>3,p_version=>$2) AS booking',
    [editable.id,editable.version])).rows[0].booking
  await competitor.query(`BEGIN; ${actor(198)}`)
  const staleSeating = competitor.query(staleSeat).then(result => ({result}), error => ({error}))
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  const seatingAfterEdit = await staleSeating
  if (seatingAfterEdit.error) throw seatingAfterEdit.error
  assert.equal(seatingAfterEdit.result.rowCount,0)
  await competitor.query('COMMIT')
  assert.equal(edited.version,editable.version+1)
  const cancelEditable = `SELECT public.customer_portal_cancel_reservation('${editable.id}',${edited.version}) AS booking`
  await assert.rejects(withActor(12,cancelEditable),{code:'42501'})
  assert.equal((await withActor(22,`SELECT id FROM public.reservations WHERE id='${editable.id}'`)).rowCount,0)
  assert.equal((await withActor(11,cancelEditable)).rows[0].booking.status,'Cancelled')
  assert.equal((await withActor(198,`SELECT status FROM public.reservations WHERE id='${editable.id}'`)).rows[0].status,'Cancelled')
  const rebookedSlot = (await withActor(12,`SELECT public.customer_portal_create_reservation(
    '${id(202)}','${id(197)}','${editable.time}',3) AS booking`)).rows[0].booking
  assert.equal(rebookedSlot.table_no,editable.table_no)
  assert.equal((await withActor(11,`SELECT public.customer_portal_reservations() AS bookings`)).rows[0].bookings
    .some(row=>row.id===rebookedSlot.id),false)
  const posTables = "SELECT id, table_number FROM public.tables WHERE id IN ('lifecycle-table','synthetic-table-b')"
  assert.deepEqual((await withActor(198,posTables)).rows,[{id:'lifecycle-table',table_number:'1'}])
  assert.deepEqual((await withActor(22,posTables)).rows,[{id:'synthetic-table-b',table_number:'1'}])
  await holder.query(`BEGIN; ${actor(21)}
    INSERT INTO public.orders(id,restaurant_id,status,total,payment_status)
    VALUES('pos-payment-a','${id(1)}','Pending',12.34,'Unpaid');`)
  await competitor.query(`BEGIN; ${actor(22)}
    INSERT INTO public.orders(id,restaurant_id,status,total,payment_status)
    VALUES('pos-payment-b','${id(2)}','Pending',56.78,'Unpaid'); COMMIT;`)
  await holder.query('COMMIT')
  await assert.rejects(register('sandbox',1,5678,'pos-payment-b','pos-payment-b'),{code:'22023'})
  await assert.rejects(register('sandbox',1,1518,'pos-payment-a','pos-payment-a'),{code:'22023'})
  await register('sandbox',1,1234,'pos-payment-a','pos-payment-a')
  await register('sandbox',2,5678,'pos-payment-b','pos-payment-b')
  assert.equal(await scalar(`SELECT count(*) FROM public.orders WHERE id IN ('pos-payment-a','pos-payment-b')
    AND payment_status='Unpaid'`),'2')
  const reviewLines = JSON.stringify([{ menuItemId: 'lifecycle-menu', name: 'Lifecycle soup', quantity: 1, price: 95 }])
  const editedLines = JSON.stringify([{ menuItemId: 'lifecycle-menu', name: 'Lifecycle soup', quantity: 2, price: 95 }])
  await admin.query(`INSERT INTO public.orders(id,restaurant_id,status,items,total)
    VALUES('serve-after-edit','${id(197)}','Ready',$1,95)`, [reviewLines])
  await holder.query(`BEGIN; ${actor(196)}`)
  await holder.query("UPDATE public.orders SET items=$1,total=190 WHERE id='serve-after-edit'",[editedLines])
  await competitor.query(`BEGIN; ${actor(198)}`)
  const serveReviewed = `UPDATE public.orders SET status='Served'
    WHERE id='serve-after-edit' AND restaurant_id='${id(197)}' AND status='Ready'
      AND items=$1 AND total=$2 RETURNING id`
  const serveAfterEdit = competitor.query(serveReviewed,[reviewLines,95]).then(result => ({result}), error => ({error}))
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  const staleServe = await serveAfterEdit
  if (staleServe.error) throw staleServe.error
  assert.equal(staleServe.result.rowCount,0)
  assert.equal((await competitor.query(serveReviewed,[editedLines,95])).rowCount,0)
  assert.equal(await scalar("SELECT count(*) FROM public.inventory_movements WHERE order_id='serve-after-edit'"),'0')
  assert.equal((await competitor.query(serveReviewed,[editedLines,190])).rowCount,1)
  await competitor.query('COMMIT')
  assert.equal(await scalar("SELECT quantity_change FROM public.inventory_movements WHERE order_id='serve-after-edit'"),'-1.0')
  await admin.query(await read('../supabase/staging/serverai-kitchen-revisions.sql'))
  await assert.rejects(admin.query(catalogSql), /Expected staging candidates are incomplete/)
  await admin.query('ROLLBACK')
  await admin.query(`INSERT INTO supabase_migrations.schema_migrations(version,name)
    VALUES ('kitchen-revisions-fixture','haysa_kitchen_revisions')`)
  await admin.query(catalogSql)
  await admin.query('ALTER TABLE public.orders DISABLE TRIGGER serverai_rotate_kitchen_revision')
  try {
    await assert.rejects(admin.query(catalogSql), /Kitchen revision prerequisites or grants/)
  } finally {
    await admin.query('ROLLBACK')
    await admin.query('ALTER TABLE public.orders ENABLE TRIGGER serverai_rotate_kitchen_revision')
  }
  const kitchenCatalog = await admin.query(await read('../supabase/staging/kitchen-revisions-acceptance.readonly.sql'))
  assert.deepEqual(kitchenCatalog.flatMap(result=>result.rows),[])
  assert.equal(await scalar("SELECT has_function_privilege('authenticated','public.serverai_kitchen_advance(uuid,text,integer)','EXECUTE')"),false)
  assert.equal(await scalar("SELECT has_function_privilege('anon','public.serverai_kitchen_advance(uuid,text,integer,uuid)','EXECUTE')"),false)
  await admin.query(`INSERT INTO public.orders(id,restaurant_id,status,total,items) VALUES
    ('revision-a','${id(197)}','Preparing',190,
      '[{"menuItemId":"lifecycle-menu","name":"Soup","quantity":2,"price":95},{"name":"Salad","quantity":1}]'),
    ('revision-b','${id(2)}','Pending',25,'[]')`)
  const kitchenRevision = async () => (await withActor(195,lifecycleKitchen)).rows
    .find(({ticket})=>ticket.id==='revision-a').ticket
  const firstKitchenView = await kitchenRevision()
  assert.deepEqual(Object.keys(firstKitchenView.items[0]).sort(),['completedAt','name','quantity'])
  assert.equal(Object.hasOwn(firstKitchenView,'total'),false)
  const advanceRevision = (revision, line, venue = 197, order = 'revision-a') =>
    `SELECT public.serverai_kitchen_advance('${id(venue)}','${order}',${line ?? 'NULL'},'${revision}') AS updated`
  await assert.rejects(withActor(195,advanceRevision(firstKitchenView.revision,0,2,'revision-b')),{code:'42501'})
  assert.equal((await withActor(195,advanceRevision(firstKitchenView.revision,0,197,'revision-b'))).rows[0].updated,false)
  await holder.query(`BEGIN; ${actor(195)}`)
  assert.equal((await holder.query(advanceRevision(firstKitchenView.revision,0))).rows[0].updated,true)
  await competitor.query(`BEGIN; ${actor(195)}`)
  const otherKitchen = competitor.query(advanceRevision(firstKitchenView.revision,1)).then(result=>({result}),error=>({error}))
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  const staleLine = await otherKitchen
  if (staleLine.error) throw staleLine.error
  assert.equal(staleLine.result.rows[0].updated,false)
  await competitor.query('COMMIT')
  const refreshedKitchenView = await kitchenRevision()
  assert.ok(refreshedKitchenView.items[0].completedAt)
  assert.equal(refreshedKitchenView.items[1].completedAt,null)
  await withActor(196,"UPDATE public.orders SET items=jsonb_build_array(items->1,items->0) WHERE id='revision-a'")
  assert.equal((await withActor(195,advanceRevision(refreshedKitchenView.revision,1))).rows[0].updated,false)
  const reorderedKitchenView = await kitchenRevision()
  assert.equal(reorderedKitchenView.items[0].name,'Salad')
  assert.equal(reorderedKitchenView.items[0].completedAt,null)
  assert.equal(reorderedKitchenView.items[1].completedAt,refreshedKitchenView.items[0].completedAt)
  await withActor(196,"UPDATE public.orders SET items=jsonb_set(items,'{0,quantity}','3') WHERE id='revision-a'")
  assert.equal((await withActor(195,advanceRevision(reorderedKitchenView.revision,0))).rows[0].updated,false)
  const resizedKitchenView = await kitchenRevision()
  assert.equal(resizedKitchenView.items[0].quantity,3)
  assert.equal(resizedKitchenView.items[0].completedAt,null)
  await withActor(196,"UPDATE public.orders SET total=191 WHERE id='revision-a'")
  assert.equal((await withActor(195,advanceRevision(resizedKitchenView.revision,null))).rows[0].updated,false)
  assert.equal(await scalar("SELECT status FROM public.orders WHERE id='revision-a'"),'Preparing')
  assert.equal(await scalar("SELECT total FROM public.orders WHERE id='revision-a'"),'191')
  assert.equal(await scalar("SELECT count(*) FROM public.inventory_movements WHERE order_id='revision-a'"),'0')
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.sandbox_payments WHERE order_id='revision-a'"),'0')
  assert.equal(await scalar(`SELECT count(*) FROM public.customer_loyalty_ledger WHERE reservation_id='${diningBooking}'`),'1')
  const readyKitchenView = await kitchenRevision()
  assert.equal((await withActor(195,advanceRevision(readyKitchenView.revision,null))).rows[0].updated,true)
  assert.equal(await scalar("SELECT status FROM public.orders WHERE id='revision-a'"),'Ready')
  const seatedParty = "SELECT id, name FROM public.waitlist_entries WHERE id='party-b'"
  assert.equal((await withActor(22,seatedParty)).rowCount,1)
  for (const unauthorized of [21,11,55]) {
    assert.equal((await withActor(unauthorized,seatedParty)).rowCount,0)
  }
  await admin.query(await read('../supabase/staging/serverai-reservation-order-links.sql'))
  await admin.query(`INSERT INTO public.tables(id,restaurant_id,capacity,table_number)
    VALUES ('visit-moved-table','${id(197)}',4,'2')`)
  await withActor(196,`UPDATE public.reservations SET status='Seated' WHERE id='${rebookedSlot.id}'`)
  const visitInsert = (order, table, label) => `INSERT INTO public.orders
    (id,restaurant_id,status,total,items,table_no,customer_name,reservation_id,visit_table_id)
    VALUES ('${order}','${id(197)}','Pending',95,
      '[{"menuItemId":"lifecycle-menu","name":"Lifecycle soup","quantity":1,"price":95}]',
      '${label}','Untrusted name','${rebookedSlot.id}','${table}') ON CONFLICT(id) DO NOTHING RETURNING id`
  assert.equal((await withActor(198,visitInsert('visit-order-one','lifecycle-table','1'))).rowCount,1)
  assert.equal(await scalar("SELECT customer_name FROM public.orders WHERE id='visit-order-one'"),rebookedSlot.guest_name)
  await assert.rejects(withActor(22,visitInsert('foreign-visit-order','lifecycle-table','1')),{code:'42501'})
  await holder.query(`BEGIN; ${actor(196)}
    UPDATE public.reservations SET table_no='visit-moved-table' WHERE id='${rebookedSlot.id}'`)
  await competitor.query(`BEGIN; ${actor(198)}`)
  const staleVisitOrder = competitor.query(visitInsert('stale-visit-order','lifecycle-table','1')).then(result=>({result}),error=>({error}))
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  const staleVisitResult = await staleVisitOrder
  assert.equal(staleVisitResult.error?.code,'22023')
  await competitor.query('ROLLBACK')
  assert.equal((await withActor(198,visitInsert('visit-order-two','visit-moved-table','2'))).rowCount,1)
  assert.equal((await withActor(198,visitInsert('visit-order-one','lifecycle-table','1'))).rowCount,0)
  await assert.rejects(withActor(196,"UPDATE public.orders SET reservation_id=NULL WHERE id='visit-order-one'"),{code:'42501'})
  const visitOrders = await withActor(196,`SELECT reservation_id,visit_table_id FROM public.orders
    WHERE reservation_id='${rebookedSlot.id}' ORDER BY id`)
  assert.deepEqual(visitOrders.rows,[{reservation_id:rebookedSlot.id,visit_table_id:'lifecycle-table'},
    {reservation_id:rebookedSlot.id,visit_table_id:'visit-moved-table'}])
  assert.equal((await withActor(22,`SELECT id FROM public.orders WHERE reservation_id='${rebookedSlot.id}'`)).rowCount,0)
  assert.equal((await withActor(12,`SELECT id FROM public.orders WHERE reservation_id='${rebookedSlot.id}'`)).rowCount,0)
  const linkedPayment = await register('sandbox',197,9500,'visit-order-one','visit-order-payment')
  assert.equal(await register('sandbox',197,9500,'visit-order-one','visit-order-payment'),linkedPayment)
  await assert.rejects(register('sandbox',197,9500,'visit-order-one','visit-order-payment-duplicate'),{code:'23505'})
  await withActor(198,`UPDATE public.orders SET status='Served' WHERE id IN ('visit-order-one','visit-order-two')`)
  assert.equal(await scalar("SELECT sum(quantity_change) FROM public.inventory_movements WHERE order_id IN ('visit-order-one','visit-order-two')"),'-1.0')
  await withActor(196,`UPDATE public.reservations SET status='Completed' WHERE id='${rebookedSlot.id}'`)
  await withActor(196,`UPDATE public.reservations SET status='Completed' WHERE id='${rebookedSlot.id}'`)
  assert.equal(await scalar(`SELECT count(*) FROM public.customer_loyalty_ledger WHERE reservation_id='${rebookedSlot.id}'`),'1')
  assert.equal((await withActor(198,visitInsert('visit-order-two','visit-moved-table','2'))).rowCount,0)
  console.log('Native reservation-linked orders survive table moves, retries and visit completion')
  await admin.query(await read('../supabase/staging/serverai-walkin-visits.sql'))
  await admin.query(`INSERT INTO public.waitlist_entries(id,restaurant_id,name,size,status)
    VALUES ('walkin-link-party','${id(197)}','Synthetic walk-in',2,'Waiting')`)
  const seatWalkin = `SELECT * FROM public.serverai_seat_waitlist('${id(197)}','walkin-link-party','lifecycle-table')`
  await holder.query(`BEGIN; ${actor(198)} ${seatWalkin}`)
  await competitor.query(`BEGIN; ${actor(196)}`)
  const concurrentSeating = competitor.query(seatWalkin).then(result=>({result}),error=>({error}))
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  const repeatedSeating = await concurrentSeating
  if (repeatedSeating.error) throw repeatedSeating.error
  assert.equal(repeatedSeating.result.rowCount,1)
  await competitor.query('COMMIT')
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.walkin_visits WHERE waitlist_id='walkin-link-party'"),'1')
  const lookupWalkin = table => `SELECT public.serverai_walkin_visit_for_table('${id(197)}','${table}') AS visit`
  const walkin = (await withActor(198,lookupWalkin('lifecycle-table'))).rows[0].visit
  assert.ok(walkin.id)
  await assert.rejects(withActor(196,"UPDATE public.tables SET status='Vacant',current_guest=NULL WHERE id='lifecycle-table'"),{code:'42501'})
  await assert.rejects(withActor(22,lookupWalkin('lifecycle-table')),{code:'42501'})
  await assert.rejects(withActor(195,lookupWalkin('lifecycle-table')),{code:'42501'})
  const walkinOrder = (order,table,label) => `INSERT INTO public.orders(id,restaurant_id,status,total,items,table_no,
    customer_name,walkin_visit_id,visit_table_id) VALUES ('${order}','${id(197)}','Pending',95,
    '[{"menuItemId":"lifecycle-menu","name":"Lifecycle soup","quantity":1,"price":95}]',
    '${label}','Untrusted name','${walkin.id}','${table}') ON CONFLICT(id) DO NOTHING RETURNING id`
  assert.equal((await withActor(198,walkinOrder('walkin-order-a','lifecycle-table','1'))).rowCount,1)
  const changeWalkin = (revision,action,table=null) => `SELECT public.serverai_change_walkin_visit('${id(197)}',
    '${walkin.id}','${revision}','${action}',${table ? "'"+table+"'" : 'NULL'}) AS updated`
  // The visit cannot close while an operational order is pending.
  assert.equal((await withActor(198,changeWalkin(walkin.revision,'completed'))).rows[0].updated,false)
  assert.equal((await withActor(198,changeWalkin(walkin.revision,'move','visit-moved-table'))).rows[0].updated,true)
  const movedWalkin = (await withActor(198,lookupWalkin('visit-moved-table'))).rows[0].visit
  assert.equal(movedWalkin.id,walkin.id)
  await assert.rejects(withActor(198,walkinOrder('walkin-stale','lifecycle-table','1')),{code:'22023'})
  assert.equal((await withActor(198,walkinOrder('walkin-order-a','lifecycle-table','1'))).rowCount,0)
  assert.equal((await withActor(198,walkinOrder('walkin-order-b','visit-moved-table','2'))).rowCount,1)
  assert.equal(await scalar("SELECT customer_name FROM public.orders WHERE id='walkin-order-b'"),'Synthetic walk-in')
  const walkinLoyaltyCount = await scalar('SELECT count(*) FROM public.customer_loyalty_ledger')
  const walkinPayment = await register('sandbox',197,9500,'walkin-order-a','walkin-payment-a')
  assert.equal(await register('sandbox',197,9500,'walkin-order-a','walkin-payment-a'),walkinPayment)
  await register('sandbox',197,9500,'walkin-order-b','walkin-payment-b')
  const visitReconcile = `SELECT public.serverai_visit_sandbox_reconciliation('${id(197)}','${walkin.id}',NULL) AS report`
  const walkinReport = (await withActor(196,visitReconcile)).rows[0].report
  assert.equal(walkinReport.orders,2)
  assert.equal(walkinReport.saved_minor,'19000')
  assert.equal(walkinReport.unbound_orders,0)
  assert.equal(walkinReport.amount_mismatches,0)
  await admin.query('BEGIN; SET LOCAL ROLE haysa_payment_worker')
  try {
    await admin.query(`SELECT haysa_private.record_sandbox_payment_event(
      'sandbox','mock','merchant-a','walkin-payment-a','walkin-captured-a',repeat('c',64),'INR',9500,'paid',0)`)
    await admin.query(`SELECT haysa_private.record_sandbox_payment_event(
      'sandbox','mock','merchant-a','walkin-payment-a','walkin-captured-a',repeat('c',64),'INR',9500,'paid',0)`)
    await admin.query(`SELECT haysa_private.record_sandbox_payment_event(
      'sandbox','mock','merchant-a','walkin-payment-b','walkin-captured-b',repeat('d',64),'INR',9500,'paid',0)`)
    await admin.query('COMMIT')
  } catch (error) { await admin.query('ROLLBACK'); throw error }
  assert.equal((await withActor(196,visitReconcile)).rows[0].report.captured_minor,'19000')
  const reservationReconcile = `SELECT public.serverai_visit_sandbox_reconciliation('${id(197)}',NULL,'${rebookedSlot.id}') AS report`
  const linkedReservationReport = (await withActor(196,reservationReconcile)).rows[0].report
  assert.equal(linkedReservationReport.orders,2)
  assert.equal(linkedReservationReport.saved_minor,'19000')
  assert.equal(linkedReservationReport.unbound_orders,1)
  await assert.rejects(withActor(22,visitReconcile),{code:'42501'})
  await assert.rejects(withActor(198,visitReconcile),{code:'42501'})
  await withActor(198,"UPDATE public.orders SET status='Served' WHERE id IN ('walkin-order-a','walkin-order-b')")
  assert.equal((await withActor(198,changeWalkin(movedWalkin.revision,'completed'))).rows[0].updated,true)
  assert.equal((await withActor(198,changeWalkin(movedWalkin.revision,'completed'))).rows[0].updated,true)
  assert.equal(await scalar('SELECT count(*) FROM public.customer_loyalty_ledger'),walkinLoyaltyCount)
  await admin.query(`INSERT INTO public.waitlist_entries(id,restaurant_id,name,size,status)
    VALUES ('walkin-cancel-party','${id(197)}','Synthetic cancellation',2,'Waiting')`)
  await withActor(198,`SELECT public.serverai_seat_waitlist('${id(197)}','walkin-cancel-party','visit-moved-table')`)
  const cancellationVisit = (await withActor(198,lookupWalkin('visit-moved-table'))).rows[0].visit
  const cancelWalkin = `SELECT public.serverai_change_walkin_visit('${id(197)}','${cancellationVisit.id}',
    '${cancellationVisit.revision}','cancelled',NULL) AS updated`
  assert.equal((await withActor(198,cancelWalkin)).rows[0].updated,true)
  assert.equal((await withActor(198,cancelWalkin)).rows[0].updated,true)
  assert.equal(await scalar("SELECT status FROM public.tables WHERE id='visit-moved-table'"),'Vacant')
  assert.equal(await scalar('SELECT count(*) FROM public.customer_loyalty_ledger'),walkinLoyaltyCount)
  console.log('Native walk-in seat retries, table move, order binding, completion and reconciliation passed')
  await (await import('./anonymousWalkinIntegrity.mjs')).verifyAnonymousArrivals({ admin, holder, competitor, withActor, waitForCompetitor })
  await (await import('./voucherIntegrity.mjs')).verifyVoucherIntegrity({ admin, holder, competitor, withActor, waitForCompetitor })
  console.log('Native kitchen revisions, two-terminal conflict, stale totals and venue denial passed')
  console.log('Native cross-app reservation, venue POS, kitchen, recipe reversal, consent, loyalty and sandbox ledger passed')
  console.log('Native PostgreSQL owner branches, staff lifecycle, and tenant isolation passed')
  console.log('Native PostgreSQL booking, seating, receipts, counts and recipe consumption races passed')
} finally {
  await Promise.allSettled([holder.end(), competitor.end(), admin.end()])
}

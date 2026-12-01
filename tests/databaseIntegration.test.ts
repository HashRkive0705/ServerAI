import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { completeOrderLine, orderStatusPatch } from '../src/lib/orderWorkflow'

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8')

test('Portal and ServerAI staging candidates compose under browser database roles', async t => {
  const db = new PGlite({ extensions: { btree_gist } })
  try {
    const run = async (path: string) => db.exec(await read(path))
    const useRole = <T>(user: number | null, fn: (tx: Transaction) => Promise<T>) =>
      db.transaction(async tx => {
        await tx.exec(user === null ? 'SET LOCAL ROLE anon' : 'SET LOCAL ROLE authenticated')
        if (user !== null) await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [id(user)])
        return fn(tx)
      })
    const integration = '../supabase/staging/serverai-integration.sql'
    await run('./fixtures/shared-schema.sql')
    await run('./fixtures/serverai-schema.sql')
    await t.test('baseline prerequisites report missing publication members before migration', async () => {
      const report = await read('../supabase/staging/baseline-prerequisites.readonly.sql')
      const missing = await db.query(report)
      assert.deepEqual(missing.rows, ['orders', 'reservations', 'tables', 'waitlist_entries'].map(table => ({
        issue: 'missing_realtime_table', object_name: `public.${table}`
      })))
      try {
        await db.exec('CREATE PUBLICATION supabase_realtime FOR TABLE public.orders, public.reservations, public.tables, public.waitlist_entries')
        assert.deepEqual((await db.query(report)).rows, [])
        await db.exec('ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created')
        assert.deepEqual((await db.query(report)).rows, [{
          issue: 'missing_legacy_signup_trigger', object_name: 'auth.users.on_auth_user_created'
        }])
      } finally {
        await db.exec('ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created; DROP PUBLICATION IF EXISTS supabase_realtime')
      }
    })
    await assert.rejects(run(integration), /isolated staging/)
    await db.exec('ROLLBACK')
    await db.exec("SET haysa.environment = 'isolated-staging'")
    await assert.rejects(run(integration), /both reviewed Portal candidates/)
    await db.exec('ROLLBACK')
    await t.test('unvalidated customer ownership refuses Portal schema changes', async () => {
      await db.exec("ALTER TABLE public.reservations DROP CONSTRAINT reservations_customer_id_fkey; ALTER TABLE public.reservations ADD CONSTRAINT reservations_customer_id_fkey FOREIGN KEY(customer_id) REFERENCES auth.users(id) NOT VALID")
      await assert.rejects(run('./fixtures/202610240001_customer_portal.sql'), /Unverified reservations.customer_id/)
      await db.exec('ROLLBACK')
      assert.deepEqual((await db.query("SELECT to_regclass('public.customer_notifications') AS relation")).rows,
        [{ relation: null }])
      await db.exec('ALTER TABLE public.reservations VALIDATE CONSTRAINT reservations_customer_id_fkey')
    })
    await run('./fixtures/202610240001_customer_portal.sql')
    await run('./fixtures/202610250002_customer_auth_provisioning.sql')
    await t.test('incompatible order constraint refuses the overlay before policies change', async () => {
      await db.exec("ALTER TABLE public.orders DROP CONSTRAINT orders_status_check; ALTER TABLE public.orders ADD CONSTRAINT orders_status_check CHECK(status IN ('Pending','Preparing','Ready','Served'))")
      await assert.rejects(run(integration), /Order contract requires/)
      await db.exec('ROLLBACK')
      assert.deepEqual((await db.query("SELECT policyname FROM pg_policies WHERE tablename='guests'")).rows,
        [{ policyname: 'old_public_guests' }])
      await db.exec("ALTER TABLE public.orders DROP CONSTRAINT orders_status_check; ALTER TABLE public.orders ADD CONSTRAINT orders_status_check CHECK(status IN ('Pending','Preparing','Ready','Served','Completed','Cancelled'))")
    })
    await t.test('inherited administrative grants reject and roll back the entire overlay', async () => {
      await db.exec('CREATE ROLE legacy_operator NOLOGIN; GRANT legacy_operator TO authenticated; GRANT TRUNCATE ON public.guests TO legacy_operator')
      await assert.rejects(run(integration), /Unsafe effective administrative privileges/)
      await db.exec('ROLLBACK')
      assert.deepEqual((await db.query("SELECT policyname FROM pg_policies WHERE tablename='guests'")).rows,
        [{ policyname: 'old_public_guests' }])
      assert.deepEqual((await db.query("SELECT to_regprocedure('public.serverai_seat_waitlist(uuid,text,text)') AS rpc")).rows,
        [{ rpc: null }])
      await db.exec('REVOKE TRUNCATE ON public.guests FROM legacy_operator; REVOKE legacy_operator FROM authenticated; DROP ROLE legacy_operator')
    })
    await t.test('browser roles with BYPASSRLS are rejected before any policy change', async () => {
      await db.exec('ALTER ROLE authenticated BYPASSRLS')
      await assert.rejects(run(integration), /Browser roles must not bypass/)
      await db.exec('ROLLBACK')
      await db.exec('ALTER ROLE authenticated NOBYPASSRLS')
    })
    await t.test('NOINHERIT membership cannot expose the privileged customer API role', async () => {
      await db.exec('ALTER ROLE authenticated NOINHERIT; GRANT haysa_customer_api TO authenticated')
      await assert.rejects(run(integration), /must not be members of privileged/)
      await db.exec('ROLLBACK')
      await db.exec('REVOKE haysa_customer_api FROM authenticated; ALTER ROLE authenticated INHERIT')
    })
    await t.test('inherited column REFERENCES grants cannot bypass the administrative gate', async () => {
      await db.exec('CREATE ROLE legacy_reference NOLOGIN; GRANT legacy_reference TO authenticated; GRANT REFERENCES(id) ON public.guests TO legacy_reference')
      await assert.rejects(run(integration), /Unsafe effective administrative privileges/)
      await db.exec('ROLLBACK')
      await db.exec('REVOKE REFERENCES(id) ON public.guests FROM legacy_reference; REVOKE legacy_reference FROM authenticated; DROP ROLE legacy_reference')
    })
    await db.exec(`
      ALTER TABLE public.tables ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
      CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        NEW.updated_at := now();
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER set_tables_updated_at BEFORE UPDATE ON public.tables
        FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
      CREATE FUNCTION public.get_my_role() RETURNS text
        LANGUAGE sql STABLE SECURITY DEFINER AS $$
          SELECT role::text FROM public.profiles WHERE id = auth.uid()
        $$;
      GRANT SELECT (phone) ON public.reservations TO anon;
    `)
    await t.test('inherited trigger execution rejects the overlay and rolls back hardening', async () => {
      await db.exec('CREATE ROLE legacy_trigger NOLOGIN; GRANT legacy_trigger TO authenticated; GRANT EXECUTE ON FUNCTION public.set_updated_at() TO legacy_trigger')
      await assert.rejects(run(integration), /Unsafe inherited trigger function execution/)
      await db.exec('ROLLBACK')
      assert.deepEqual((await db.query("SELECT proconfig FROM pg_proc WHERE oid='public.set_updated_at()'::regprocedure")).rows,
        [{ proconfig: null }])
      await db.exec('REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM legacy_trigger; DROP ROLE legacy_trigger')
    })
    await t.test('anonymous membership cannot retain operational or Portal column grants', async () => {
      await db.exec('CREATE ROLE legacy_guest_reader NOLOGIN; GRANT legacy_guest_reader TO anon')
      for (const relation of ['public.guests', 'public.customer_notifications']) {
        await db.exec(`GRANT SELECT (id) ON ${relation} TO legacy_guest_reader`)
        await assert.rejects(run(integration), /Unsafe inherited anonymous grants/)
        await db.exec('ROLLBACK')
        await db.exec(`REVOKE SELECT (id) ON ${relation} FROM legacy_guest_reader`)
      }
      await db.exec('DROP ROLE legacy_guest_reader')
    })
    await run(integration)

    await t.test('legacy identity helper respects caller RLS and anonymous grants are removed', async () => {
      const { rows } = await db.query(`
        SELECT prosecdef, proconfig,
               has_any_column_privilege('anon', 'public.reservations', 'SELECT') AS anon_read
        FROM pg_proc WHERE oid='public.get_my_role()'::regprocedure
      `)
      assert.deepEqual(rows, [{ prosecdef: false, proconfig: ['search_path=""'], anon_read: false }])
      await assert.rejects(useRole(null, tx => tx.query('SELECT public.get_my_role()')), /permission denied/)
      assert.deepEqual((await useRole(21, tx => tx.query('SELECT public.get_my_role() AS role'))).rows,
        [{ role: 'manager' }])
    })

    await t.test('browser roles cannot execute the hardened function and existing triggers still fire', async () => {
      const { rows } = await db.query(`
        SELECT proconfig, has_function_privilege('anon', oid, 'EXECUTE') AS anon_execute,
               has_function_privilege('authenticated', oid, 'EXECUTE') AS authenticated_execute
        FROM pg_proc WHERE oid='public.set_updated_at()'::regprocedure
      `)
      assert.deepEqual(rows, [{ proconfig: ['search_path=""'], anon_execute: false, authenticated_execute: false }])
      const update = await useRole(21, tx => tx.query(
        "UPDATE public.tables SET updated_at='2000-01-01' WHERE id='synthetic-table-a' RETURNING updated_at = now() AS refreshed"))
      assert.deepEqual(update.rows, [{ refreshed: true }])
    })

    await t.test('metadata inspection runs read-only and leaves policies unchanged', async () => {
      const policies = async () => (await db.query(
        'SELECT tablename,policyname,qual,with_check FROM pg_policies ORDER BY tablename,policyname')).rows
      const before = await policies()
      await db.exec(await read('../supabase/staging/contract-check.readonly.sql'))
      assert.deepEqual(await policies(), before)
      assert.equal((await db.query<{ value: string }>("SELECT current_setting('transaction_read_only') AS value")).rows[0].value, 'off')
    })

    await t.test('signup ignores a requested staff role and clients cannot change membership', async () => {
      await db.query("INSERT INTO auth.users(id,raw_user_meta_data) VALUES($1,'{\"role\":\"admin\"}')", [id(31)])
      const { rows } = await db.query('SELECT role,restaurant_id FROM public.profiles WHERE id=$1', [id(31)])
      assert.deepEqual(rows, [{ role: 'customer', restaurant_id: null }])
      await assert.rejects(useRole(11, tx => tx.query("UPDATE public.profiles SET role='admin',restaurant_id=$1 WHERE id=$2", [id(1),id(11)])))
    })

    await t.test('only a trusted operator can enroll a dedicated verified staff identity', async () => {
      await run('../supabase/staging/serverai-staff-enrollment.sql')
      await db.query(`INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
        ($1,'staff-fixture@example.test',now()), ($2,'pending-fixture@example.test',NULL)`, [id(34), id(35)])
      const enroll = 'SELECT haysa_private.enroll_staff($1,$2,$3)'
      await assert.rejects(useRole(21, tx => tx.query(enroll, [id(34), id(1), 'manager'])), /permission denied/)
      await assert.rejects(db.query(enroll, [id(35), id(1), 'manager']), /email-verified/)
      await assert.rejects(db.query(enroll, [id(11), id(1), 'manager']), /dedicated/)
      await db.query(enroll, [id(34), id(1), 'kitchen'])
      assert.deepEqual((await db.query('SELECT role,restaurant_id FROM public.profiles WHERE id=$1', [id(34)])).rows,
        [{ role: 'kitchen', restaurant_id: id(1) }])
      await assert.rejects(db.query(enroll, [id(34), id(2), 'admin']), /unassigned/)
      assert.deepEqual((await db.query('SELECT assigned_role FROM haysa_private.staff_enrollments')).rows,
        [{ assigned_role: 'kitchen' }])
    })

    await t.test('customer booking ownership survives the overlay', async () => {
      await db.query("INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,status) VALUES('owned',$1,$2,'Fixture','Expected')", [id(1),id(11)])
      assert.deepEqual((await useRole(11, tx => tx.query("SELECT id FROM public.reservations"))).rows, [{ id: 'owned' }])
      assert.deepEqual((await useRole(12, tx => tx.query("SELECT id FROM public.reservations"))).rows, [])
      assert.equal((await useRole(12, tx => tx.query("UPDATE public.reservations SET status='Cancelled' WHERE id='owned'"))).affectedRows, 0)
      assert.equal((await useRole(21, tx => tx.query("UPDATE public.reservations SET status='Seated' WHERE id='owned'"))).affectedRows, 1)
      assert.equal((await useRole(21, tx => tx.query("UPDATE public.reservations SET status='Completed' WHERE id='owned'"))).affectedRows, 1)
    })

    await t.test('customer RPC booking reaches staff completion, notifications and review', async () => {
      const rpc = (actor: number, name: string, args: unknown[] = []) =>
        useRole(actor, async tx => {
          const placeholders = args.map((_, index) => '$' + (index + 1)).join(',')
          const result = await tx.query<{ value: any }>(
            'SELECT public.' + name + '(' + placeholders + ') AS value', args)
          return result.rows[0].value
        })
      await db.query(
        "INSERT INTO haysa_private.booking_policy(restaurant_id,enabled,opens_at,closes_at) VALUES($1,true,'12:00','23:30')",
        [id(1)])
      await rpc(11, 'customer_portal_save_profile', ['Synthetic integration customer', 'Chennai'])
      const tomorrow = new Date()
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
      tomorrow.setUTCHours(13, 30, 0, 0)
      const booking = await rpc(11, 'customer_portal_create_reservation',
        [id(71), id(1), tomorrow.toISOString(), 2, 'Synthetic cross-app acceptance'])
      assert.equal(booking.customer_id, id(11))
      assert.equal((await useRole(21, tx => tx.query(
        'SELECT id FROM public.reservations WHERE id=$1', [booking.id]))).rows.length, 1)
      assert.equal((await useRole(22, tx => tx.query(
        'SELECT id FROM public.reservations WHERE id=$1', [booking.id]))).rows.length, 0)
      await assert.rejects(rpc(12, 'customer_portal_cancel_reservation', [booking.id, booking.version]))
      await useRole(21, tx => tx.query(
        "UPDATE public.reservations SET status='Seated' WHERE id=$1", [booking.id]))
      await useRole(21, tx => tx.query(
        "UPDATE public.reservations SET status='Completed' WHERE id=$1", [booking.id]))
      const history = await rpc(11, 'customer_portal_reservations')
      assert.equal(history.find((row: any) => row.id === booking.id).status, 'Completed')
      const notifications = await rpc(11, 'customer_portal_notifications')
      assert.ok(notifications.some((row: any) => row.reservation_id === booking.id && row.kind === 'completed'))
      await rpc(11, 'customer_portal_review', [booking.id, 5, 'Synthetic integration review'])
      assert.equal((await rpc(11, 'customer_portal_reservations'))
        .find((row: any) => row.id === booking.id).review.rating, 5)
      assert.equal((await rpc(11, 'customer_portal_loyalty')).enabled, false)
      await assert.rejects(rpc(12, 'customer_portal_review', [booking.id, 5, 'Unauthorized']))
    })

    await t.test('anonymous and customer guest access is denied; staff sees only its venue', async () => {
      await assert.rejects(useRole(null, tx => tx.query('SELECT name FROM public.guests')), /permission denied/)
      assert.deepEqual((await useRole(11, tx => tx.query('SELECT id FROM public.guests'))).rows, [])
      assert.deepEqual((await useRole(21, tx => tx.query('SELECT id FROM public.guests'))).rows, [{ id: 'guest-a' }])
      assert.equal((await useRole(21, tx => tx.query("UPDATE public.guests SET name='Altered' WHERE id='guest-b'"))).affectedRows, 0)
      await assert.rejects(useRole(21, tx => tx.query('TRUNCATE public.guests')), /permission denied/)
    })

    await t.test('staff roster denies anonymous, customer and cross-tenant writes', async () => {
      await assert.rejects(useRole(null, tx => tx.query('SELECT * FROM public.staff')), /permission denied/)
      assert.deepEqual((await useRole(11, tx => tx.query('SELECT id FROM public.staff'))).rows, [])
      assert.deepEqual((await useRole(21, tx => tx.query('SELECT id FROM public.staff'))).rows, [{ id: 'employee-a' }])
      await assert.rejects(useRole(11, tx => tx.query(
        "INSERT INTO public.staff VALUES('forged',$1)", [id(1)])), /row-level security/)
      assert.equal((await useRole(21, tx => tx.query(
        "UPDATE public.staff SET id='forged' WHERE id='employee-b'"))).affectedRows, 0)
      await assert.rejects(useRole(21, tx => tx.query(
        "UPDATE public.staff SET restaurant_id=$1 WHERE id='employee-a'", [id(2)])), /row-level security/)
      await useRole(21, tx => tx.query("INSERT INTO public.staff VALUES('managed',$1)", [id(1)]))
      assert.deepEqual((await useRole(22, tx => tx.query("SELECT id FROM public.staff WHERE id='managed'"))).rows, [])
      await db.exec("DELETE FROM public.staff WHERE id='managed'")
    })

    await t.test('operational policies require staff and preserve manager-only roster writes', async () => {
      await db.query("INSERT INTO auth.users(id) VALUES($1)", [id(32)])
      // A legacy customer with a tenant must still have no operational access.
      await db.query('UPDATE public.profiles SET restaurant_id=$1 WHERE id=$2', [id(1),id(32)])
      const relations = ['staff','menu_items','inventory_items','inventory_movements',
        'purchase_orders','recipes','recipe_ingredients','ai_insights']
      for (const relation of relations) {
        await assert.rejects(useRole(null, tx => tx.query(`SELECT id FROM public.${relation}`)), /permission denied/)
        assert.deepEqual((await useRole(32, tx => tx.query(`SELECT id FROM public.${relation}`))).rows, [])
        const expected = relation === 'staff' ? 'employee-a' : relation === 'inventory_movements' ? id(82) : 'item-a'
        assert.deepEqual((await useRole(21, tx => tx.query(`SELECT id FROM public.${relation}`))).rows, [{ id: expected }])
        await assert.rejects(useRole(21, tx => tx.query(`UPDATE public.${relation} SET restaurant_id=$1 WHERE id=$2`, [id(2),expected])), /row-level security/)
        await assert.rejects(useRole(21, tx => tx.query(`TRUNCATE public.${relation}`)), /permission denied/)
      }
      await db.query("UPDATE public.profiles SET role='staff' WHERE id=$1", [id(32)])
      await assert.rejects(useRole(32, tx => tx.query("INSERT INTO public.staff VALUES('unauthorized',$1)", [id(1)])), /row-level security/)
      await useRole(21, tx => tx.query("INSERT INTO public.staff VALUES('new-employee',$1)", [id(1)]))
      assert.deepEqual((await useRole(22, tx => tx.query("SELECT id FROM public.staff WHERE id='new-employee'"))).rows, [])
      for (const relation of ['profiles','customer_profiles','reservations','tables','restaurants']) {
        await assert.rejects(useRole(21, tx => tx.query(`TRUNCATE public.${relation} CASCADE`)), /permission denied/)
      }
    })

    await t.test('completed reservation covers are scoped to managers and grouped by finished venue day', async () => {
      await run('../supabase/staging/serverai-daily-covers.sql')
      await db.query(`INSERT INTO public.reservations
        (id,restaurant_id,guest_name,party_size,status,starts_at,ends_at)
        VALUES ('covers-before',$1,'Fixture',2,'Completed','2026-01-01T18:29:00Z','2026-01-01T19:29:00Z'),
               ('covers-after',$1,'Fixture',3,'Completed','2026-01-01T18:30:00Z','2026-01-01T19:30:00Z'),
               ('covers-expected',$1,'Fixture',6,'Expected','2026-01-01T19:00:00Z','2026-01-01T20:00:00Z'),
               ('covers-foreign',$2,'Fixture',9,'Completed','2026-01-01T19:00:00Z','2026-01-01T20:00:00Z'),
               ('covers-undated',$1,'Fixture',12,'Completed',NULL,NULL)`, [id(1), id(2)])
      const covers = (actor: number | null, tenant: number, through = '2026-01-03') =>
        useRole(actor, tx => tx.query(`SELECT date::text, value::text
          FROM public.serverai_daily_covers($1,'2026-01-01',$2)`, [id(tenant), through]))
      assert.deepEqual((await covers(21, 1)).rows,
        [{ date: '2026-01-01', value: '2' }, { date: '2026-01-02', value: '3' }])
      assert.deepEqual((await covers(22, 2)).rows, [{ date: '2026-01-02', value: '9' }])
      await assert.rejects(covers(22, 1), /manager membership/)
      await assert.rejects(covers(32, 1), /manager membership/)
      await assert.rejects(covers(11, 1), /manager membership/)
      await assert.rejects(covers(null, 1), /permission denied/)
      await assert.rejects(covers(21, 1, 'infinity'), /completed business days/)
    })

    await t.test('inventory receipts are tenant scoped, idempotent and atomic', async () => {
      await run('../supabase/staging/serverai-inventory-receipts.sql')
      const receive = (user: number | null, tenant: number, item: string, quantity: number | string, request: number) =>
        useRole(user, tx => tx.query('SELECT * FROM public.serverai_receive_inventory($1,$2,$3,$4)',
          [id(tenant), item, quantity, id(request)]))
      await assert.rejects(receive(null, 1, 'item-a', 5, 83), /permission denied/)
      await assert.rejects(receive(11, 1, 'item-a', 5, 83), /Staff membership/)
      await assert.rejects(receive(22, 1, 'item-a', 5, 83), /Staff membership/)
      await assert.rejects(receive(21, 1, 'item-b', 5, 83), /unavailable/)
      await assert.rejects(receive(21, 1, 'item-a', 'NaN', 83), /positive finite/)
      const expected = [{ id: 'item-a', current_stock: '6', min_stock: '5', status: 'In Stock' }]
      assert.deepEqual((await receive(21, 1, 'item-a', 5, 83)).rows, expected)
      assert.deepEqual((await receive(21, 1, 'item-a', 5, 83)).rows, expected)
      await assert.rejects(receive(21, 1, 'item-a', 6, 83), /already used/)
      await db.exec('ALTER TABLE public.inventory_items ADD CHECK (current_stock < 10)')
      await assert.rejects(receive(21, 1, 'item-a', 10, 84), /check constraint/)
      assert.deepEqual((await db.query('SELECT quantity_change FROM public.inventory_movements WHERE id IN ($1,$2) ORDER BY id',
        [id(83), id(84)])).rows, [{ quantity_change: '5' }])
    })

    await t.test('purchase placement preserves stock and receiving credits once with the manager audit', async () => {
      await run('../supabase/staging/serverai-purchase-receiving.sql')
      const place = (item: string, quantity: number) => useRole(21, tx => tx.query<{ id: string }>(`
        INSERT INTO public.purchase_orders (restaurant_id,inventory_item_id,supplier,quantity,total_price,status)
        VALUES ($1,$2,'Fixture supplier',$3,100,'Placed') RETURNING id`, [id(1), item, quantity]))
      const receive = (actor: number, purchase: string) => useRole(actor, tx => tx.query(
        'SELECT current_stock::text FROM public.serverai_receive_purchase($1,$2)', [id(1), purchase]))
      await assert.rejects(place('item-b', 2), /row-level security/)
      const { rows: [{ id: purchase }] } = await place('item-a', 2)
      const pending = () => useRole(21, tx => tx.query('SELECT id FROM public.serverai_pending_purchases($1)', [id(1)]))
      assert.deepEqual((await pending()).rows, [{ id: purchase }])
      assert.deepEqual((await db.query("SELECT current_stock::text FROM public.inventory_items WHERE id='item-a'")).rows,
        [{ current_stock: '6' }])
      await assert.rejects(receive(32, purchase), /manager membership/)
      await assert.rejects(receive(22, purchase), /manager membership/)
      await assert.rejects(receive(21, 'item-a'), /unavailable/)
      const failed = (await place('item-a', 10)).rows[0].id
      await assert.rejects(receive(21, failed), /check constraint/)
      assert.deepEqual((await receive(21, purchase)).rows, [{ current_stock: '8' }])
      assert.deepEqual((await receive(21, purchase)).rows, [{ current_stock: '8' }])
      assert.deepEqual((await pending()).rows, [{ id: failed }])
      assert.deepEqual((await db.query(`
        SELECT r.purchase_order_id, r.received_by, m.quantity_change::text
        FROM haysa_private.purchase_receipts r JOIN public.inventory_movements m ON m.id=r.movement_id
        WHERE m.reason='Purchase order receipt'`)).rows,
        [{ purchase_order_id: purchase, received_by: id(21), quantity_change: '2' }])
    })

    await t.test('physical counts reconcile stock through an immutable, tenant-scoped audit', async () => {
      await run('../supabase/staging/serverai-stock-reconciliation.sql')
      const count = (actor: number | null, tenant: number, item: string, expected: number, quantity: number, request: number) =>
        useRole(actor, tx => tx.query('SELECT current_stock::text FROM public.serverai_reconcile_stock($1,$2,$3,$4,$5,$6)',
          [id(tenant), item, expected, quantity, 'Closing count', id(request)]))
      await assert.rejects(count(null, 1, 'item-a', 8, 4, 86), /permission denied/)
      await assert.rejects(count(32, 1, 'item-a', 8, 4, 86), /manager membership/)
      await assert.rejects(count(22, 1, 'item-a', 8, 4, 86), /manager membership/)
      await assert.rejects(count(21, 1, 'item-b', 8, 4, 86), /unavailable/)
      await assert.rejects(count(21, 1, 'item-a', 7, 4, 86), /Stock changed/)
      await assert.rejects(count(21, 1, 'item-a', 8, 10, 86), /check constraint/)
      await assert.rejects(useRole(21, tx => tx.exec("UPDATE public.inventory_items SET current_stock=0 WHERE id='item-a'")), /permission denied/)
      for (let i = 0; i < 2; i++) {
        assert.deepEqual((await count(21, 1, 'item-a', 8, 4, 86)).rows, [{ current_stock: '4' }])
      }
      await assert.rejects(count(21, 1, 'item-a', 8, 3, 86), /already used/)
      await count(21, 1, 'item-a', 4, 4, 87)
      const audit = (actor: number) => useRole(actor, tx => tx.query(`
        SELECT c.counted_by, c.previous_stock::text, c.counted_stock::text, m.quantity_change::text
        FROM haysa_private.stock_counts c LEFT JOIN public.inventory_movements m ON m.id=c.movement_id
        ORDER BY c.request_id`))
      assert.deepEqual((await audit(21)).rows, [
        { counted_by: id(21), previous_stock: '8', counted_stock: '4', quantity_change: '-4' },
        { counted_by: id(21), previous_stock: '4', counted_stock: '4', quantity_change: null }
      ])
      assert.deepEqual((await audit(22)).rows, [])
      const receipt = await useRole(32, tx => tx.query(
        'SELECT current_stock::text FROM public.serverai_receive_inventory($1,$2,$3,$4)', [id(1), 'item-a', 1, id(88)]))
      assert.deepEqual(receipt.rows, [{ current_stock: '5' }])
    })

    await t.test('partial deliveries preserve remaining quantity and reject duplicate credits', async () => {
      await run('../supabase/staging/serverai-partial-receiving.sql')
      const purchase = (await useRole(21, tx => tx.query<{ id: string }>(
        "INSERT INTO public.purchase_orders (restaurant_id,inventory_item_id,supplier,quantity,total_price,status) VALUES ($1,'item-a','Test',3,30,'Placed') RETURNING id",
        [id(1)]))).rows[0].id
      const deliver = (actor: number, quantity: number, request: number) => useRole(actor, tx => tx.query(
        'SELECT current_stock::text, remaining_quantity::text FROM public.serverai_receive_purchase_delivery($1,$2,$3,$4)',
        [id(1), purchase, quantity, id(request)]))
      await assert.rejects(deliver(22, 1, 901), /manager membership/)
      await assert.rejects(deliver(21, 4, 901), /remaining quantity/)
      const first = [{ current_stock: '6', remaining_quantity: '2' }]
      assert.deepEqual((await deliver(21, 1, 901)).rows, first)
      assert.deepEqual((await deliver(21, 1, 901)).rows, first)
      await assert.rejects(deliver(21, 2, 901), /already used/)
      await assert.rejects(useRole(21, tx => tx.query('SELECT public.serverai_receive_purchase($1,$2)', [id(1), purchase])), /partial deliveries/)
      const pending = () => useRole(21, tx => tx.query(
        'SELECT quantity::text FROM public.serverai_pending_purchases($1) WHERE id=$2', [id(1), purchase]))
      assert.deepEqual((await pending()).rows, [{ quantity: '2' }])
      assert.deepEqual((await deliver(21, 2, 902)).rows, [{ current_stock: '8', remaining_quantity: '0' }])
      assert.deepEqual((await pending()).rows, [])
      await assert.rejects(deliver(21, 1, 903), /remaining quantity/)
    })

    await t.test('order completion consumes recipe stock once and a manager can reverse the recorded amounts', async () => {
      await run('../supabase/staging/serverai-portal-auth-bridge.sql')
      await run('../supabase/staging/serverai-order-consumption.sql')
      await db.exec(`
        UPDATE public.recipes SET menu_item_id='item-a' WHERE id='item-a';
        UPDATE public.recipe_ingredients SET recipe_id='item-a',inventory_item_id='item-a',quantity=0.5,unit='kg' WHERE id='item-a';
        INSERT INTO public.orders(id,restaurant_id,status,items) VALUES
        ('recipe-order','${id(1)}','Ready','[{"menuItemId":"item-a","quantity":3},{"menuItemId":"item-a","quantity":1}]'),
        ('excess-order','${id(1)}','Ready','[{"menuItemId":"item-a","quantity":30}]'),
        ('foreign-menu-order','${id(1)}','Ready','[{"menuItemId":"item-b","quantity":1}]'),
        ('legacy-order','${id(1)}','Ready','[{"name":"A","quantity":1}]');
      `)
      const change = (actor: number, order: string, status: string) => useRole(actor, tx => tx.query(
        'UPDATE public.orders SET status=$1 WHERE id=$2 RETURNING status', [status, order]))
      const stock = async () => (await db.query<{ stock: number }>(
        "SELECT current_stock::float8 AS stock FROM public.inventory_items WHERE id='item-a'")).rows[0].stock
      assert.deepEqual((await change(22, 'recipe-order', 'Served')).rows, [])
      await assert.rejects(change(21, 'foreign-menu-order', 'Served'), /unavailable menu item/)
      await assert.rejects(change(21, 'excess-order', 'Served'), /Insufficient recipe stock/)
      await db.exec("UPDATE public.recipe_ingredients SET unit='g' WHERE id='item-a'")
      await assert.rejects(change(21, 'recipe-order', 'Served'), /invalid quantity, unit, or restaurant/)
      await db.exec("UPDATE public.recipe_ingredients SET unit='kg', inventory_item_id='item-b' WHERE id='item-a'")
      await assert.rejects(change(21, 'recipe-order', 'Served'), /invalid quantity, unit, or restaurant/)
      await db.exec("UPDATE public.recipe_ingredients SET inventory_item_id='item-a' WHERE id='item-a'")
      assert.equal(await stock(), 8)
      await change(32, 'recipe-order', 'Served')
      await change(32, 'recipe-order', 'Served')
      await change(32, 'recipe-order', 'Completed')
      await change(32, 'legacy-order', 'Served')
      assert.equal(await stock(), 6)
      const report = (actor: number) => useRole(actor, tx => tx.query(
        'SELECT current_stock::float8, recipe_usage::float8, last_counted_stock::float8 FROM public.serverai_inventory_reconciliation($1)',
        [id(1)]))
      await assert.rejects(report(22), /manager membership/)
      assert.deepEqual((await report(21)).rows, [{ current_stock: 6, recipe_usage: 2, last_counted_stock: 4 }])
      await assert.rejects(change(32, 'recipe-order', 'Cancelled'), /Manager approval/)
      await db.exec("UPDATE public.recipe_ingredients SET quantity=3 WHERE id='item-a'")
      await change(21, 'recipe-order', 'Cancelled')
      await change(21, 'recipe-order', 'Cancelled')
      await assert.rejects(change(21, 'recipe-order', 'Served'), /cannot be reopened/)
      assert.equal(await stock(), 8)
      assert.deepEqual((await report(21)).rows, [{ current_stock: 8, recipe_usage: 0, last_counted_stock: 4 }])
      assert.deepEqual((await db.query(`
        SELECT reason,quantity_change::float8 AS quantity FROM public.inventory_movements
        WHERE order_id='recipe-order' ORDER BY quantity_change`)).rows, [
        { reason: 'Order recipe consumption', quantity: -2 },
        { reason: 'Order recipe reversal', quantity: 2 }
      ])
    })

    await t.test('attendance validates tenant, staff reference, actor and manager role', async () => {
      const insert = (actor: number, tenant: number, employee: string, marker: number) =>
        useRole(actor, tx => tx.query("INSERT INTO public.staff_attendance VALUES('mark',$1,$2,$3,'Present')", [id(tenant),employee,id(marker)]))
      await assert.rejects(insert(21,1,'employee-b',21), /row-level security/)
      await assert.rejects(insert(21,2,'employee-b',21), /row-level security/)
      await assert.rejects(insert(21,1,'employee-a',22), /row-level security/)
      await assert.rejects(insert(11,1,'employee-a',11), /row-level security/)
      await db.query("UPDATE public.profiles SET role='staff',restaurant_id=$1 WHERE id=$2", [id(1),id(31)])
      await assert.rejects(insert(31,1,'employee-a',31), /row-level security/)
      await assert.rejects(useRole(31, tx => tx.query(
        "INSERT INTO public.staff VALUES('self-provisioned',$1)", [id(1)])), /row-level security/)
      assert.equal((await useRole(31, tx => tx.query(
        "UPDATE public.staff SET id='renamed' WHERE id='employee-a'"))).affectedRows, 0)
      await insert(21,1,'employee-a',21)
      assert.deepEqual((await useRole(22, tx => tx.query('SELECT id FROM public.staff_attendance'))).rows, [])
    })

    await t.test('POS persistence retry keeps the first ticket and preserves kitchen progress', async () => {
      const insert = (items: string) => useRole(21, tx => tx.query(
        "INSERT INTO public.orders(id,restaurant_id,status,items) VALUES ('pos-retry',$1,'Pending',$2) ON CONFLICT (id) DO NOTHING RETURNING id",
        [id(1), items]))
      const first = '[{"menuItemId":"item-a","name":"A","quantity":1,"price":5}]'
      assert.deepEqual((await insert(first)).rows, [{ id: 'pos-retry' }])
      await useRole(21, tx => tx.exec("UPDATE public.orders SET status='Preparing' WHERE id='pos-retry'"))
      assert.deepEqual((await insert('[]')).rows, [])
      const saved = await useRole(21, tx => tx.query("SELECT status,items FROM public.orders WHERE id='pos-retry'"))
      assert.deepEqual(saved.rows, [{ status: 'Preparing', items: JSON.parse(first) }])
    })

    await t.test('order status and kitchen completion survive reload and reject stale writes', async () => {
      const items = [{ name: 'Soup', quantity: 1, price: 10 }]
      const done = completeOrderLine({ status: 'Pending', items }, 0, '2026-11-14T12:00:00Z')
      const write = (actor: number) => useRole(actor, tx => tx.query(
        "UPDATE public.orders SET items=$1 WHERE id='order-a' AND status='Pending' AND items=$2::jsonb",
        [JSON.stringify(done), JSON.stringify(items)]))
      assert.equal((await write(22)).affectedRows, 0)
      assert.equal((await write(21)).affectedRows, 1)
      assert.equal((await write(21)).affectedRows, 0)
      const patch = orderStatusPatch({ status: 'Pending', timeline: { received: '11:58' } }, 'Cancelled', '12:00')!
      await useRole(21, tx => tx.query("UPDATE public.orders SET status=$1,timeline=$2 WHERE id='order-a' AND status='Pending'", [patch.status,JSON.stringify(patch.timeline)]))
      assert.deepEqual((await useRole(21, tx => tx.query("SELECT items,status,timeline FROM public.orders WHERE id='order-a'"))).rows,
        [{ items: done, status: 'Cancelled', timeline: patch.timeline }])
    })

    await t.test('seating rejects wrong tenant, customers, capacity and reservation conflicts; writes commit together', async () => {
      const seat = (actor: number | null, tenant: number, party: string, table: string) =>
        useRole(actor, tx => tx.query('SELECT * FROM public.serverai_seat_waitlist($1,$2,$3)', [id(tenant),party,table]))
      await assert.rejects(seat(null,1,'party-a','synthetic-table-a'), /permission denied/)
      await assert.rejects(seat(11,1,'party-a','synthetic-table-a'), /Staff membership/)
      await assert.rejects(seat(22,1,'party-a','synthetic-table-a'), /Staff membership/)
      await assert.rejects(seat(21,1,'party-a','synthetic-table-b'), /no longer available/)
      await assert.rejects(seat(21,1,'party-large','synthetic-table-a'), /no longer available/)
      await db.query("INSERT INTO public.reservations(id,restaurant_id,guest_name,status,table_no) VALUES('held',$1,'Held','Expected','synthetic-table-a')",[id(1)])
      await assert.rejects(seat(21,1,'party-a','synthetic-table-a'), /conflicts/)
      await db.exec("DELETE FROM public.reservations WHERE id='held'")
      await db.exec("ALTER TABLE public.waitlist_entries ADD CONSTRAINT fixture_second_write_failure CHECK(status <> 'Seated')")
      await assert.rejects(seat(21,1,'party-a','synthetic-table-a'), /fixture_second_write_failure/)
      assert.deepEqual((await db.query("SELECT status,current_guest FROM public.tables WHERE id='synthetic-table-a'")).rows,
        [{ status: 'Vacant', current_guest: null }])
      await db.exec('ALTER TABLE public.waitlist_entries DROP CONSTRAINT fixture_second_write_failure')
      assert.deepEqual((await seat(21,1,'party-a','synthetic-table-a')).rows,
        [{ waitlist_id: 'party-a', table_id: 'synthetic-table-a', guest_name: 'Party A' }])
      await assert.rejects(seat(21,1,'party-a','synthetic-table-a'), /no longer eligible/)
      assert.deepEqual((await db.query("SELECT status FROM public.waitlist_entries WHERE id='party-a'")).rows,[{status:'Seated'}])
      assert.deepEqual((await db.query("SELECT status,current_guest FROM public.tables WHERE id='synthetic-table-a'")).rows,
        [{status:'Occupied',current_guest:'Party A'}])
    })
    await t.test('operational roles cannot change ticket finances or management data', async () => {
      for (const name of ['kitchen-order-access', 'venue-membership', 'operational-authorization']) {
        await run(`../supabase/staging/serverai-${name}.sql`)
      }
      await db.exec("UPDATE public.menu_items SET price=5 WHERE id='item-a'")
      const staff = (sql: string) => useRole(31, tx => tx.query(sql))
      assert.equal((await staff("UPDATE public.menu_items SET price=1 WHERE id='item-a'")).affectedRows, 0)
      assert.deepEqual((await staff('SELECT id FROM public.staff_attendance')).rows, [])
      await assert.rejects(staff(`INSERT INTO public.orders(id,restaurant_id,items,total,payment_status)
        VALUES ('fake-paid','${id(1)}','[]',5,'Paid')`), /unpaid pending/)
      const order = (price: number) => staff(`INSERT INTO public.orders(id,restaurant_id,status,items,total)
        VALUES ('priced-staff','${id(1)}','Pending','[{"menuItemId":"item-a","price":${price},"quantity":1}]',${price})
        ON CONFLICT (id) DO NOTHING`)
      await assert.rejects(order(1), /must match the venue menu/)
      assert.equal((await order(5)).affectedRows, 1)
      await assert.rejects(staff("UPDATE public.orders SET payment_method='cash' WHERE id='priced-staff'"), /cannot change ticket/)
      await assert.rejects(staff("UPDATE public.orders SET total=1 WHERE id='priced-staff'"), /cannot change ticket/)
      await db.exec("UPDATE public.menu_items SET price=7 WHERE id='item-a'")
      assert.equal((await order(5)).affectedRows, 0)
      await db.exec(`INSERT INTO auth.users(id,email,email_confirmed_at)
        VALUES ('${id(58)}','owner-removal@example.invalid',now());
        SELECT haysa_private.grant_venue_owner('${id(58)}','${id(1)}');
        SELECT haysa_private.grant_venue_owner('${id(58)}','${id(2)}');`)
      await assert.rejects(useRole(21, tx => tx.query(`SELECT haysa_private.grant_venue_owner('${id(21)}','${id(1)}')`)), /permission denied/)
      await db.exec(`SELECT haysa_private.revoke_venue_owner('${id(58)}','${id(1)}')`)
      const owner = (sql: string) => useRole(58, tx => tx.query(sql))
      assert.deepEqual((await owner("SELECT id FROM public.orders WHERE id='priced-staff'")).rows, [])
      await assert.rejects(owner(`SELECT public.serverai_switch_owner_venue('${id(1)}')`), /Venue ownership/)
      await db.exec(`SELECT haysa_private.revoke_venue_owner('${id(58)}','${id(2)}')`)
      assert.deepEqual((await owner('SELECT id FROM public.serverai_owner_venues()')).rows, [])
    })
  } finally {
    await db.close()
  }
})

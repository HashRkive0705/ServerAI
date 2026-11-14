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
    await assert.rejects(run(integration), /isolated staging/)
    await db.exec('ROLLBACK')
    await db.exec("SET haysa.environment = 'isolated-staging'")
    await assert.rejects(run(integration), /both reviewed Portal candidates/)
    await db.exec('ROLLBACK')
    await run('./fixtures/202610240001_customer_portal.sql')
    await run('./fixtures/202610250002_customer_auth_provisioning.sql')
    await run(integration)

    await t.test('signup ignores a requested staff role and clients cannot change membership', async () => {
      await db.query("INSERT INTO auth.users(id,raw_user_meta_data) VALUES($1,'{\"role\":\"admin\"}')", [id(31)])
      const { rows } = await db.query('SELECT role,restaurant_id FROM public.profiles WHERE id=$1', [id(31)])
      assert.deepEqual(rows, [{ role: 'customer', restaurant_id: null }])
      await assert.rejects(useRole(11, tx => tx.query("UPDATE public.profiles SET role='admin',restaurant_id=$1 WHERE id=$2", [id(1),id(11)])))
    })

    await t.test('customer booking ownership survives the overlay', async () => {
      await db.query("INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,status) VALUES('owned',$1,$2,'Fixture','Expected')", [id(1),id(11)])
      assert.deepEqual((await useRole(11, tx => tx.query("SELECT id FROM public.reservations"))).rows, [{ id: 'owned' }])
      assert.deepEqual((await useRole(12, tx => tx.query("SELECT id FROM public.reservations"))).rows, [])
      assert.equal((await useRole(12, tx => tx.query("UPDATE public.reservations SET status='Cancelled' WHERE id='owned'"))).affectedRows, 0)
      assert.equal((await useRole(21, tx => tx.query("UPDATE public.reservations SET status='Seated' WHERE id='owned'"))).affectedRows, 1)
      assert.equal((await useRole(21, tx => tx.query("UPDATE public.reservations SET status='Completed' WHERE id='owned'"))).affectedRows, 1)
    })

    await t.test('anonymous and customer guest access is denied; staff sees only its venue', async () => {
      await assert.rejects(useRole(null, tx => tx.query('SELECT name FROM public.guests')), /permission denied/)
      assert.deepEqual((await useRole(11, tx => tx.query('SELECT id FROM public.guests'))).rows, [])
      assert.deepEqual((await useRole(21, tx => tx.query('SELECT id FROM public.guests'))).rows, [{ id: 'guest-a' }])
      assert.equal((await useRole(21, tx => tx.query("UPDATE public.guests SET name='Altered' WHERE id='guest-b'"))).affectedRows, 0)
      await assert.rejects(useRole(21, tx => tx.query('TRUNCATE public.guests')), /permission denied/)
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
      await insert(21,1,'employee-a',21)
      assert.deepEqual((await useRole(22, tx => tx.query('SELECT id FROM public.staff_attendance'))).rows, [])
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
  } finally {
    await db.close()
  }
})

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('catalog acceptance detects anonymous column grants and inherited administration without changing state', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE TABLE public.orders(id text);
      ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
      GRANT SELECT(id) ON public.orders TO anon;
    `)
    const sql = await readFile(new URL('../supabase/staging/security-acceptance.readonly.sql', import.meta.url), 'utf8')
    const inspect = async () => {
      const results = await db.exec(sql)
      return results.flatMap(result => result.rows as { issue: string; object_name: string; detail: string }[])
    }
    assert.ok((await inspect()).some(row => row.issue === 'anonymous_privilege'))
    assert.equal((await db.query<{ allowed: boolean }>(
      "SELECT has_column_privilege('anon','public.orders','id','SELECT') AS allowed")).rows[0].allowed, true)
    await db.exec('REVOKE SELECT(id) ON public.orders FROM anon')
    assert.deepEqual(await inspect(), [])
    await db.exec(`CREATE SCHEMA haysa_private;
      CREATE TABLE haysa_private.loyalty_point_reversals(id text);
      ALTER TABLE haysa_private.loyalty_point_reversals ENABLE ROW LEVEL SECURITY;
      GRANT SELECT(id) ON haysa_private.loyalty_point_reversals TO authenticated;`)
    assert.ok((await inspect()).some(row => row.issue === 'private_browser_privilege'))
    await db.exec('REVOKE SELECT(id) ON haysa_private.loyalty_point_reversals FROM authenticated')
    assert.deepEqual(await inspect(), [])
    await db.exec('CREATE ROLE inherited_admin NOLOGIN; GRANT inherited_admin TO authenticated; GRANT TRUNCATE ON public.orders TO inherited_admin')
    assert.ok((await inspect()).some(row => row.issue === 'browser_administration'))
    await db.exec('REVOKE TRUNCATE ON public.orders FROM inherited_admin; ALTER TABLE public.orders DISABLE ROW LEVEL SECURITY')
    assert.ok((await inspect()).some(row => row.issue === 'rls_disabled'))
    assert.equal((await db.query<{ value: string }>(
      "SELECT current_setting('transaction_read_only') AS value")).rows[0].value, 'off')
  } finally {
    await db.close()
  }
})

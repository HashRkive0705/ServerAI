import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
export async function verifyAnonymousArrivals({admin,holder,competitor,withActor,waitForCompetitor}) {
  await admin.query(await readFile(new URL('../supabase/staging/serverai-anonymous-arrivals.sql',import.meta.url),'utf8'))
  const uid = n => '00000000-0000-0000-0000-'+String(n).padStart(12,'0')
  const venue=uid(197)
  const scalar=async sql=>Object.values((await admin.query(sql)).rows[0])[0]
  await admin.query(`INSERT INTO public.tables(id,restaurant_id,table_number,capacity) VALUES
    ('anonymous-a','${venue}','301',4),('anonymous-small','${venue}','302',2),('anonymous-c','${venue}','303',4)`)
  const start=(request,table='anonymous-a',size=4)=>`SELECT public.serverai_start_anonymous_visit('${venue}','${table}',${size},'${uid(request)}') AS visit`
  await holder.query(`BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='${uid(198)}'`)
  const original=(await holder.query(start(89001))).rows[0].visit
  await competitor.query(`BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='${uid(196)}'`)
  const competing=competitor.query(start(89002)).then(result=>({result}),error=>({error}))
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  const second=await competing
  if(second.error) throw second.error
  assert.equal(second.result.rows[0].visit.id,original.id)
  await competitor.query('COMMIT')
  assert.equal(original.guest_name,'Walk-in party')
  assert.equal(original.party_size,4)
  assert.equal(await scalar(`SELECT waitlist_id IS NULL FROM haysa_private.walkin_visits WHERE id='${original.id}'`),true)
  assert.equal(await scalar(`SELECT count(*) FROM haysa_private.walkin_start_requests WHERE visit_id='${original.id}'`),'2')
  await assert.rejects(withActor(198,start(89001,'anonymous-a',2)),{code:'22023'})
  for(const actor of [11,22,195]) await assert.rejects(withActor(actor,start(89003)),{code:'42501'})
  for(const table of ['walkin_visits','walkin_start_requests']) {
    await assert.rejects(withActor(198,`SELECT * FROM haysa_private.${table}`),{code:'42501'})
    assert.equal(await scalar(`SELECT has_table_privilege('anon','haysa_private.${table}','SELECT')`),false)
  }
  await admin.query(`INSERT INTO public.tables(id,restaurant_id,table_number,capacity,status,current_guest)
    VALUES ('anonymous-legacy','${venue}','304',4,'Occupied','Legacy party')`)
  await assert.rejects(withActor(198,start(89006,'anonymous-legacy',2)),{code:'23P01'})
  await assert.rejects(withActor(198,`INSERT INTO public.orders(id,restaurant_id,status,total,items,table_no)
    VALUES('anonymous-unlinked','${venue}','Pending',95,'[{"menuItemId":"lifecycle-menu","name":"Lifecycle soup","quantity":1,"price":95}]','301')`),{code:'22023'})
  const audit=await admin.query(await readFile(new URL('../supabase/staging/security-acceptance.readonly.sql',import.meta.url),'utf8'))
  assert.equal(audit.flatMap(result=>result.rows??[]).length,0)
  await admin.query('GRANT SELECT ON haysa_private.walkin_start_requests TO anon')
  const unsafe=await admin.query(await readFile(new URL('../supabase/staging/security-acceptance.readonly.sql',import.meta.url),'utf8'))
  assert.ok(unsafe.flatMap(result=>result.rows??[]).some(row=>row.issue==='anonymous_privilege'&&row.object_name.endsWith('walkin_start_requests')))
  await admin.query('REVOKE SELECT ON haysa_private.walkin_start_requests FROM anon')
  const formerRole=await scalar(`SELECT role FROM public.profiles WHERE id='${uid(198)}'`)
  await admin.query(`UPDATE public.profiles SET role='kitchen' WHERE id='${uid(198)}'`)
  await assert.rejects(withActor(198,start(89001)),{code:'42501'})
  await admin.query('UPDATE public.profiles SET role=$1 WHERE id=$2',[formerRole,uid(198)])
  assert.equal(await scalar("SELECT has_function_privilege('anon','public.serverai_start_anonymous_visit(uuid,text,integer,uuid)','EXECUTE')"),false)
  const change=(revision,action,table=null)=>`SELECT public.serverai_change_walkin_visit('${venue}','${original.id}','${revision}','${action}',${table?"'"+table+"'":'NULL'}) AS changed`
  const order=(name,table,label)=>`INSERT INTO public.orders(id,restaurant_id,status,total,items,table_no,customer_name,walkin_visit_id,visit_table_id)
    VALUES('${name}','${venue}','Pending',95,'[{"menuItemId":"lifecycle-menu","name":"Lifecycle soup","quantity":1,"price":95}]',
    '${label}','Untrusted identity','${original.id}','${table}') ON CONFLICT(id) DO NOTHING RETURNING id`
  const loyalty=await scalar('SELECT count(*) FROM public.customer_loyalty_ledger')
  assert.equal((await withActor(198,order('anonymous-order-a','anonymous-a','301'))).rowCount,1)
  assert.equal(await scalar("SELECT customer_name FROM public.orders WHERE id='anonymous-order-a'"),'Walk-in party')
  assert.equal((await withActor(198,change(original.revision,'completed'))).rows[0].changed,false)
  assert.equal((await withActor(198,change(original.revision,'move','anonymous-small'))).rows[0].changed,false)
  assert.equal((await withActor(196,change(original.revision,'move','anonymous-c'))).rows[0].changed,true)
  const moved=(await withActor(196,start(89002))).rows[0].visit
  assert.equal(moved.id,original.id)
  assert.equal(moved.table_id,'anonymous-c')
  assert.equal((await withActor(198,start(89001))).rows[0].visit.id,original.id)
  const later=(await withActor(198,start(89004))).rows[0].visit
  assert.notEqual(later.id,original.id)
  // An old request must never claim the new party now occupying its original table.
  assert.equal((await withActor(198,start(89001))).rows[0].visit.table_id,'anonymous-c')
  await assert.rejects(withActor(198,order('anonymous-stale','anonymous-a','301')),{code:'22023'})
  assert.equal((await withActor(198,order('anonymous-order-a','anonymous-a','301'))).rowCount,0)
  assert.equal((await withActor(196,order('anonymous-order-b','anonymous-c','303'))).rowCount,1)
  await assert.rejects(withActor(196,"UPDATE public.orders SET walkin_visit_id=NULL WHERE id='anonymous-order-b'"),{code:'42501'})
  await withActor(198,"UPDATE public.orders SET status='Served' WHERE id IN ('anonymous-order-a','anonymous-order-b')")
  assert.equal((await withActor(196,change(moved.revision,'cancelled'))).rows[0].changed,false)
  assert.equal((await withActor(196,change(moved.revision,'completed'))).rows[0].changed,true)
  assert.equal((await withActor(198,change(moved.revision,'completed'))).rows[0].changed,true)
  assert.equal((await withActor(198,start(89001))).rows[0].visit.status,'completed')
  assert.equal(await scalar('SELECT count(*) FROM public.customer_loyalty_ledger'),loyalty)
  await assert.rejects(withActor(198,order('anonymous-closed','anonymous-c','303')),{code:'22023'})
  await holder.query(`BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='${uid(198)}'`)
  await holder.query(start(89005,'anonymous-c',2))
  await holder.query('ROLLBACK')
  const retried=(await withActor(198,start(89005,'anonymous-c',2))).rows[0].visit
  assert.equal(await scalar(`SELECT count(*) FROM haysa_private.walkin_start_requests WHERE request_id='${uid(89005)}'`),'1')
  assert.equal((await withActor(198,`SELECT public.serverai_change_walkin_visit('${venue}','${retried.id}','${retried.revision}','cancelled',NULL) AS changed`)).rows[0].changed,true)
  assert.equal(await scalar('SELECT count(*) FROM public.customer_loyalty_ledger'),loyalty)
  console.log('Native anonymous arrivals: concurrent terminals, aliases after table reuse, capacity, linked orders, closure, rollback recovery and privacy passed')
}

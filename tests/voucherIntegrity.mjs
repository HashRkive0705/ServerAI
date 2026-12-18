import assert from 'node:assert/strict'
import { Client } from 'pg'

export async function verifyVoucherIntegrity({ admin, holder, competitor, withActor, waitForCompetitor }) {
  const id = number => '00000000-0000-0000-0000-' + String(number).padStart(12, '0')
  const customer = 88001
  const otherCustomer = 88002
  const actor = who => "SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='" + id(who) + "';"
  const scalar = async sql => Object.values((await admin.query(sql)).rows[0])[0]
  const issue = (offer, request) => "SELECT public.customer_portal_issue_voucher('" + offer + "','" + id(request) + "') AS code"
  const honor = (code, venue = 1) => "SELECT public.serverai_honor_voucher('" + id(venue) + "','" + code + "') AS state"
  const refund = code => "SELECT public.customer_portal_refund_voucher('" + code + "') AS state"
  const spendable = async () => (await withActor(customer, 'SELECT public.customer_portal_vouchers() AS wallet')).rows[0].wallet.spendable
  const offer = async points => {
    const created = (await withActor(21, "SELECT public.serverai_draft_loyalty_offer('" + id(1) +
      "','Synthetic integrity offer'," + points + ",now()+interval '1 day',true) AS id")).rows[0].id
    await withActor(56, "SELECT public.serverai_decide_loyalty_offer('" + id(1) + "','" + created + "','approved')")
    return created
  }

  await admin.query(`
    INSERT INTO auth.users(id,phone,phone_confirmed_at) VALUES
      ('${id(customer)}','+15550088001',now()), ('${id(otherCustomer)}','+15550088002',now());
    INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,status) VALUES
      ('voucher-integrity-credit','${id(1)}','${id(customer)}','Synthetic credit','Completed'),
      ('voucher-integrity-cancelled','${id(1)}','${id(otherCustomer)}','Synthetic cancelled','Cancelled');
    INSERT INTO public.customer_loyalty_ledger(customer_id,reservation_id,points)
      VALUES ('${id(customer)}','voucher-integrity-credit',100)
      ON CONFLICT(reservation_id) DO UPDATE SET points=100;
  `)
  assert.equal(await scalar("SELECT count(*) FROM public.customer_loyalty_ledger WHERE reservation_id='voucher-integrity-cancelled'"), '0')
  const firstOffer = await offer(20)
  await assert.rejects(withActor(otherCustomer, issue(firstOffer, 88100)), /Insufficient points/)
  const cancelledWallet = (await withActor(otherCustomer, 'SELECT public.customer_portal_vouchers() AS wallet')).rows[0].wallet
  assert.equal(cancelledWallet.spendable, 0)
  assert.deepEqual(cancelledWallet.vouchers, [])

  // Two requests for the same customer's same offer must return one voucher.
  await holder.query('BEGIN; ' + actor(customer))
  const firstCode = (await holder.query(issue(firstOffer, 88101))).rows[0].code
  const sameOffer = competitor.query('BEGIN; ' + actor(customer) + issue(firstOffer, 88102) + '; COMMIT')
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  const sameResults = await sameOffer
  assert.equal(sameResults.flatMap(result => result.rows).find(row => row.code)?.code, firstCode)
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.loyalty_vouchers WHERE customer_id='" + id(customer) + "'"), '1')
  assert.equal(await spendable(), 80)
  assert.equal((await withActor(customer, issue(firstOffer, 88101))).rows[0].code, firstCode)

  // Distinct offers compete for one balance, preventing two overdrawing debits.
  const expensiveA = await offer(50)
  const expensiveB = await offer(50)
  await assert.rejects(withActor(customer, issue(expensiveA, 88101)), /request already used/)
  await holder.query('BEGIN; ' + actor(customer) + issue(expensiveA, 88103))
  const overspend = competitor.query('BEGIN; ' + actor(customer) + issue(expensiveB, 88104) + '; COMMIT')
    .then(() => null, error => error)
  await waitForCompetitor('advisory')
  await holder.query('COMMIT')
  assert.match((await overspend)?.message ?? '', /Insufficient points/)
  await competitor.query('ROLLBACK')
  assert.equal(await spendable(), 30)
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.loyalty_vouchers WHERE customer_id='" + id(customer) + "'"), '2')

  // A refund committed first prevents honor, including another terminal's retry.
  await holder.query('BEGIN; ' + actor(customer) + refund(firstCode))
  const refundedHonor = competitor.query('BEGIN; ' + actor(21) + honor(firstCode) + '; COMMIT')
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  assert.equal((await refundedHonor).flatMap(result => result.rows).find(row => row.state)?.state, 'refunded')
  assert.equal(await spendable(), 50)
  assert.equal((await withActor(customer, refund(firstCode))).rows[0].state, 'already_refunded')

  // Honor committed first prevents refund. A second manager does not honor twice.
  const useOffer = await offer(10)
  const useCode = (await withActor(customer, issue(useOffer, 88105))).rows[0].code
  await assert.rejects(withActor(22, honor(useCode, 2)), /Voucher unavailable/)
  await assert.rejects(withActor(otherCustomer, honor(useCode)), /manager membership/)
  await assert.rejects(withActor(otherCustomer, refund(useCode)), /Voucher unavailable/)
  await holder.query('BEGIN; ' + actor(21) + honor(useCode))
  const deniedRefund = competitor.query('BEGIN; ' + actor(customer) + refund(useCode) + '; COMMIT')
    .then(() => null, error => error)
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  assert.match((await deniedRefund)?.message ?? '', /not eligible/)
  await competitor.query('ROLLBACK')
  assert.equal((await withActor(21, honor(useCode))).rows[0].state, 'already_used')
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.loyalty_point_reversals WHERE voucher_id='" + useCode + "'"), '0')

  const concurrentOffer = await offer(5)
  const concurrentCode = (await withActor(customer, issue(concurrentOffer, 88106))).rows[0].code
  await holder.query('BEGIN; ' + actor(21) + honor(concurrentCode))
  const secondHonor = competitor.query('BEGIN; ' + actor(21) + honor(concurrentCode) + '; COMMIT')
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  assert.equal((await secondHonor).flatMap(result => result.rows).find(row => row.state)?.state, 'already_used')

  const refundOffer = await offer(5)
  const refundCode = (await withActor(customer, issue(refundOffer, 88107))).rows[0].code
  const beforeRefund = await spendable()
  await holder.query('BEGIN; ' + actor(customer) + refund(refundCode))
  const waitingRefund = competitor.query('BEGIN; ' + actor(customer) + refund(refundCode) + '; COMMIT')
  await waitForCompetitor('advisory')
  await holder.query('ROLLBACK')
  assert.equal((await waitingRefund).flatMap(result => result.rows).find(row => row.state)?.state, 'refunded')
  assert.equal(await spendable(), beforeRefund + 5)
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.loyalty_point_reversals WHERE voucher_id='" + refundCode + "'"), '1')

  // Terminating an actual uncommitted connection must roll back issuance.
  const lostOffer = await offer(5)
  const beforeLoss = await spendable()
  const lost = new Client({
    host: '127.0.0.1', port: admin.connectionParameters.port, user: 'postgres',
    database: 'haysa_native_test', connectionTimeoutMillis: 5000,
  })
  lost.on('error', () => {})
  try {
    await lost.connect()
    await lost.query('BEGIN; ' + actor(customer))
    const uncommitted = (await lost.query(issue(lostOffer, 88108))).rows[0].code
    const pid = (await lost.query('SELECT pg_backend_pid() AS pid')).rows[0].pid
    assert.equal((await admin.query('SELECT pg_terminate_backend($1) AS stopped', [pid])).rows[0].stopped, true)
    const recovered = (await withActor(customer, issue(lostOffer, 88108))).rows[0].code
    assert.notEqual(recovered, uncommitted)
    assert.equal(await scalar("SELECT count(*) FROM haysa_private.loyalty_vouchers WHERE id='" + uncommitted + "'"), '0')
    assert.equal(await spendable(), beforeLoss - 5)
    assert.equal((await withActor(customer, issue(lostOffer, 88108))).rows[0].code, recovered)
  } finally {
    await lost.end()
  }
  assert.equal(await scalar("SELECT count(*) FROM public.customer_loyalty_ledger WHERE reservation_id='voucher-integrity-credit'"), '1')
  assert.equal(await scalar("SELECT count(*) FROM haysa_private.loyalty_point_reversals r JOIN haysa_private.loyalty_vouchers v ON v.id=r.voucher_id WHERE v.customer_id='" + id(customer) + "'"), '2')
  // Two staff terminals completing one visit must mint one ledger award.
  const balanceBeforeVisit = await spendable()
  await admin.query("INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,status) VALUES('voucher-integrity-complete','" +
    id(1) + "','" + id(customer) + "','Synthetic concurrent completion','Seated')")
  const completeVisit = "UPDATE public.reservations SET status='Completed' WHERE id='voucher-integrity-complete'"
  await holder.query('BEGIN; ' + actor(21) + completeVisit)
  const secondCompletion = competitor.query('BEGIN; ' + actor(21) + completeVisit + '; COMMIT')
  await waitForCompetitor('transactionid')
  await holder.query('COMMIT')
  await secondCompletion
  assert.equal(await scalar("SELECT count(*) FROM public.customer_loyalty_ledger WHERE reservation_id='voucher-integrity-complete'"), '1')
  const awarded = Number(await scalar("SELECT points FROM public.customer_loyalty_ledger WHERE reservation_id='voucher-integrity-complete'"))
  assert.ok(awarded > 0)
  assert.equal(await spendable(), balanceBeforeVisit + awarded)
  console.log('Native voucher integrity passed concurrent issue, overspend, honor/refund races, cancellation, disconnected issuance and concurrent visit completion.')
}

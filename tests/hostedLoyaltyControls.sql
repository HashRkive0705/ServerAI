-- Verified staging operator only. Synthetic disabled Auth users are rolled back.
BEGIN;
DO $test$
DECLARE venue uuid:=gen_random_uuid(); other_venue uuid:=gen_random_uuid();
  manager_id uuid:=gen_random_uuid(); foreign_manager uuid:=gen_random_uuid(); customer uuid:=gen_random_uuid();
  other_customer uuid:=gen_random_uuid(); offer uuid;
  booking text:=gen_random_uuid()::text; request uuid:=gen_random_uuid(); code uuid; summary jsonb;
  phone_one text; phone_two text; owner_id uuid:=gen_random_uuid();
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  SELECT jsonb_agg(candidate ORDER BY candidate) INTO summary
    FROM (SELECT '120255501'||lpad(n::text,2,'0') AS candidate FROM generate_series(0,99) n
      WHERE NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.phone IN ('120255501'||lpad(n::text,2,'0'),'+120255501'||lpad(n::text,2,'0')))
      ORDER BY n LIMIT 2) free;
  phone_one:=summary->>0; phone_two:=summary->>1;
  IF phone_one IS NULL OR phone_two IS NULL THEN RAISE EXCEPTION 'Synthetic phone fixtures unavailable'; END IF;
  INSERT INTO public.restaurants(id,name) VALUES(venue,'Synthetic Voucher A'),(other_venue,'Synthetic Voucher B');
  INSERT INTO auth.users(id,email,email_confirmed_at,banned_until) VALUES
    (manager_id,'voucher-'||manager_id||'@example.invalid',now(),'infinity'),
    (foreign_manager,'voucher-'||foreign_manager||'@example.invalid',now(),'infinity');
  INSERT INTO auth.users(id,phone,phone_confirmed_at,banned_until) VALUES
    (customer,phone_one,now(),'infinity'),(other_customer,phone_two,now(),'infinity');
  PERFORM haysa_private.enroll_staff(manager_id,venue,'manager');
  PERFORM haysa_private.enroll_staff(foreign_manager,other_venue,'manager');
  UPDATE haysa_private.loyalty_policy SET enabled=true WHERE singleton;
  INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,time,table_no,phone,party_size,status)
    VALUES(booking,venue,customer,'Synthetic visitor','12:00','Fixture',phone_one,2,'Completed');
  INSERT INTO public.customer_loyalty_ledger(customer_id,reservation_id,points) VALUES(customer,booking,70)
    ON CONFLICT(reservation_id) DO UPDATE SET points=70;
  INSERT INTO auth.users(id,email,email_confirmed_at,banned_until)
    VALUES(owner_id,'voucher-owner-'||owner_id||'@example.invalid',now(),'infinity');
  PERFORM haysa_private.grant_venue_owner(owner_id,venue);
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  offer:=public.serverai_draft_loyalty_offer(venue,'Synthetic refundable offer',50,now()+interval '1 day',true);
  BEGIN
    PERFORM public.serverai_decide_loyalty_offer(venue,offer,'approved');
    RAISE EXCEPTION 'Manager approved an offer';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',customer::text,true);
  BEGIN
    PERFORM public.customer_portal_issue_voucher(offer,request);
    RAISE EXCEPTION 'Draft offer issued';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM public.serverai_decide_loyalty_offer(venue,offer,'approved');
  PERFORM set_config('request.jwt.claim.sub',customer::text,true);
  code:=public.customer_portal_issue_voucher(offer,request);
  IF (public.customer_portal_vouchers()->>'spendable')::integer IS DISTINCT FROM 20 THEN
    RAISE EXCEPTION 'Voucher debit missing';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',other_customer::text,true);
  BEGIN
    PERFORM public.customer_portal_refund_voucher(code);
    RAISE EXCEPTION 'Foreign customer refunded a voucher';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',customer::text,true);
  IF public.customer_portal_refund_voucher(code) IS DISTINCT FROM 'refunded'
     OR public.customer_portal_refund_voucher(code) IS DISTINCT FROM 'already_refunded' THEN
    RAISE EXCEPTION 'Refund retry did not return the original outcome';
  END IF;
  summary:=public.customer_portal_vouchers();
  IF (summary->>'spendable')::integer IS DISTINCT FROM 70 OR summary->'vouchers'->0->>'refundedAt' IS NULL THEN
    RAISE EXCEPTION 'Wallet reversal is missing';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  IF public.serverai_honor_voucher(venue,code) IS DISTINCT FROM 'refunded' THEN
    RAISE EXCEPTION 'Refunded voucher can be honored';
  END IF;
  summary:=public.serverai_loyalty_reconciliation(venue)->'summary';
  IF (summary->>'issued')::integer IS DISTINCT FROM 1 OR (summary->>'refunded')::integer IS DISTINCT FROM 1
    OR (summary->>'grossPoints')::integer IS DISTINCT FROM 50 OR (summary->>'netPoints')::integer IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'Reconciliation totals disagree';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',foreign_manager::text,true);
  BEGIN
    PERFORM public.serverai_loyalty_reconciliation(venue);
    RAISE EXCEPTION 'Foreign manager read the reconciliation';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_loyalty_controls;

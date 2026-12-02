-- Runs only on verified staging. No supplier endpoint is called.
BEGIN;
DO $test$
DECLARE
  venue uuid:=gen_random_uuid(); foreign_venue uuid:=gen_random_uuid(); manager_id uuid:=gen_random_uuid();
  foreign_manager uuid:=gen_random_uuid(); ingredient text:=gen_random_uuid()::text; purchase text;
  dispatch uuid; stale_dispatch uuid; stale_purchase text; job jsonb; retry jsonb; result jsonb;
  next_date date:=(statement_timestamp() AT TIME ZONE 'UTC')::date+1;
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  IF has_function_privilege('authenticated','haysa_private.claim_supplier_dispatch(uuid,text)','EXECUTE')
     OR has_function_privilege('anon','public.serverai_queue_supplier_dispatch(uuid,text)','EXECUTE')
     OR has_table_privilege('haysa_supplier_worker','haysa_private.supplier_dispatch','SELECT') THEN
    RAISE EXCEPTION 'Unexpected supplier privileges';
  END IF;
  INSERT INTO public.restaurants(id,name,attendance_timezone)
    VALUES(venue,'Synthetic Supplier Dispatch A','UTC'),(foreign_venue,'Synthetic Supplier Dispatch B','UTC');
  INSERT INTO auth.users(id,email,email_confirmed_at,banned_until)
    SELECT i,'supplier-dispatch-'||i::text||'@example.invalid',now(),'infinity'
    FROM unnest(ARRAY[manager_id,foreign_manager]) AS fixture(i);
  PERFORM haysa_private.enroll_staff(manager_id,venue,'manager');
  PERFORM haysa_private.enroll_staff(foreign_manager,foreign_venue,'manager');
  INSERT INTO public.inventory_items(id,restaurant_id,name,category,current_stock,min_stock,price_per_unit,status,unit)
    VALUES(ingredient,venue,'Synthetic ingredient','Fresh Produce',2,1,1,'In Stock','kg');
  INSERT INTO haysa_private.supplier_worker_routes VALUES(session_user,venue,'Synthetic supplier');

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  PERFORM public.serverai_save_supplier_terms(venue,ingredient,'Synthetic supplier',1,1,1,20,NULL,NULL);
  IF (public.serverai_purchase_recommendation(venue,ingredient)->>'unknown_expiry_stock')::numeric IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Untracked stock was not disclosed';
  END IF;
  INSERT INTO public.purchase_orders(restaurant_id,inventory_item_id,supplier,quantity,total_price,status,expected_delivery_on)
    VALUES(venue,ingredient,'Synthetic supplier',1.005,20,'Placed',next_date) RETURNING id::text INTO purchase;
  dispatch:=public.serverai_queue_supplier_dispatch(venue,purchase);
  IF public.serverai_queue_supplier_dispatch(venue,purchase) IS DISTINCT FROM dispatch THEN
    RAISE EXCEPTION 'Dispatch queue retry duplicated an order';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',foreign_manager::text,true);
  BEGIN
    PERFORM public.serverai_supplier_dispatch_status(venue,purchase);
    RAISE EXCEPTION 'Foreign manager read dispatch';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub','',true);

  BEGIN
    PERFORM haysa_private.claim_supplier_dispatch(foreign_venue,'Synthetic supplier');
    RAISE EXCEPTION 'Unbound worker route allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  job:=haysa_private.claim_supplier_dispatch(venue,'Synthetic supplier');
  IF job->>'id' IS DISTINCT FROM dispatch::text OR job->'purchase'->>'quantity' IS DISTINCT FROM '1.005'
     OR job->>'canSend' IS DISTINCT FROM 'true' OR haysa_private.claim_supplier_dispatch(venue,'Synthetic supplier') IS NOT NULL THEN
    RAISE EXCEPTION 'Incorrect supplier lease';
  END IF;
  IF NOT haysa_private.finish_supplier_dispatch(dispatch,(job->>'lease')::uuid,'uncertain',NULL) THEN
    RAISE EXCEPTION 'Could not persist uncertain outcome';
  END IF;
  UPDATE haysa_private.supplier_dispatch SET next_attempt_at=clock_timestamp() WHERE id=dispatch;
  retry:=haysa_private.claim_supplier_dispatch(venue,'Synthetic supplier');
  IF retry->>'reconcile' IS DISTINCT FROM 'true' OR retry->>'id' IS DISTINCT FROM dispatch::text
     OR haysa_private.finish_supplier_dispatch(dispatch,(job->>'lease')::uuid,'acknowledged','stale') THEN
    RAISE EXCEPTION 'Retry lost its key or stale lease was accepted';
  END IF;
  IF NOT haysa_private.finish_supplier_dispatch(dispatch,(retry->>'lease')::uuid,'acknowledged','mock-reference') THEN
    RAISE EXCEPTION 'Could not persist mock acknowledgment';
  END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  result:=public.serverai_supplier_dispatch_status(venue,purchase);
  IF result->>'state' IS DISTINCT FROM 'acknowledged' OR result->>'reference' IS DISTINCT FROM 'mock-reference'
     OR (SELECT current_stock FROM public.inventory_items WHERE id=ingredient) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Dispatch changed stock or failed to expose mock acknowledgment';
  END IF;
  INSERT INTO public.purchase_orders(restaurant_id,inventory_item_id,supplier,quantity,total_price,status,expected_delivery_on)
    VALUES(venue,ingredient,'Synthetic supplier',1,20,'Placed',next_date) RETURNING id::text INTO stale_purchase;
  stale_dispatch:=public.serverai_queue_supplier_dispatch(venue,stale_purchase);
  PERFORM public.serverai_confirm_purchase_delivery_date(venue,stale_purchase,next_date+1);
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub','',true);
  job:=haysa_private.claim_supplier_dispatch(venue,'Synthetic supplier');
  IF job->>'id' IS DISTINCT FROM stale_dispatch::text OR job->>'canSend' IS DISTINCT FROM 'false'
     OR NOT haysa_private.finish_supplier_dispatch(stale_dispatch,(job->>'lease')::uuid,'attention',NULL) THEN
    RAISE EXCEPTION 'Stale queued snapshot was eligible to send';
  END IF;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_supplier_dispatch;

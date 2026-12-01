-- Run as the staging operator. The guard and rollback keep fixtures isolated.
BEGIN;
DO $test$
DECLARE
  venue uuid := gen_random_uuid(); other_venue uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid(); other_manager uuid := gen_random_uuid(); staff_id uuid := gen_random_uuid();
  ingredient text := gen_random_uuid()::text; ticket text; movement uuid;
  arrival date := (statement_timestamp() AT TIME ZONE 'UTC')::date+1;
  first_quote jsonb; quote jsonb; request_id uuid := gen_random_uuid(); receipt_id uuid := gen_random_uuid();
  inbound_id text; placed_id text; balance numeric; remaining numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa')
     OR current_database()<>'postgres' THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  IF has_function_privilege('anon','public.serverai_purchase_recommendation(uuid,text)','EXECUTE')
     OR has_column_privilege('authenticated','public.purchase_orders','status','UPDATE') THEN
    RAISE EXCEPTION 'Unexpected purchase privileges';
  END IF;
  INSERT INTO public.restaurants(id,name,attendance_timezone)
    VALUES (venue,'Synthetic Purchase Plan A','UTC'),(other_venue,'Synthetic Purchase Plan B','UTC');
  INSERT INTO auth.users(id,email,email_confirmed_at,banned_until)
    SELECT i,'purchase-plan-'||i::text||'@example.invalid',now(),'infinity'
    FROM unnest(ARRAY[manager_id,other_manager,staff_id]) AS fixture(i);
  PERFORM haysa_private.enroll_staff(manager_id,venue,'manager');
  PERFORM haysa_private.enroll_staff(other_manager,other_venue,'manager');
  PERFORM haysa_private.enroll_staff(staff_id,venue,'staff');
  INSERT INTO public.inventory_items(id,restaurant_id,name,category,current_stock,min_stock,price_per_unit,status,unit)
    VALUES(ingredient,venue,'Synthetic ingredient','Fresh Produce',2,4,1,'Low Stock','kg');
  FOR week IN 1..8 LOOP
    ticket := gen_random_uuid()::text;
    INSERT INTO public.orders(id,restaurant_id,customer_name,table_no,total,time,status)
      VALUES(ticket,venue,'Synthetic','Fixture',10,'12:00','Pending');
    INSERT INTO public.inventory_movements(restaurant_id,inventory_item_id,order_id,quantity_change,reason,created_at)
      VALUES(venue,ingredient,ticket,-10,'Order recipe consumption',
        ((arrival-7*week)::timestamp+interval '12 hours') AT TIME ZONE 'UTC') RETURNING id INTO movement;
    INSERT INTO haysa_private.order_consumption(order_id,restaurant_id,inventory_item_id,consumed_movement_id)
      VALUES(ticket,venue,ingredient,movement);
  END LOOP;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  IF public.serverai_purchase_recommendation(venue,ingredient)->>'status' IS DISTINCT FROM 'missing_supplier' THEN
    RAISE EXCEPTION 'Missing supplier terms produced a recommendation';
  END IF;
  PERFORM public.serverai_save_supplier_terms(venue,ingredient,'Synthetic supplier',2,5,9,25,NULL,NULL);
  IF public.serverai_purchase_recommendation(venue,ingredient)->>'status' IS DISTINCT FROM 'insufficient_history' THEN
    RAISE EXCEPTION 'Missing historical days produced a recommendation';
  END IF;
  PERFORM public.serverai_save_supplier_terms(venue,ingredient,'Synthetic supplier',1,5,9,25,NULL,3);
  IF public.serverai_purchase_recommendation(venue,ingredient)->>'status' IS DISTINCT FROM 'spoilage_risk' THEN
    RAISE EXCEPTION 'Configured stock cap did not block purchase';
  END IF;
  PERFORM public.serverai_save_supplier_terms(venue,ingredient,'Synthetic supplier',1,5,9,25,NULL,NULL);
  first_quote := public.serverai_purchase_recommendation(venue,ingredient);
  INSERT INTO public.purchase_orders(restaurant_id,inventory_item_id,supplier,quantity,total_price,status)
    VALUES(venue,ingredient,'Synthetic inbound',4,16,'Placed') RETURNING id::text INTO inbound_id;
  IF public.serverai_purchase_recommendation(venue,ingredient)->>'status' IS DISTINCT FROM 'check_deliveries' THEN
    RAISE EXCEPTION 'Undated receipt did not block purchase';
  END IF;
  PERFORM public.serverai_confirm_purchase_delivery_date(venue,inbound_id,arrival);
  quote := public.serverai_purchase_recommendation(venue,ingredient);
  IF quote->>'status' IS DISTINCT FROM 'ready' OR (quote->>'projected_usage')::numeric IS DISTINCT FROM 10
    OR (quote->>'expected_receipts')::numeric IS DISTINCT FROM 4 OR (quote->>'quantity')::numeric IS DISTINCT FROM 10
    OR (quote->>'total_price')::numeric IS DISTINCT FROM 50 THEN
    RAISE EXCEPTION 'Incorrect synthetic purchase recommendation';
  END IF;
  BEGIN
    PERFORM public.serverai_confirm_planned_purchase(venue,ingredient,request_id,first_quote->>'quote_token');
    RAISE EXCEPTION 'Stale recommendation was accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',other_manager::text,true);
  BEGIN
    PERFORM public.serverai_supplier_terms(venue,ingredient);
    RAISE EXCEPTION 'Foreign manager read succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',staff_id::text,true);
  BEGIN
    PERFORM public.serverai_confirm_planned_purchase(venue,ingredient,request_id,quote->>'quote_token');
    RAISE EXCEPTION 'Staff placed a purchase';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF EXISTS (SELECT 1 FROM public.purchase_orders WHERE restaurant_id=venue AND inventory_item_id=ingredient) THEN
    RAISE EXCEPTION 'Staff accessed purchasing records';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  placed_id := public.serverai_confirm_planned_purchase(venue,ingredient,request_id,quote->>'quote_token');
  IF public.serverai_confirm_planned_purchase(venue,ingredient,request_id,quote->>'quote_token') IS DISTINCT FROM placed_id
     OR (SELECT count(*) FROM public.purchase_orders WHERE planning_request_id=request_id)<>1
     OR (SELECT current_stock FROM public.inventory_items WHERE id=ingredient) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Confirmation retry changed quantities or duplicated order';
  END IF;
  SELECT current_stock,remaining_quantity INTO balance,remaining
    FROM public.serverai_receive_purchase_delivery(venue,placed_id,4,receipt_id);
  IF balance IS DISTINCT FROM 6 OR remaining IS DISTINCT FROM 6 THEN
    RAISE EXCEPTION 'Partial receipt did not update the expected balance';
  END IF;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_purchase_planning;

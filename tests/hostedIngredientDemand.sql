-- Execute as the verified staging operator. All fixture writes roll back.
BEGIN;
DO $test$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); venue_manager uuid:=gen_random_uuid();
foreign_manager uuid:=gen_random_uuid(); kitchen_actor uuid:=gen_random_uuid();
v_item text:=gen_random_uuid()::text; v_order text; v_movement uuid; reversed uuid; week integer;
target date:=((statement_timestamp() AT TIME ZONE 'UTC')::date+1); observed_count integer; observed_total numeric;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
   RAISE EXCEPTION 'Unexpected staging identity';
 END IF;
 IF has_function_privilege('anon','public.serverai_ingredient_demand_history(uuid,text)','EXECUTE') THEN
   RAISE EXCEPTION 'Anonymous role can execute ingredient demand';
 END IF;
 INSERT INTO public.restaurants(id,name,attendance_timezone) VALUES (a,'Synthetic ingredient demand A','UTC'),(b,'Synthetic ingredient demand B','UTC');
 INSERT INTO auth.users(id,email,email_confirmed_at,banned_until)
 SELECT i,'ingredient-'||i::text||'@example.invalid',now(),'infinity' FROM unnest(ARRAY[venue_manager,foreign_manager,kitchen_actor]) AS t(i);
 PERFORM haysa_private.enroll_staff(venue_manager,a,'manager');
 PERFORM haysa_private.enroll_staff(foreign_manager,b,'manager');
 PERFORM haysa_private.enroll_staff(kitchen_actor,a,'kitchen');
 INSERT INTO public.inventory_items(id,restaurant_id,name,category,current_stock,min_stock,price_per_unit,status,unit)
 VALUES(v_item,a,'Synthetic ingredient','Fresh Produce',100,5,1,'In Stock','kg');
 FOR week IN 1..9 LOOP
   v_order:=gen_random_uuid()::text;
   INSERT INTO public.orders(id,restaurant_id,customer_name,table_no,total,time,status)
   VALUES(v_order,a,'Synthetic','Fixture',10,'12:00','Pending');
   INSERT INTO public.inventory_movements(restaurant_id,inventory_item_id,order_id,quantity_change,reason,created_at)
   VALUES(a,v_item,v_order,-1.25,'Order recipe consumption',((target-7*LEAST(week,8))::timestamp+interval '12 hours') AT TIME ZONE 'UTC')
   RETURNING id INTO v_movement;
   reversed:=NULL;
   IF week=9 THEN
     INSERT INTO public.inventory_movements(restaurant_id,inventory_item_id,order_id,quantity_change,reason)
     VALUES(a,v_item,v_order,1.25,'Order recipe reversal') RETURNING id INTO reversed;
   END IF;
   INSERT INTO haysa_private.order_consumption(order_id,restaurant_id,inventory_item_id,consumed_movement_id,reversal_movement_id)
   VALUES(v_order,a,v_item,v_movement,reversed);
 END LOOP;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',venue_manager::text,true);
 SELECT count(quantity),sum(quantity) INTO observed_count,observed_total FROM public.serverai_ingredient_demand_history(a,v_item);
 IF observed_count<>8 OR observed_total IS DISTINCT FROM 10.00 THEN RAISE EXCEPTION 'Ingredient history counted incorrect ledger entries'; END IF;
 PERFORM set_config('request.jwt.claim.sub',foreign_manager::text,true);
 BEGIN
   PERFORM public.serverai_ingredient_demand_history(a,v_item);
   RAISE EXCEPTION 'Foreign manager read succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',kitchen_actor::text,true);
 BEGIN
   PERFORM public.serverai_ingredient_demand_history(a,v_item);
   RAISE EXCEPTION 'Kitchen read succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_ingredient_history;

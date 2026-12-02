-- Execute as the verified staging operator. No fixture writes persist.
BEGIN;
DO $test$
DECLARE
  venue uuid:=gen_random_uuid(); foreign_venue uuid:=gen_random_uuid();
  manager_id uuid:=gen_random_uuid(); foreign_manager uuid:=gen_random_uuid();
  ingredient text:=gen_random_uuid()::text; menu_id text; recipe_id uuid;
  purchase_id text; ticket text:=gen_random_uuid()::text; shortage_ticket text:=gen_random_uuid()::text;
  delivery_request uuid:=gen_random_uuid(); spoilage_request uuid:=gen_random_uuid();
  first_lot uuid; second_lot uuid; today date:=(statement_timestamp() AT TIME ZONE 'UTC')::date;
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  INSERT INTO public.restaurants(id,name,attendance_timezone)
    VALUES(venue,'Synthetic Stock Lots A','UTC'),(foreign_venue,'Synthetic Stock Lots B','UTC');
  INSERT INTO auth.users(id,email,email_confirmed_at,banned_until)
    SELECT i,'stock-lots-'||i::text||'@example.invalid',now(),'infinity'
    FROM unnest(ARRAY[manager_id,foreign_manager]) AS fixture(i);
  PERFORM haysa_private.enroll_staff(manager_id,venue,'manager');
  PERFORM haysa_private.enroll_staff(foreign_manager,foreign_venue,'manager');
  INSERT INTO public.inventory_items(id,restaurant_id,name,category,current_stock,min_stock,price_per_unit,status,unit)
    VALUES(ingredient,venue,'Synthetic ingredient','Fresh Produce',0,1,1,'Out of Stock','kg');
  INSERT INTO public.menu_items(restaurant_id,name,category,description,price,prep_time)
    VALUES(venue,'Synthetic dish','Mains','Lot fixture',10,5) RETURNING id INTO menu_id;
  INSERT INTO public.recipes(restaurant_id,menu_item_id,name)
    VALUES(venue,menu_id,'Synthetic recipe') RETURNING id INTO recipe_id;
  INSERT INTO public.recipe_ingredients(restaurant_id,recipe_id,inventory_item_id,quantity,unit)
    VALUES(venue,recipe_id,ingredient,2,'kg');

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  INSERT INTO public.purchase_orders(restaurant_id,inventory_item_id,supplier,quantity,total_price,status)
    VALUES(venue,ingredient,'Synthetic supplier',6,60,'Placed') RETURNING id::text INTO purchase_id;
  PERFORM public.serverai_receive_delivery_lot(venue,purchase_id,3,delivery_request,'First',today+1);
  PERFORM public.serverai_receive_delivery_lot(venue,purchase_id,3,delivery_request,'First',today+1);
  PERFORM public.serverai_receive_delivery_lot(venue,purchase_id,3,gen_random_uuid(),'Second',today+2);
  IF (SELECT current_stock FROM public.inventory_items WHERE id=ingredient) IS DISTINCT FROM 6 THEN
    RAISE EXCEPTION 'Lot receipt failed or duplicated stock';
  END IF;
  SELECT id INTO STRICT first_lot FROM public.serverai_inventory_lots(venue,ingredient) WHERE lot_code='First';
  SELECT id INTO STRICT second_lot FROM public.serverai_inventory_lots(venue,ingredient) WHERE lot_code='Second';
  PERFORM public.serverai_record_lot_spoilage(venue,ingredient,first_lot,1,'Synthetic damage',spoilage_request);
  PERFORM public.serverai_record_lot_spoilage(venue,ingredient,first_lot,1,'Synthetic damage',spoilage_request);
  INSERT INTO public.orders(id,restaurant_id,customer_name,table_no,total,time,status,items)
    VALUES(ticket,venue,'Synthetic','Fixture',10,'12:00','Ready',
      jsonb_build_array(jsonb_build_object('menuItemId',menu_id,'quantity',1,'price',10)));
  UPDATE public.orders SET status='Served' WHERE id=ticket;
  IF (SELECT current_stock FROM public.inventory_items WHERE id=ingredient) IS DISTINCT FROM 3
    OR EXISTS(SELECT 1 FROM public.serverai_inventory_lots(venue,ingredient) WHERE id=first_lot)
    OR NOT EXISTS(SELECT 1 FROM public.serverai_inventory_lots(venue,ingredient) WHERE id=second_lot AND quantity=3) THEN
    RAISE EXCEPTION 'Recipe use did not consume the first-expiring lot';
  END IF;
  UPDATE public.orders SET status='Cancelled' WHERE id=ticket;
  IF NOT EXISTS(SELECT 1 FROM public.serverai_inventory_lots(venue,ingredient) WHERE id=first_lot AND quantity=2)
    OR NOT EXISTS(SELECT 1 FROM public.serverai_inventory_lot_history(venue,ingredient)
      WHERE movement_id=spoilage_request AND note='Synthetic damage' AND quantity_change=-1) THEN
    RAISE EXCEPTION 'Lot reversal or spoilage trace missing';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',foreign_manager::text,true);
  BEGIN
    PERFORM public.serverai_inventory_lot_history(venue,ingredient);
    RAISE EXCEPTION 'Foreign manager accessed lot history';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub','',true);
  UPDATE haysa_private.inventory_lots SET expires_on=today-1 WHERE id=first_lot;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  INSERT INTO public.orders(id,restaurant_id,customer_name,table_no,total,time,status,items)
    VALUES(shortage_ticket,venue,'Synthetic','Fixture',20,'12:00','Ready',
      jsonb_build_array(jsonb_build_object('menuItemId',menu_id,'quantity',2,'price',10)));
  BEGIN
    UPDATE public.orders SET status='Served' WHERE id=shortage_ticket;
    RAISE EXCEPTION 'Expired lot supplied a recipe';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM<>'Unexpired stock is insufficient' THEN RAISE; END IF;
  END;
  IF (SELECT current_stock FROM public.inventory_items WHERE id=ingredient) IS DISTINCT FROM 5 THEN
    RAISE EXCEPTION 'Rejected recipe changed stock';
  END IF;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_stock_lots;

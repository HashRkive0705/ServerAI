-- Verified staging operator only. All fixtures roll back.
BEGIN;
DO $test$
DECLARE venue uuid:=gen_random_uuid(); other_venue uuid:=gen_random_uuid();
  manager_id uuid:=gen_random_uuid(); foreign_manager uuid:=gen_random_uuid();
  menu_id text; report jsonb;
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  IF has_function_privilege('anon','public.serverai_menu_performance(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute menu report';
  END IF;
  INSERT INTO public.restaurants(id,name,attendance_timezone)
    VALUES (venue,'Synthetic Menu A','UTC'),(other_venue,'Synthetic Menu B','UTC');
  INSERT INTO auth.users(id,email,email_confirmed_at,banned_until)
    SELECT i,'menu-fixture-'||i::text||'@example.invalid',now(),'infinity'
    FROM unnest(ARRAY[manager_id,foreign_manager]) fixture(i);
  PERFORM haysa_private.enroll_staff(manager_id,venue,'manager');
  PERFORM haysa_private.enroll_staff(foreign_manager,other_venue,'manager');
  INSERT INTO public.menu_items(restaurant_id,name,category,description,price,prep_time)
    VALUES(venue,'Synthetic dish','Mains','Menu report fixture',10,5) RETURNING id INTO menu_id;
  INSERT INTO public.orders(id,restaurant_id,customer_name,table_no,total,time,status,created_at,items) VALUES
    (gen_random_uuid()::text,venue,'Synthetic','Fixture',50,'12:00','Served',now()-interval '3 days',
      jsonb_build_array(jsonb_build_object('menuItemId',menu_id,'quantity',5),jsonb_build_object('name','Legacy','quantity',1))),
    (gen_random_uuid()::text,venue,'Synthetic','Fixture',20,'12:00','Completed',now()-interval '10 days',
      jsonb_build_array(jsonb_build_object('menuItemId',menu_id,'quantity',2))),
    (gen_random_uuid()::text,venue,'Synthetic','Fixture',1000,'12:00','Cancelled',now()-interval '3 days',
      jsonb_build_array(jsonb_build_object('menuItemId',menu_id,'quantity',100)));
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  report:=public.serverai_menu_performance(venue);
  IF (report->>'ticketCount')::int IS DISTINCT FROM 2 OR (report->>'excludedLines')::int IS DISTINCT FROM 1
    OR (report->'items'->0->>'latest')::numeric IS DISTINCT FROM 5
    OR (report->'items'->0->>'previous')::numeric IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Menu report quantities do not match the fixture';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',foreign_manager::text,true);
  BEGIN
    PERFORM public.serverai_menu_performance(venue);
    RAISE EXCEPTION 'Foreign manager read menu report';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_menu_performance;

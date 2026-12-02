-- Execute as the verified staging operator. Synthetic fixtures roll back.
BEGIN;
DO $test$
DECLARE venue uuid:=gen_random_uuid(); outside_venue uuid:=gen_random_uuid();
  manager_id uuid:=gen_random_uuid(); other_manager uuid:=gen_random_uuid(); visitor uuid;
  ingredient text:=gen_random_uuid()::text; count_id uuid:=gen_random_uuid(); report jsonb;
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  IF has_function_privilege('anon','public.serverai_venue_insights(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute venue insights';
  END IF;
  INSERT INTO public.restaurants(id,name,attendance_timezone)
    VALUES(venue,'Synthetic Insights A','UTC'),(outside_venue,'Synthetic Insights B','UTC');
  INSERT INTO auth.users(id,email,email_confirmed_at,banned_until)
    SELECT id,'insights-'||id::text||'@example.invalid',now(),'infinity'
    FROM unnest(ARRAY[manager_id,other_manager]) fixture(id);
  PERFORM haysa_private.enroll_staff(manager_id,venue,'manager');
  PERFORM haysa_private.enroll_staff(other_manager,outside_venue,'manager');
  FOR n IN 1..6 LOOP
    visitor:=gen_random_uuid();
    INSERT INTO auth.users(id,email,banned_until) VALUES(visitor,'insights-'||visitor::text||'@example.invalid','infinity');
    INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,time,table_no,phone,party_size,status,starts_at)
      VALUES(gen_random_uuid()::text,venue,visitor,'Synthetic visitor','12:00','Fixture','0000000000',2,'Completed',now()-interval '3 days');
  END LOOP;
  INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,time,table_no,phone,party_size,status,starts_at)
    VALUES(gen_random_uuid()::text,venue,visitor,'Synthetic visitor','12:00','Fixture','0000000000',2,'Completed',now()-interval '5 days');
  INSERT INTO public.inventory_items(id,restaurant_id,name,category,current_stock,min_stock,price_per_unit,status,unit)
    VALUES(ingredient,venue,'Synthetic ingredient','Fresh Produce',5,1,1,'In Stock','kg');
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  PERFORM public.serverai_reconcile_stock(venue,ingredient,5,3,'Synthetic check',count_id);
  report:=public.serverai_venue_insights(venue);
  IF report->'segments' IS DISTINCT FROM '{"recent_single":5,"recent_repeat":null,"inactive_30_days":null}'::jsonb
     OR position(visitor::text IN report::text)>0
     OR report->'discrepancies'->0->>'id' IS DISTINCT FROM count_id::text
     OR (report->'discrepancies'->0->>'difference')::numeric IS DISTINCT FROM -2 THEN
    RAISE EXCEPTION 'Unexpected private cohort or stock discrepancy result';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',other_manager::text,true);
  BEGIN
    PERFORM public.serverai_venue_insights(venue);
    RAISE EXCEPTION 'Foreign manager accessed venue insights';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_venue_insights;

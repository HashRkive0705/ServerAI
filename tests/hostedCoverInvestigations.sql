-- Verified staging operator only. All fixtures roll back.
BEGIN;
DO $test$
DECLARE venue uuid:=gen_random_uuid(); other_venue uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid();
  other_actor uuid:=gen_random_uuid(); report jsonb; investigation uuid; visitor uuid;
  target date:=(statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date-1;
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  IF has_function_privilege('anon','public.serverai_cover_investigations(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous caller can execute the covers check';
  END IF;
  INSERT INTO public.restaurants(id,name) VALUES(venue,'Synthetic Covers A'),(other_venue,'Synthetic Covers B');
  INSERT INTO auth.users(id,email,email_confirmed_at,banned_until)
    SELECT i,'cover-check-'||i::text||'@example.invalid',now(),'infinity'
    FROM unnest(ARRAY[actor,other_actor]) fixture(i);
  PERFORM haysa_private.enroll_staff(actor,venue,'manager');
  PERFORM haysa_private.enroll_staff(other_actor,other_venue,'manager');
  INSERT INTO public.reservations(id,restaurant_id,guest_name,time,table_no,phone,party_size,status,starts_at)
    SELECT gen_random_uuid()::text,venue,'Synthetic','12:00','Fixture','0000000000',10,'Completed',
      ((target-7*week)::timestamp+interval '12 hours') AT TIME ZONE 'Asia/Kolkata'
    FROM generate_series(1,8) week
    UNION ALL
    SELECT gen_random_uuid()::text,venue,'Synthetic','12:00','Fixture','0000000000',10,'Completed',
      (target::timestamp+interval '12 hours') AT TIME ZONE 'Asia/Kolkata' FROM generate_series(1,3);
  FOR i IN 1..5 LOOP
    visitor:=gen_random_uuid();
    INSERT INTO auth.users(id,email,banned_until)
      VALUES(visitor,'investigation-cohort-'||visitor::text||'@example.invalid','infinity');
    INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,time,table_no,phone,party_size,status,starts_at)
      SELECT gen_random_uuid()::text,venue,visitor,'Synthetic','12:00','Fixture','0000000000',2,'Completed',
        ((target-1)::timestamp+interval '12 hours') AT TIME ZONE 'Asia/Kolkata' FROM generate_series(1,2);
  END LOOP;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  investigation:=public.serverai_open_cover_investigation(venue,target);
  IF (public.serverai_venue_insights(venue)->'segments'->>'recent_single')::int IS DISTINCT FROM 5
    OR public.serverai_venue_insights(venue)->'segments'->>'recent_repeat' IS NOT NULL THEN
    RAISE EXCEPTION 'Same-day bookings were counted as repeat visits';
  END IF;
  IF public.serverai_open_cover_investigation(venue,target) IS DISTINCT FROM investigation THEN
    RAISE EXCEPTION 'Opening retry duplicated the investigation';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  BEGIN
    PERFORM public.serverai_resolve_cover_investigation(venue,investigation,'Foreign edit');
    RAISE EXCEPTION 'Foreign manager altered investigation';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF public.serverai_cover_investigations(other_venue) IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'Investigation leaked to another venue';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  IF public.serverai_resolve_cover_investigation(venue,investigation,'Synthetic review') IS DISTINCT FROM 'resolved'
    OR public.serverai_resolve_cover_investigation(venue,investigation,'Synthetic review') IS DISTINCT FROM 'resolved' THEN
    RAISE EXCEPTION 'Resolution retry failed';
  END IF;
  BEGIN
    PERFORM public.serverai_resolve_cover_investigation(venue,investigation,'Overwrite');
    RAISE EXCEPTION 'Resolution was overwritten';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  report:=public.serverai_cover_investigations(venue);
  IF jsonb_array_length(report)<>1 OR report->0->>'resolution' IS DISTINCT FROM 'Synthetic review'
    OR (report->0->'evidence'->>'observed')::int IS DISTINCT FROM 30 THEN
    RAISE EXCEPTION 'Stored evidence or resolution did not match';
  END IF;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_cover_investigations;

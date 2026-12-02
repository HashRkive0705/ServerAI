-- Verified staging operator only. All fixtures roll back.
BEGIN;
DO $test$
DECLARE venue uuid:=gen_random_uuid(); other_venue uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid();
  other_actor uuid:=gen_random_uuid(); report jsonb;
  target date:=(statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date-1;
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  IF has_function_privilege('anon','public.serverai_reservation_cover_anomaly(uuid)','EXECUTE') THEN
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
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  report:=public.serverai_reservation_cover_anomaly(venue);
  IF report->>'status' IS DISTINCT FROM 'above' OR (report->>'observed')::int IS DISTINCT FROM 30
    OR (report->>'baseline')::numeric IS DISTINCT FROM 10 OR (report->>'threshold')::numeric IS DISTINCT FROM 5
    OR (report->>'sampleCount')::int IS DISTINCT FROM 8 THEN
    RAISE EXCEPTION 'Unexpected covers anomaly evidence';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  IF public.serverai_reservation_cover_anomaly(other_venue)->>'status' IS DISTINCT FROM 'insufficient_history' THEN
    RAISE EXCEPTION 'Empty date was treated as an observation';
  END IF;
  BEGIN
    PERFORM public.serverai_reservation_cover_anomaly(venue);
    RAISE EXCEPTION 'Foreign manager read cover anomaly';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_covers_anomaly;

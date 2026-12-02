-- Verified staging operator only. All fixtures roll back.
BEGIN;
DO $test$
DECLARE venue uuid:=gen_random_uuid(); other_venue uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid();
  other_actor uuid:=gen_random_uuid(); notification uuid; report jsonb;
  target date:=(statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date-1;
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa') THEN
    RAISE EXCEPTION 'Unexpected staging identity';
  END IF;
  IF has_function_privilege('authenticated','haysa_private.run_anomaly_monitor_tick(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'Browser role can execute the monitor worker';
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
  INSERT INTO haysa_private.anomaly_monitor_routes(worker_login,restaurant_id) VALUES(session_user,venue);
  INSERT INTO haysa_private.anomaly_monitor_runs(restaurant_id,target_day,state,attempts,next_attempt_at)
    VALUES(venue,target,'retry',1,clock_timestamp()+interval '1 minute');
  IF haysa_private.anomaly_monitor_project() IS DISTINCT FROM 'cpcvfaunevrsmxsdlfqa'
     OR haysa_private.run_anomaly_monitor_tick(20) IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'Monitor skipped identity or retry backoff';
  END IF;
  UPDATE haysa_private.anomaly_monitor_runs SET next_attempt_at=clock_timestamp() WHERE restaurant_id=venue;
  IF haysa_private.run_anomaly_monitor_tick(20) IS DISTINCT FROM '["complete"]'::jsonb
     OR haysa_private.run_anomaly_monitor_tick(20) IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'Retry did not complete exactly once';
  END IF;
  IF (SELECT count(*) FROM haysa_private.anomaly_monitor_runs WHERE restaurant_id=other_venue)<>0 THEN
    RAISE EXCEPTION 'Worker processed an unbound venue';
  END IF;
  INSERT INTO haysa_private.anomaly_monitor_runs(restaurant_id,target_day,state,attempts,outcome)
    VALUES(venue,target-1,'complete',1,'above');
  INSERT INTO haysa_private.manager_anomaly_notifications(restaurant_id,target_day,evidence)
    SELECT venue,target-1,jsonb_set(evidence,'{date}',to_jsonb(target-1))
    FROM haysa_private.manager_anomaly_notifications WHERE restaurant_id=venue AND target_day=target;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  report:=public.serverai_manager_anomaly_inbox(venue);
  IF jsonb_array_length(report)<>2 OR report->0->>'state' IS DISTINCT FROM 'unread'
     OR (report->0->'evidence'->>'observed')::integer IS DISTINCT FROM 30 THEN
    RAISE EXCEPTION 'Unexpected in-app notification';
  END IF;
  PERFORM public.serverai_open_cover_investigation(venue,target-1);
  IF public.serverai_cover_investigations(venue)->0->>'observed_day' IS DISTINCT FROM (target-1)::text THEN
    RAISE EXCEPTION 'Stored notification evidence could not open an older investigation';
  END IF;
  notification:=(report->0->>'id')::uuid;
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  BEGIN
    PERFORM public.serverai_read_manager_anomaly(venue,notification);
    RAISE EXCEPTION 'Foreign manager marked a notification read';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM public.serverai_read_manager_anomaly(venue,notification);
  PERFORM public.serverai_read_manager_anomaly(venue,notification);
  IF public.serverai_manager_anomaly_inbox(venue)->0->>'state' IS DISTINCT FROM 'read' THEN
    RAISE EXCEPTION 'Mark-read retry did not persist';
  END IF;
END $test$;
ROLLBACK;
SELECT 'passed' AS hosted_anomaly_monitor;

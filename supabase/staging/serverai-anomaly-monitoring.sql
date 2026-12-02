BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regclass('haysa_private.cover_investigations') IS NULL THEN
    RAISE EXCEPTION 'Anomaly monitoring requires verified isolated staging';
  END IF;
END $$;

CREATE ROLE haysa_anomaly_worker NOLOGIN;
GRANT USAGE ON SCHEMA haysa_private TO haysa_anomaly_worker;

CREATE TABLE haysa_private.anomaly_monitor_routes (
  worker_login name NOT NULL,
  restaurant_id uuid NOT NULL UNIQUE REFERENCES public.restaurants(id),
  PRIMARY KEY(worker_login,restaurant_id)
);
CREATE TABLE haysa_private.anomaly_monitor_runs (
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  target_day date NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','retry','complete','attention')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  outcome text,
  PRIMARY KEY(restaurant_id,target_day)
);
CREATE TABLE haysa_private.manager_anomaly_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL,
  target_day date NOT NULL,
  evidence jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(restaurant_id,target_day),
  FOREIGN KEY(restaurant_id,target_day) REFERENCES haysa_private.anomaly_monitor_runs(restaurant_id,target_day)
);
CREATE TABLE haysa_private.manager_anomaly_reads (
  notification_id uuid NOT NULL REFERENCES haysa_private.manager_anomaly_notifications(id),
  manager_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(notification_id,manager_id)
);
ALTER TABLE haysa_private.anomaly_monitor_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.anomaly_monitor_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.manager_anomaly_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.manager_anomaly_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.anomaly_monitor_routes,haysa_private.anomaly_monitor_runs,
  haysa_private.manager_anomaly_notifications,haysa_private.manager_anomaly_reads
  FROM PUBLIC,anon,authenticated,haysa_anomaly_worker;

-- Keep the on-demand and scheduled calculations identical. The private
-- calculator is callable only through the separately authorized entry points.
DO $$
DECLARE original text:=pg_get_functiondef('public.serverai_reservation_cover_anomaly(uuid)'::regprocedure);
  calculation text;
BEGIN
  IF strpos(original,'WITH series AS MATERIALIZED')=0 OR strpos(original,'FROM public.serverai_daily_covers(p_venue,target-56,target)')=0 THEN
    RAISE EXCEPTION 'Covers anomaly definition differs from reviewed staging';
  END IF;
  calculation:=substring(original FROM strpos(original,'WITH series AS MATERIALIZED'));
  calculation:=replace(calculation,'FROM public.serverai_daily_covers(p_venue,target-56,target)',
    'FROM (SELECT (r.starts_at AT TIME ZONE ''Asia/Kolkata'')::date AS date,sum(r.party_size) AS value
      FROM public.reservations r WHERE r.restaurant_id=p_venue AND r.status=''Completed'' AND r.party_size>0
        AND r.starts_at>=((target-56)::timestamp AT TIME ZONE ''Asia/Kolkata'')
        AND r.starts_at<((target+1)::timestamp AT TIME ZONE ''Asia/Kolkata'')
      GROUP BY 1) observations');
  EXECUTE 'CREATE FUNCTION haysa_private.calculate_cover_anomaly(p_venue uuid,target date)
    RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='''' AS $function$
    DECLARE observed bigint; sample_count integer; baseline numeric; mad numeric; threshold numeric;
    BEGIN ' || calculation;
END $$;
REVOKE ALL ON FUNCTION haysa_private.calculate_cover_anomaly(uuid,date) FROM PUBLIC,anon,authenticated,haysa_anomaly_worker;

CREATE OR REPLACE FUNCTION public.serverai_reservation_cover_anomaly(p_venue uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM haysa_private.require_loyalty_manager(p_venue);
  RETURN haysa_private.calculate_cover_anomaly(p_venue,(statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date-1);
END $$;

CREATE FUNCTION haysa_private.run_anomaly_monitor_tick(p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; evidence jsonb; results jsonb:='[]'; current_day date:=(statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Monitor batch must be between 1 and 50' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.anomaly_monitor_runs(restaurant_id,target_day)
    SELECT b.restaurant_id,current_day-1 FROM haysa_private.anomaly_monitor_routes b
    JOIN public.restaurants r ON r.id=b.restaurant_id
    WHERE b.worker_login=session_user AND r.status='active'
      AND NOT EXISTS (SELECT 1 FROM haysa_private.anomaly_monitor_runs m
        WHERE m.restaurant_id=b.restaurant_id AND m.target_day=current_day-1)
    ORDER BY b.restaurant_id LIMIT p_limit
    ON CONFLICT DO NOTHING;
  FOR item IN SELECT m.restaurant_id,m.target_day,m.attempts FROM haysa_private.anomaly_monitor_runs m
    JOIN haysa_private.anomaly_monitor_routes b ON b.restaurant_id=m.restaurant_id AND b.worker_login=session_user
    JOIN public.restaurants r ON r.id=m.restaurant_id AND r.status='active'
    WHERE m.state IN ('retry','pending') AND m.next_attempt_at<=clock_timestamp()
    ORDER BY m.next_attempt_at,m.restaurant_id,m.target_day LIMIT p_limit FOR UPDATE OF m SKIP LOCKED
  LOOP
    BEGIN
      evidence:=haysa_private.calculate_cover_anomaly(item.restaurant_id,item.target_day);
      IF evidence->>'status' IN ('above','below') THEN
        INSERT INTO haysa_private.manager_anomaly_notifications(restaurant_id,target_day,evidence)
          VALUES(item.restaurant_id,item.target_day,evidence) ON CONFLICT DO NOTHING;
      END IF;
      UPDATE haysa_private.anomaly_monitor_runs SET state='complete',attempts=item.attempts+1,
        outcome=evidence->>'status' WHERE restaurant_id=item.restaurant_id AND target_day=item.target_day;
      results:=results||jsonb_build_array('complete');
    EXCEPTION WHEN OTHERS THEN
      UPDATE haysa_private.anomaly_monitor_runs SET
        state=CASE WHEN item.attempts>=4 THEN 'attention' ELSE 'retry' END,
        attempts=item.attempts+1,outcome='processing_failed',
        next_attempt_at=clock_timestamp()+make_interval(mins=>(item.attempts+1)*(item.attempts+1))
        WHERE restaurant_id=item.restaurant_id AND target_day=item.target_day;
      results:=results||jsonb_build_array(CASE WHEN item.attempts>=4 THEN 'attention' ELSE 'retry' END);
    END;
  END LOOP;
  RETURN results;
END $$;
REVOKE ALL ON FUNCTION haysa_private.run_anomaly_monitor_tick(integer) FROM PUBLIC,anon,authenticated,haysa_anomaly_worker;
GRANT EXECUTE ON FUNCTION haysa_private.run_anomaly_monitor_tick(integer) TO haysa_anomaly_worker;

CREATE FUNCTION haysa_private.anomaly_monitor_project() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT project_ref FROM haysa_staging_ops.identity
$$;
REVOKE ALL ON FUNCTION haysa_private.anomaly_monitor_project() FROM PUBLIC,anon,authenticated,haysa_anomaly_worker;
GRANT EXECUTE ON FUNCTION haysa_private.anomaly_monitor_project() TO haysa_anomaly_worker;

CREATE FUNCTION public.serverai_manager_anomaly_inbox(p_venue uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=haysa_private.require_loyalty_manager(p_venue); result jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(to_jsonb(n) ORDER BY n.target_day DESC,n.id),'[]'::jsonb) INTO result FROM (
    SELECT a.id,a.target_day,a.evidence,a.published_at,CASE WHEN x.read_at IS NULL THEN 'unread' ELSE 'read' END AS state
    FROM haysa_private.manager_anomaly_notifications a
    LEFT JOIN haysa_private.manager_anomaly_reads x ON x.notification_id=a.id AND x.manager_id=actor
    WHERE a.restaurant_id=p_venue ORDER BY a.target_day DESC,a.id LIMIT 30
  ) n;
  RETURN result;
END $$;

CREATE FUNCTION public.serverai_read_manager_anomaly(p_venue uuid,p_notification uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  actor:=haysa_private.require_loyalty_manager(p_venue);
  IF NOT EXISTS (SELECT 1 FROM haysa_private.manager_anomaly_notifications WHERE id=p_notification AND restaurant_id=p_venue) THEN
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.manager_anomaly_reads(notification_id,manager_id)
    VALUES(p_notification,actor) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.serverai_manager_anomaly_inbox(uuid),public.serverai_read_manager_anomaly(uuid,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_manager_anomaly_inbox(uuid),public.serverai_read_manager_anomaly(uuid,uuid) TO authenticated;

DO $$
DECLARE definition text:=pg_get_functiondef('public.serverai_open_cover_investigation(uuid,date)'::regprocedure);
BEGIN
  IF strpos(definition,'evidence:=public.serverai_reservation_cover_anomaly(p_venue);')=0 THEN
    RAISE EXCEPTION 'Investigation opening definition differs from reviewed staging';
  END IF;
  EXECUTE replace(definition,'evidence:=public.serverai_reservation_cover_anomaly(p_venue);',
    'SELECT n.evidence INTO evidence FROM haysa_private.manager_anomaly_notifications n
       WHERE n.restaurant_id=p_venue AND n.target_day=p_day;
     IF NOT FOUND THEN evidence:=public.serverai_reservation_cover_anomaly(p_venue); END IF;');
END $$;
COMMIT;

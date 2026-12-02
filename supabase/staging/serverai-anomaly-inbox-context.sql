BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regprocedure('public.serverai_manager_anomaly_inbox(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Anomaly inbox context requires verified isolated staging';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.serverai_manager_anomaly_inbox(p_venue uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=haysa_private.require_loyalty_manager(p_venue); result jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(to_jsonb(n) ORDER BY n.target_day DESC,n.id),'[]'::jsonb) INTO result FROM (
    SELECT a.id,a.target_day,a.evidence,a.published_at,CASE WHEN x.read_at IS NULL THEN 'unread' ELSE 'read' END AS state,
      CASE WHEN i.id IS NULL THEN 'not_opened' WHEN i.resolved_at IS NULL THEN 'open' ELSE 'resolved' END AS investigation_state
    FROM haysa_private.manager_anomaly_notifications a
    LEFT JOIN haysa_private.manager_anomaly_reads x ON x.notification_id=a.id AND x.manager_id=actor
    LEFT JOIN haysa_private.cover_investigations i ON i.restaurant_id=a.restaurant_id AND i.observed_day=a.target_day
    WHERE a.restaurant_id=p_venue ORDER BY a.target_day DESC,a.id LIMIT 30
  ) n;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.serverai_manager_anomaly_inbox(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_manager_anomaly_inbox(uuid) TO authenticated;
COMMIT;

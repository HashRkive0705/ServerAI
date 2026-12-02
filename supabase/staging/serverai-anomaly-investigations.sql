BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regprocedure('public.serverai_reservation_cover_anomaly(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Anomaly investigations require verified isolated staging';
  END IF;
END $$;

CREATE TABLE haysa_private.cover_investigations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  observed_day date NOT NULL,
  evidence jsonb NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  opened_by uuid NOT NULL,
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text,
  UNIQUE(restaurant_id,observed_day)
);
ALTER TABLE haysa_private.cover_investigations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.cover_investigations FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.serverai_open_cover_investigation(p_venue uuid,p_day date) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid; evidence jsonb; investigation uuid;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  actor:=haysa_private.require_loyalty_manager(p_venue);
  SELECT id INTO investigation FROM haysa_private.cover_investigations
    WHERE restaurant_id=p_venue AND observed_day=p_day;
  IF FOUND THEN RETURN investigation; END IF;
  evidence:=public.serverai_reservation_cover_anomaly(p_venue);
  IF p_day IS DISTINCT FROM (evidence->>'date')::date OR evidence->>'status' NOT IN ('above','below') THEN
    RAISE EXCEPTION 'Current anomaly evidence required' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.cover_investigations(restaurant_id,observed_day,evidence,opened_by)
    VALUES(p_venue,p_day,evidence,actor) ON CONFLICT (restaurant_id,observed_day) DO NOTHING
    RETURNING id INTO investigation;
  IF investigation IS NULL THEN
    SELECT id INTO STRICT investigation FROM haysa_private.cover_investigations
      WHERE restaurant_id=p_venue AND observed_day=p_day;
  END IF;
  RETURN investigation;
END $$;

CREATE FUNCTION public.serverai_resolve_cover_investigation(p_venue uuid,p_id uuid,p_note text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid; investigation haysa_private.cover_investigations%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  actor:=haysa_private.require_loyalty_manager(p_venue);
  IF p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'A resolution note is required' USING ERRCODE='22023';
  END IF;
  SELECT * INTO investigation FROM haysa_private.cover_investigations
    WHERE id=p_id AND restaurant_id=p_venue FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Investigation unavailable' USING ERRCODE='22023'; END IF;
  IF investigation.resolved_at IS NOT NULL THEN
    IF investigation.resolved_by=actor AND investigation.resolution=trim(p_note) THEN RETURN 'resolved'; END IF;
    RAISE EXCEPTION 'Investigation already resolved' USING ERRCODE='40001';
  END IF;
  UPDATE haysa_private.cover_investigations SET resolved_at=clock_timestamp(),
    resolved_by=actor,resolution=trim(p_note) WHERE id=p_id;
  RETURN 'resolved';
END $$;

CREATE FUNCTION public.serverai_cover_investigations(p_venue uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM haysa_private.require_loyalty_manager(p_venue);
  SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.resolved_at NULLS FIRST,i.observed_day DESC),'[]'::jsonb)
    INTO result FROM (SELECT id,observed_day,evidence,opened_at,resolved_at,resolution
      FROM haysa_private.cover_investigations WHERE restaurant_id=p_venue
      ORDER BY resolved_at NULLS FIRST,observed_day DESC LIMIT 30) i;
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.serverai_open_cover_investigation(uuid,date),
  public.serverai_resolve_cover_investigation(uuid,uuid,text),public.serverai_cover_investigations(uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_open_cover_investigation(uuid,date),
  public.serverai_resolve_cover_investigation(uuid,uuid,text),public.serverai_cover_investigations(uuid)
  TO authenticated;

-- Multiple completed reservations for the same guest on one venue-local
-- date count as one visit day in customer cohorts.
DO $$
DECLARE definition text:=pg_get_functiondef('public.serverai_venue_insights(uuid)'::regprocedure);
BEGIN
  IF strpos(definition,'count(*) AS visits')=0 THEN
    RAISE EXCEPTION 'Venue insight cohort definition differs from reviewed staging';
  END IF;
  EXECUTE replace(definition,'count(*) AS visits','count(DISTINCT (starts_at AT TIME ZONE zone)::date) AS visits');
END $$;
COMMIT;

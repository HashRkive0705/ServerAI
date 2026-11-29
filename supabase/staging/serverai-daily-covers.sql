-- Apply after the ServerAI authorization overlay on isolated staging.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regprocedure('haysa_private.is_manager(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Daily covers require the isolated ServerAI staging overlay';
  END IF;
END $$;

CREATE FUNCTION public.serverai_daily_covers(p_restaurant_id uuid, p_from date, p_through date)
RETURNS TABLE (date date, value bigint)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant_id) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_through IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_through)
     OR p_through < p_from OR p_through - p_from > 365
     OR p_through >= (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE EXCEPTION 'Specify a range of up to 366 completed business days' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT (r.starts_at AT TIME ZONE 'Asia/Kolkata')::date, sum(r.party_size)
    FROM public.reservations r
    WHERE r.restaurant_id = p_restaurant_id AND r.status = 'Completed' AND r.party_size > 0
      AND r.starts_at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata')
      AND r.starts_at < ((p_through + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
    GROUP BY 1 ORDER BY 1;
END;
$$;
REVOKE ALL ON FUNCTION public.serverai_daily_covers(uuid,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.serverai_daily_covers(uuid,date,date) TO authenticated;
COMMIT;

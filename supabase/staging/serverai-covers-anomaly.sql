BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regprocedure('public.serverai_daily_covers(uuid,date,date)') IS NULL THEN
    RAISE EXCEPTION 'Cover anomalies require verified isolated staging';
  END IF;
END $$;

CREATE FUNCTION public.serverai_reservation_cover_anomaly(p_venue uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE target date:=(statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date-1;
  observed bigint; sample_count integer; baseline numeric; mad numeric; threshold numeric;
BEGIN
  IF NOT haysa_private.is_manager(p_venue) OR NOT EXISTS (
    SELECT 1 FROM public.restaurants WHERE id=p_venue AND status='active') THEN
    RAISE EXCEPTION 'Active restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  WITH series AS MATERIALIZED (
    SELECT date,value FROM public.serverai_daily_covers(p_venue,target-56,target)
      WHERE (target-date)%7=0
  ), center AS (
    SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY value)::numeric AS median
    FROM series WHERE date<target
  )
  SELECT max(value) FILTER (WHERE date=target),count(*) FILTER (WHERE date<target),
    center.median,percentile_cont(0.5) WITHIN GROUP (ORDER BY abs(value-center.median)) FILTER (WHERE date<target)
    INTO observed,sample_count,baseline,mad
  FROM series CROSS JOIN center GROUP BY center.median;
  sample_count:=coalesce(sample_count,0);
  IF observed IS NULL OR sample_count<>8 THEN
    RETURN jsonb_build_object('status','insufficient_history','date',target,
      'observed',observed,'sampleCount',sample_count);
  END IF;
  threshold:=greatest(5,3*1.4826*mad);
  RETURN jsonb_build_object('status',CASE WHEN observed-baseline>threshold THEN 'above'
      WHEN observed-baseline< -threshold THEN 'below' ELSE 'within_range' END,
    'date',target,'observed',observed,'sampleCount',sample_count,
    'baseline',baseline,'threshold',round(threshold,2));
END $$;
REVOKE ALL ON FUNCTION public.serverai_reservation_cover_anomaly(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_reservation_cover_anomaly(uuid) TO authenticated;
COMMIT;

BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regclass('haysa_private.stock_counts') IS NULL THEN
    RAISE EXCEPTION 'Venue insights require verified isolated staging';
  END IF;
END $$;

CREATE FUNCTION public.serverai_venue_insights(p_restaurant uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE zone text; day_end date; segments jsonb; discrepancies jsonb;
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  SELECT attendance_timezone INTO zone FROM public.restaurants WHERE id=p_restaurant AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active venue required' USING ERRCODE='42501'; END IF;
  day_end := (statement_timestamp() AT TIME ZONE zone)::date;
  WITH visits AS (
    SELECT customer_id,count(*) AS visits,max((starts_at AT TIME ZONE zone)::date) AS last_day
    FROM public.reservations WHERE restaurant_id=p_restaurant AND status='Completed'
      AND customer_id IS NOT NULL AND starts_at>=((day_end-90)::timestamp AT TIME ZONE zone)
      AND starts_at<(day_end::timestamp AT TIME ZONE zone)
    GROUP BY customer_id
  ), counts AS (
    SELECT CASE WHEN last_day<day_end-30 THEN 'inactive_30_days'
      WHEN visits>=2 THEN 'recent_repeat' ELSE 'recent_single' END AS segment,count(*) AS members
    FROM visits GROUP BY 1
  )
  SELECT jsonb_object_agg(s.name,CASE WHEN c.members>=5 THEN c.members END) INTO segments
  FROM (VALUES ('inactive_30_days'),('recent_repeat'),('recent_single')) s(name)
  LEFT JOIN counts c ON c.segment=s.name;

  SELECT coalesce(jsonb_agg(to_jsonb(entry) ORDER BY entry.counted_at DESC,entry.id),'[]'::jsonb) INTO discrepancies
  FROM (
    SELECT c.request_id AS id,i.name,i.unit,c.counted_at,c.previous_stock,c.counted_stock,
      c.counted_stock-c.previous_stock AS difference
    FROM haysa_private.stock_counts c JOIN public.inventory_items i
      ON i.id=c.inventory_item_id AND i.restaurant_id=c.restaurant_id
    WHERE c.restaurant_id=p_restaurant AND c.counted_at>=statement_timestamp()-interval '30 days'
      AND c.counted_stock<>c.previous_stock
    ORDER BY c.counted_at DESC,c.request_id LIMIT 20
  ) entry;
  RETURN jsonb_build_object('through',day_end-1,'segments',segments,'discrepancies',discrepancies);
END $$;
REVOKE ALL ON FUNCTION public.serverai_venue_insights(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_venue_insights(uuid) TO authenticated;
COMMIT;

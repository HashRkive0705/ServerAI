BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regprocedure('public.serverai_venue_insights(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Menu performance requires verified isolated staging';
  END IF;
END $$;

CREATE INDEX serverai_menu_performance_orders ON public.orders(restaurant_id,created_at)
  WHERE status IN ('Served','Completed');

CREATE FUNCTION public.serverai_menu_performance(p_venue uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE zone text; today date; split_at timestamptz; result jsonb;
BEGIN
  IF NOT haysa_private.is_manager(p_venue) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  SELECT attendance_timezone INTO zone FROM public.restaurants WHERE id=p_venue AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active venue required' USING ERRCODE='42501'; END IF;
  today:=(statement_timestamp() AT TIME ZONE zone)::date;
  split_at:=(today-7)::timestamp AT TIME ZONE zone;
  WITH tickets AS (
    SELECT id,items,created_at FROM public.orders WHERE restaurant_id=p_venue
      AND status IN ('Served','Completed')
      AND created_at>=((today-14)::timestamp AT TIME ZONE zone)
      AND created_at<(today::timestamp AT TIME ZONE zone)
  ), lines AS (
    SELECT t.created_at,m.id AS menu_id,m.name,
      CASE WHEN jsonb_typeof(l.item->'quantity')='number' THEN (l.item->>'quantity')::numeric END AS quantity
    FROM tickets t CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(t.items)='array' THEN t.items ELSE '[]'::jsonb END) l(item)
    LEFT JOIN public.menu_items m ON m.id=l.item->>'menuItemId' AND m.restaurant_id=p_venue
  ), validated AS (
    SELECT *,coalesce(menu_id IS NOT NULL AND quantity BETWEEN 1 AND 10000 AND trunc(quantity)=quantity,false) AS valid
    FROM lines
  ), items AS (
    SELECT menu_id,name,
      coalesce(sum(quantity) FILTER (WHERE created_at>=split_at),0) AS latest,
      coalesce(sum(quantity) FILTER (WHERE created_at<split_at),0) AS previous
    FROM validated WHERE valid GROUP BY menu_id,name
    ORDER BY latest DESC,previous DESC,menu_id LIMIT 20
  )
  SELECT jsonb_build_object('through',today-1,'ticketCount',(SELECT count(*) FROM tickets),
    'excludedLines',(SELECT count(*) FROM validated WHERE NOT valid),
    'items',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.latest DESC,i.previous DESC,i.menu_id) FROM items i),'[]'::jsonb))
    INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.serverai_menu_performance(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_menu_performance(uuid) TO authenticated;
COMMIT;

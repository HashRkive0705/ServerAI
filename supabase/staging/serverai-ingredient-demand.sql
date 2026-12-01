BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regclass('haysa_private.order_consumption') IS NULL THEN
    RAISE EXCEPTION 'Ingredient demand requires the verified isolated staging ledger';
  END IF;
END $$;

-- Expose one bounded, aggregated ingredient history. The private order
-- accounting links exclude manual movements and later-reversed orders.
CREATE FUNCTION public.serverai_ingredient_demand_history(p_restaurant_id uuid,p_item_id text)
RETURNS TABLE (target_day date, observed_day date, quantity numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE venue_zone text; forecast_day date;
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant_id) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  SELECT r.attendance_timezone INTO venue_zone FROM public.restaurants r
    WHERE r.id=p_restaurant_id AND r.status='active';
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.inventory_items i
      WHERE i.restaurant_id=p_restaurant_id AND i.id=p_item_id) THEN
    RAISE EXCEPTION 'Ingredient unavailable' USING ERRCODE='42501';
  END IF;
  forecast_day := (statement_timestamp() AT TIME ZONE venue_zone)::date + 1;
  RETURN QUERY
    WITH usage AS (
      SELECT (m.created_at AT TIME ZONE venue_zone)::date AS business_day,
        -sum(m.quantity_change) AS used
      FROM public.inventory_movements m
      JOIN haysa_private.order_consumption c ON c.consumed_movement_id=m.id
        AND c.restaurant_id=m.restaurant_id AND c.inventory_item_id=m.inventory_item_id
      WHERE m.restaurant_id=p_restaurant_id AND m.inventory_item_id=p_item_id
        AND c.reversal_movement_id IS NULL
        AND m.created_at >= ((forecast_day-56)::timestamp AT TIME ZONE venue_zone)
        AND m.created_at < ((forecast_day-1)::timestamp AT TIME ZONE venue_zone)
      GROUP BY 1
    )
    SELECT forecast_day, forecast_day-7*w.week, usage.used
    FROM generate_series(8,1,-1) AS w(week)
    LEFT JOIN usage ON usage.business_day=forecast_day-7*w.week
    ORDER BY w.week DESC;
END $$;
REVOKE ALL ON FUNCTION public.serverai_ingredient_demand_history(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_ingredient_demand_history(uuid,text) TO authenticated;
COMMIT;

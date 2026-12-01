BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging' OR current_user <> 'postgres'
    OR to_regprocedure('public.serverai_ingredient_demand_history(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Purchase planning requires verified isolated staging';
  END IF;
END $$;

ALTER TABLE public.purchase_orders ADD COLUMN expected_delivery_on date,
  ADD COLUMN planning_request_id uuid,
  ADD COLUMN planning_snapshot jsonb;
-- Preserve fractional packs at the same precision as recipe and stock accounting.
ALTER TABLE public.purchase_orders ALTER COLUMN quantity TYPE numeric;
ALTER TABLE public.purchase_orders ADD CONSTRAINT serverai_purchase_quantity_limit
  CHECK (abs(quantity)<=9999999999.99);
GRANT INSERT (expected_delivery_on) ON public.purchase_orders TO authenticated;
REVOKE UPDATE (status) ON public.purchase_orders FROM authenticated;
CREATE POLICY serverai_purchases_manager_read ON public.purchase_orders AS RESTRICTIVE
  FOR SELECT TO authenticated USING (haysa_private.is_manager(restaurant_id));
CREATE POLICY serverai_receipts_manager_read ON haysa_private.purchase_receipts AS RESTRICTIVE
  FOR SELECT TO authenticated USING (haysa_private.is_manager(restaurant_id));
CREATE POLICY serverai_deliveries_manager_read ON haysa_private.purchase_deliveries AS RESTRICTIVE
  FOR SELECT TO authenticated USING (haysa_private.is_manager(restaurant_id));
CREATE UNIQUE INDEX serverai_planned_purchase_request ON public.purchase_orders(planning_request_id)
  WHERE planning_request_id IS NOT NULL;
CREATE INDEX serverai_purchase_planning_open ON public.purchase_orders(restaurant_id,inventory_item_id,expected_delivery_on)
  WHERE status='Placed' AND receiving_enabled;

CREATE FUNCTION haysa_private.lock_purchase_ingredient() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM public.inventory_items WHERE id=NEW.inventory_item_id AND restaurant_id=NEW.restaurant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ingredient unavailable' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.lock_purchase_ingredient() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER serverai_lock_purchase_ingredient BEFORE INSERT ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION haysa_private.lock_purchase_ingredient();

CREATE TABLE haysa_private.purchase_supplier_terms (
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  item_id text NOT NULL REFERENCES public.inventory_items(id),
  supplier text NOT NULL CHECK (length(trim(supplier)) BETWEEN 1 AND 120),
  stock_unit text NOT NULL,
  lead_days integer NOT NULL CHECK (lead_days BETWEEN 1 AND 14),
  pack_quantity numeric NOT NULL CHECK (pack_quantity BETWEEN 0.000001 AND 1000000),
  minimum_quantity numeric NOT NULL CHECK (minimum_quantity BETWEEN 0 AND 1000000),
  price_per_pack numeric NOT NULL CHECK (price_per_pack BETWEEN 0 AND 100000000 AND round(price_per_pack,2)=price_per_pack),
  safety_stock numeric CHECK (safety_stock BETWEEN 0 AND 1000000),
  max_receipt_stock numeric CHECK (max_receipt_stock BETWEEN 0.000001 AND 1000000),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (restaurant_id,item_id)
);
ALTER TABLE haysa_private.purchase_supplier_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.purchase_supplier_terms FROM PUBLIC,anon,authenticated;

CREATE FUNCTION haysa_private.require_purchase_planner(p_restaurant uuid,p_item text)
RETURNS public.inventory_items LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE item public.inventory_items%ROWTYPE;
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant) OR NOT EXISTS
    (SELECT 1 FROM public.restaurants WHERE id=p_restaurant AND status='active') THEN
    RAISE EXCEPTION 'Active restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO item FROM public.inventory_items WHERE id=p_item AND restaurant_id=p_restaurant;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ingredient unavailable' USING ERRCODE='42501'; END IF;
  RETURN item;
END $$;
REVOKE ALL ON FUNCTION haysa_private.require_purchase_planner(uuid,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.serverai_supplier_terms(p_restaurant uuid,p_item text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM haysa_private.require_purchase_planner(p_restaurant,p_item);
  SELECT to_jsonb(t)-ARRAY['updated_by','restaurant_id','item_id'] INTO result
    FROM haysa_private.purchase_supplier_terms t WHERE t.restaurant_id=p_restaurant AND t.item_id=p_item;
  RETURN result;
END $$;

CREATE FUNCTION public.serverai_save_supplier_terms(p_restaurant uuid,p_item text,p_supplier text,
  p_lead_days integer,p_pack numeric,p_minimum numeric,p_price numeric,p_safety numeric,p_max_stock numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ingredient public.inventory_items%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  ingredient := haysa_private.require_purchase_planner(p_restaurant,p_item);
  PERFORM 1 FROM public.inventory_items WHERE id=p_item AND restaurant_id=p_restaurant FOR UPDATE;
  INSERT INTO haysa_private.purchase_supplier_terms
    (restaurant_id,item_id,supplier,stock_unit,lead_days,pack_quantity,minimum_quantity,price_per_pack,safety_stock,max_receipt_stock,updated_by)
  VALUES (p_restaurant,p_item,trim(p_supplier),ingredient.unit,p_lead_days,p_pack,p_minimum,p_price,p_safety,p_max_stock,haysa_private.request_user_id())
  ON CONFLICT (restaurant_id,item_id) DO UPDATE SET supplier=EXCLUDED.supplier,stock_unit=EXCLUDED.stock_unit,
    lead_days=EXCLUDED.lead_days,pack_quantity=EXCLUDED.pack_quantity,minimum_quantity=EXCLUDED.minimum_quantity,
    price_per_pack=EXCLUDED.price_per_pack,safety_stock=EXCLUDED.safety_stock,max_receipt_stock=EXCLUDED.max_receipt_stock,
    updated_by=EXCLUDED.updated_by,updated_at=statement_timestamp();
END $$;

CREATE FUNCTION public.serverai_purchase_recommendation(p_restaurant uuid,p_item text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.inventory_items%ROWTYPE; terms haysa_private.purchase_supplier_terms%ROWTYPE;
  zone text; today date; arrival date; horizon_days integer; missing integer; demand numeric;
  expected numeric; undated numeric; shortage numeric; safety numeric; gap numeric; packs numeric; proposed numeric;
  evidence jsonb; result jsonb;
BEGIN
  item := haysa_private.require_purchase_planner(p_restaurant,p_item);
  SELECT * INTO terms FROM haysa_private.purchase_supplier_terms t WHERE t.restaurant_id=p_restaurant AND t.item_id=p_item;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing_supplier'); END IF;
  IF item.unit IS DISTINCT FROM terms.stock_unit THEN RETURN jsonb_build_object('status','unit_changed'); END IF;
  SELECT attendance_timezone INTO zone FROM public.restaurants WHERE id=p_restaurant;
  today := (statement_timestamp() AT TIME ZONE zone)::date;
  horizon_days := terms.lead_days;
  arrival := today+horizon_days;
  safety := coalesce(terms.safety_stock,item.min_stock);
  WITH observations AS (
    SELECT (m.created_at AT TIME ZONE zone)::date AS day,-sum(m.quantity_change) AS quantity
    FROM public.inventory_movements m JOIN haysa_private.order_consumption c
      ON c.consumed_movement_id=m.id AND c.restaurant_id=m.restaurant_id AND c.inventory_item_id=m.inventory_item_id
    WHERE m.restaurant_id=p_restaurant AND m.inventory_item_id=p_item AND c.reversal_movement_id IS NULL
      AND m.created_at >= ((today-56)::timestamp AT TIME ZONE zone)
      AND m.created_at < (today::timestamp AT TIME ZONE zone)
    GROUP BY 1
  ), daily AS (
    SELECT today+d.offset_day AS day, count(o.quantity) AS sample_count,
      avg(o.quantity) FILTER (WHERE w.week<=4) AS projection
    FROM generate_series(1,horizon_days) d(offset_day)
    CROSS JOIN generate_series(1,8) w(week)
    LEFT JOIN observations o ON o.day=(today+d.offset_day)-7*(w.week+(d.offset_day/7))
    GROUP BY 1
  ), deliveries AS (
    SELECT p.expected_delivery_on AS day, greatest(0,p.quantity-coalesce(
      (SELECT sum(d.quantity) FROM haysa_private.purchase_deliveries d WHERE d.purchase_order_id=p.id),0)) AS remaining
    FROM public.purchase_orders p
    WHERE p.restaurant_id=p_restaurant AND p.inventory_item_id=p_item AND p.receiving_enabled AND p.status='Placed'
      AND NOT EXISTS (SELECT 1 FROM haysa_private.purchase_receipts r WHERE r.purchase_order_id=p.id::text)
  ), balances AS (
    SELECT daily.*, coalesce((SELECT sum(remaining) FROM deliveries WHERE deliveries.day=daily.day),0) AS inbound,
      item.current_stock + coalesce((SELECT sum(remaining) FROM deliveries WHERE deliveries.day>=today AND deliveries.day<daily.day),0)
        - sum(projection) OVER (ORDER BY daily.day) AS before_delivery
    FROM daily
  )
  SELECT count(*) FILTER (WHERE sample_count<>8),sum(projection),sum(inbound)
      +coalesce((SELECT sum(remaining) FROM deliveries WHERE deliveries.day=today),0),
      coalesce((SELECT sum(remaining) FROM deliveries WHERE deliveries.day IS NULL OR deliveries.day<today),0),
      greatest(0,-min(before_delivery)),
      jsonb_agg(jsonb_build_object('day',day,'sample_count',sample_count,
        'projected_usage',CASE WHEN sample_count=8 THEN projection END,'expected_receipts',inbound) ORDER BY day)
    INTO missing,demand,expected,undated,shortage,evidence FROM balances;
  result := jsonb_build_object('status','insufficient_history','supplier',terms.supplier,'unit',item.unit,
    'stock',item.current_stock,'safety_stock',safety,'safety_source',CASE WHEN terms.safety_stock IS NULL THEN 'minimum' ELSE 'supplier_terms' END,
    'today',today,'arrival',arrival,'expected_receipts',expected,'undated_receipts',undated,
    'lead_days',terms.lead_days,'pack_quantity',terms.pack_quantity,'minimum_quantity',terms.minimum_quantity,
    'price_per_pack',terms.price_per_pack,'max_receipt_stock',terms.max_receipt_stock,'daily',evidence);
  IF missing>0 THEN RETURN result; END IF;
  gap := greatest(0,demand+safety-item.current_stock-expected);
  packs := CASE WHEN gap=0 THEN 0 ELSE ceil(greatest(gap,terms.minimum_quantity)/terms.pack_quantity) END;
  proposed := packs*terms.pack_quantity;
  result := result || jsonb_build_object('status',CASE
      WHEN gap=0 THEN 'covered'
      WHEN undated>0 THEN 'check_deliveries'
      WHEN proposed>9999999999.99 OR packs*terms.price_per_pack>9999999999.99 THEN 'order_limit'
      WHEN terms.max_receipt_stock IS NOT NULL AND item.current_stock+expected-demand+proposed>terms.max_receipt_stock THEN 'spoilage_risk'
      ELSE 'ready' END,
    'projected_usage',demand,'gap',gap,'packs',packs,'quantity',proposed,
    'total_price',packs*terms.price_per_pack,'early_shortage',shortage);
  RETURN result || jsonb_build_object('quote_token',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
END $$;

CREATE FUNCTION public.serverai_confirm_planned_purchase(p_restaurant uuid,p_item text,p_request uuid,p_quote_token text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE existing public.purchase_orders%ROWTYPE; current_quote jsonb; new_id text;
BEGIN
  IF p_request IS NULL OR p_quote_token IS NULL OR p_quote_token !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'A confirmed quote is required' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  PERFORM haysa_private.require_purchase_planner(p_restaurant,p_item);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text,7));
  SELECT * INTO existing FROM public.purchase_orders WHERE planning_request_id=p_request;
  IF FOUND THEN
    IF existing.restaurant_id=p_restaurant AND existing.inventory_item_id=p_item
      AND existing.planning_snapshot->>'quote_token'=p_quote_token THEN
      RETURN existing.id::text;
    END IF;
    RAISE EXCEPTION 'Purchase request already used' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.inventory_items WHERE restaurant_id=p_restaurant AND id=p_item FOR UPDATE;
  current_quote := public.serverai_purchase_recommendation(p_restaurant,p_item);
  IF current_quote->>'status' IS DISTINCT FROM 'ready' OR current_quote->>'quote_token' IS DISTINCT FROM p_quote_token THEN
    RAISE EXCEPTION 'Purchase recommendation changed or cannot be ordered' USING ERRCODE='40001';
  END IF;
  INSERT INTO public.purchase_orders (restaurant_id,inventory_item_id,supplier,quantity,total_price,status,
    expected_delivery_on,planning_request_id,planning_snapshot)
  VALUES (p_restaurant,p_item,current_quote->>'supplier',(current_quote->>'quantity')::numeric,
    (current_quote->>'total_price')::numeric,'Placed',(current_quote->>'arrival')::date,p_request,current_quote)
  RETURNING id::text INTO new_id;
  RETURN new_id;
END $$;

CREATE FUNCTION public.serverai_confirm_purchase_delivery_date(p_restaurant uuid,p_purchase text,p_expected date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE purchase public.purchase_orders%ROWTYPE; today date;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  IF NOT haysa_private.is_manager(p_restaurant) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO purchase FROM public.purchase_orders
    WHERE restaurant_id=p_restaurant AND id::text=p_purchase AND status='Placed' AND receiving_enabled FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Open purchase unavailable' USING ERRCODE='42501'; END IF;
  PERFORM haysa_private.require_purchase_planner(p_restaurant,purchase.inventory_item_id);
  PERFORM 1 FROM public.inventory_items WHERE restaurant_id=p_restaurant AND id=purchase.inventory_item_id FOR UPDATE;
  SELECT (statement_timestamp() AT TIME ZONE attendance_timezone)::date INTO today
    FROM public.restaurants WHERE id=p_restaurant;
  IF p_expected IS NULL OR p_expected<today THEN
    RAISE EXCEPTION 'A current or future confirmed date is required' USING ERRCODE='22023';
  END IF;
  UPDATE public.purchase_orders SET expected_delivery_on=p_expected WHERE id=purchase.id;
END $$;

REVOKE ALL ON FUNCTION public.serverai_supplier_terms(uuid,text),
  public.serverai_save_supplier_terms(uuid,text,text,integer,numeric,numeric,numeric,numeric,numeric),
  public.serverai_purchase_recommendation(uuid,text),public.serverai_confirm_planned_purchase(uuid,text,uuid,text),
  public.serverai_confirm_purchase_delivery_date(uuid,text,date)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_supplier_terms(uuid,text),
  public.serverai_save_supplier_terms(uuid,text,text,integer,numeric,numeric,numeric,numeric,numeric),
  public.serverai_purchase_recommendation(uuid,text),public.serverai_confirm_planned_purchase(uuid,text,uuid,text),
  public.serverai_confirm_purchase_delivery_date(uuid,text,date)
  TO authenticated;
COMMIT;

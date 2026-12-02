BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging' OR current_user<>'postgres'
    OR to_regprocedure('haysa_private.require_purchase_planner(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Stock lots require verified staging purchasing';
  END IF;
END $$;

CREATE TABLE haysa_private.inventory_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  item_id text NOT NULL REFERENCES public.inventory_items(id),
  lot_code text NOT NULL CHECK (length(lot_code) BETWEEN 1 AND 120),
  expires_on date,
  received_on timestamptz NOT NULL DEFAULT clock_timestamp(),
  quantity numeric NOT NULL CHECK (quantity BETWEEN 0 AND 9999999999.99),
  receipt_request_id uuid NOT NULL UNIQUE REFERENCES haysa_private.purchase_deliveries(request_id)
);
CREATE INDEX serverai_lots_item_expiry ON haysa_private.inventory_lots(restaurant_id,item_id,expires_on,received_on,id)
  WHERE quantity>0;
CREATE TABLE haysa_private.inventory_lot_movements (
  movement_id uuid NOT NULL REFERENCES public.inventory_movements(id),
  lot_id uuid NOT NULL REFERENCES haysa_private.inventory_lots(id),
  delta numeric NOT NULL CHECK (delta<>0),
  note text,
  actor_id uuid,
  PRIMARY KEY (movement_id,lot_id)
);
ALTER TABLE haysa_private.inventory_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.inventory_lot_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.inventory_lots,haysa_private.inventory_lot_movements FROM PUBLIC,anon,authenticated;

CREATE FUNCTION haysa_private.allocate_inventory_lots() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE lot record; remaining numeric; portion numeric; today date; expired numeric; balance numeric;
BEGIN
  IF NEW.reason='Lot spoilage' THEN RETURN NEW; END IF;
  IF NEW.reason='Order recipe reversal' THEN
    FOR lot IN
      SELECT l.lot_id,-l.delta AS restored FROM haysa_private.order_consumption c
      JOIN haysa_private.inventory_lot_movements l ON l.movement_id=c.consumed_movement_id
      WHERE c.order_id=NEW.order_id AND c.restaurant_id=NEW.restaurant_id AND c.inventory_item_id=NEW.inventory_item_id
    LOOP
      UPDATE haysa_private.inventory_lots SET quantity=quantity+lot.restored WHERE id=lot.lot_id;
      INSERT INTO haysa_private.inventory_lot_movements(movement_id,lot_id,delta,actor_id)
        VALUES(NEW.id,lot.lot_id,lot.restored,haysa_private.request_user_id());
    END LOOP;
    RETURN NEW;
  END IF;
  IF NEW.quantity_change>=0 THEN RETURN NEW; END IF;
  SELECT (statement_timestamp() AT TIME ZONE attendance_timezone)::date INTO today
    FROM public.restaurants WHERE id=NEW.restaurant_id;
  IF NEW.reason='Order recipe consumption' THEN
    SELECT coalesce(sum(quantity),0) INTO expired FROM haysa_private.inventory_lots
      WHERE restaurant_id=NEW.restaurant_id AND item_id=NEW.inventory_item_id AND expires_on<today;
    -- The recipe trigger has already reduced the item balance before inserting the movement.
    SELECT current_stock INTO balance FROM public.inventory_items WHERE id=NEW.inventory_item_id;
    IF balance<expired THEN
      RAISE EXCEPTION 'Unexpired stock is insufficient' USING ERRCODE='23514';
    END IF;
  END IF;
  remaining := -NEW.quantity_change;
  FOR lot IN SELECT id,quantity FROM haysa_private.inventory_lots
    WHERE restaurant_id=NEW.restaurant_id AND item_id=NEW.inventory_item_id AND quantity>0
      AND (NEW.reason<>'Order recipe consumption' OR expires_on IS NULL OR expires_on>=today)
    ORDER BY expires_on NULLS LAST,received_on,id FOR UPDATE
  LOOP
    portion := least(lot.quantity,remaining);
    UPDATE haysa_private.inventory_lots SET quantity=quantity-portion WHERE id=lot.id;
    INSERT INTO haysa_private.inventory_lot_movements(movement_id,lot_id,delta,actor_id)
      VALUES(NEW.id,lot.id,-portion,haysa_private.request_user_id());
    remaining := remaining-portion;
    EXIT WHEN remaining=0;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.allocate_inventory_lots() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER serverai_allocate_inventory_lots AFTER INSERT ON public.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION haysa_private.allocate_inventory_lots();

CREATE FUNCTION public.serverai_receive_delivery_lot(p_restaurant uuid,p_purchase text,p_quantity numeric,
  p_request uuid,p_code text,p_expires date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE delivery haysa_private.purchase_deliveries%ROWTYPE; lot haysa_private.inventory_lots%ROWTYPE;
  purchase public.purchase_orders%ROWTYPE; new_lot uuid; today date;
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant) THEN RAISE EXCEPTION 'Manager required' USING ERRCODE='42501'; END IF;
  IF p_request IS NULL OR p_code IS NULL OR length(trim(p_code)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Lot code and request ID required' USING ERRCODE='22023';
  END IF;
  SELECT * INTO purchase FROM public.purchase_orders WHERE restaurant_id=p_restaurant AND id::text=p_purchase FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase unavailable' USING ERRCODE='42501'; END IF;
  PERFORM haysa_private.require_purchase_planner(p_restaurant,purchase.inventory_item_id);
  SELECT * INTO lot FROM haysa_private.inventory_lots WHERE receipt_request_id=p_request;
  IF FOUND THEN
    IF (lot.lot_code,lot.expires_on) IS DISTINCT FROM (trim(p_code),p_expires) THEN
      RAISE EXCEPTION 'Lot receipt request already used' USING ERRCODE='22023';
    END IF;
    PERFORM public.serverai_receive_purchase_delivery(p_restaurant,p_purchase,p_quantity,p_request);
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM haysa_private.purchase_deliveries WHERE request_id=p_request) THEN
    RAISE EXCEPTION 'An earlier untracked receipt cannot be tagged retroactively' USING ERRCODE='22023';
  END IF;
  SELECT (statement_timestamp() AT TIME ZONE attendance_timezone)::date INTO today FROM public.restaurants WHERE id=p_restaurant;
  IF p_expires IS NOT NULL AND (NOT isfinite(p_expires) OR p_expires<today) THEN
    RAISE EXCEPTION 'Enter a current or future expiry date' USING ERRCODE='22023';
  END IF;
  PERFORM public.serverai_receive_purchase_delivery(p_restaurant,p_purchase,p_quantity,p_request);
  SELECT * INTO STRICT delivery FROM haysa_private.purchase_deliveries WHERE request_id=p_request;
  INSERT INTO haysa_private.inventory_lots(restaurant_id,item_id,lot_code,expires_on,quantity,receipt_request_id)
    VALUES(p_restaurant,purchase.inventory_item_id,trim(p_code),p_expires,p_quantity,p_request) RETURNING id INTO new_lot;
  INSERT INTO haysa_private.inventory_lot_movements(movement_id,lot_id,delta,actor_id)
    VALUES(delivery.movement_id,new_lot,p_quantity,haysa_private.request_user_id());
END $$;

CREATE FUNCTION public.serverai_record_lot_spoilage(p_restaurant uuid,p_item text,p_lot uuid,
  p_quantity numeric,p_note text,p_request uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.inventory_items%ROWTYPE; lot haysa_private.inventory_lots%ROWTYPE;
  prior haysa_private.inventory_lot_movements%ROWTYPE; actor uuid:=haysa_private.request_user_id();
BEGIN
  PERFORM haysa_private.require_purchase_planner(p_restaurant,p_item);
  IF p_request IS NULL OR p_quantity IS NULL OR p_quantity NOT BETWEEN 0.000001 AND 9999999999.99
     OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'A positive quantity, reason and request ID are required' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text,9));
  SELECT * INTO item FROM public.inventory_items WHERE restaurant_id=p_restaurant AND id=p_item FOR UPDATE;
  SELECT * INTO lot FROM haysa_private.inventory_lots WHERE id=p_lot AND restaurant_id=p_restaurant AND item_id=p_item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lot unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO prior FROM haysa_private.inventory_lot_movements WHERE movement_id=p_request AND lot_id=p_lot;
  IF FOUND THEN
    IF (prior.delta,prior.note,prior.actor_id) IS DISTINCT FROM (-p_quantity,trim(p_note),actor) THEN
      RAISE EXCEPTION 'Spoilage request already used' USING ERRCODE='22023';
    END IF;
    RETURN;
  END IF;
  IF p_quantity>least(lot.quantity,item.current_stock) THEN
    RAISE EXCEPTION 'Spoilage exceeds remaining lot stock' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.inventory_movements(id,restaurant_id,inventory_item_id,quantity_change,reason)
    VALUES(p_request,p_restaurant,p_item,-p_quantity,'Lot spoilage');
  UPDATE haysa_private.inventory_lots SET quantity=quantity-p_quantity WHERE id=p_lot;
  UPDATE public.inventory_items SET current_stock=item.current_stock-p_quantity,
    status=CASE WHEN item.current_stock-p_quantity=0 THEN 'Out of Stock'
                WHEN item.current_stock-p_quantity<=item.min_stock THEN 'Low Stock' ELSE 'In Stock' END,
    updated_at=clock_timestamp() WHERE id=p_item AND restaurant_id=p_restaurant;
  INSERT INTO haysa_private.inventory_lot_movements(movement_id,lot_id,delta,note,actor_id)
    VALUES(p_request,p_lot,-p_quantity,trim(p_note),actor);
END $$;

CREATE FUNCTION public.serverai_inventory_lots(p_restaurant uuid,p_item text)
RETURNS TABLE(id uuid,lot_code text,expires_on date,quantity numeric,expired boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE today date;
BEGIN
  PERFORM haysa_private.require_purchase_planner(p_restaurant,p_item);
  SELECT (statement_timestamp() AT TIME ZONE attendance_timezone)::date INTO today FROM public.restaurants WHERE restaurants.id=p_restaurant;
  RETURN QUERY SELECT l.id,l.lot_code,l.expires_on,l.quantity,coalesce(l.expires_on<today,false)
    FROM haysa_private.inventory_lots l WHERE l.restaurant_id=p_restaurant AND l.item_id=p_item AND l.quantity>0
    ORDER BY l.expires_on NULLS LAST,l.received_on,l.id;
END $$;

CREATE FUNCTION public.serverai_inventory_lot_history(p_restaurant uuid,p_item text)
RETURNS TABLE (movement_id uuid,lot_code text,quantity_change numeric,reason text,note text,recorded_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM haysa_private.require_purchase_planner(p_restaurant,p_item);
  RETURN QUERY SELECT m.id,l.lot_code,a.delta,m.reason,a.note,m.created_at
    FROM haysa_private.inventory_lots l JOIN haysa_private.inventory_lot_movements a ON a.lot_id=l.id
    JOIN public.inventory_movements m ON m.id=a.movement_id AND m.restaurant_id=l.restaurant_id AND m.inventory_item_id=l.item_id
    WHERE l.restaurant_id=p_restaurant AND l.item_id=p_item
    ORDER BY m.created_at DESC,m.id,l.id LIMIT 50;
END $$;

-- Keep the existing quote, confirmation and lock protocol. Exclude only
-- stock known to have expired and disclose stock that may expire in transit.
DO $$
DECLARE definition text := pg_get_functiondef('public.serverai_purchase_recommendation(uuid,text)'::regprocedure);
BEGIN
  IF strpos(definition,'arrival := today+horizon_days;')=0
    OR strpos(definition,'''stock'',item.current_stock,''safety_stock''')=0
    OR strpos(definition,'evidence jsonb; result jsonb;')=0 THEN
    RAISE EXCEPTION 'Purchase recommendation definition differs from the reviewed migration';
  END IF;
  definition := replace(definition,'evidence jsonb; result jsonb;',
    'evidence jsonb; result jsonb; expired_stock numeric; expiring_stock numeric;');
  definition := replace(definition,'arrival := today+horizon_days;',
    'arrival := today+horizon_days;
     SELECT coalesce(sum(l.quantity) FILTER (WHERE l.expires_on<today),0),
       coalesce(sum(l.quantity) FILTER (WHERE l.expires_on>=today AND l.expires_on<arrival),0)
       INTO expired_stock,expiring_stock FROM haysa_private.inventory_lots l
       WHERE l.restaurant_id=p_restaurant AND l.item_id=p_item AND l.quantity>0;
     item.current_stock := greatest(0,item.current_stock-expired_stock);');
  definition := replace(definition,'''stock'',item.current_stock,''safety_stock''',
    '''stock'',item.current_stock,''expired_stock'',expired_stock,''expiring_stock'',expiring_stock,''safety_stock''');
  EXECUTE definition;
END $$;

REVOKE ALL ON FUNCTION public.serverai_receive_delivery_lot(uuid,text,numeric,uuid,text,date),
  public.serverai_record_lot_spoilage(uuid,text,uuid,numeric,text,uuid),public.serverai_inventory_lots(uuid,text),
  public.serverai_inventory_lot_history(uuid,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_receive_delivery_lot(uuid,text,numeric,uuid,text,date),
  public.serverai_record_lot_spoilage(uuid,text,uuid,numeric,text,uuid),public.serverai_inventory_lots(uuid,text),
  public.serverai_inventory_lot_history(uuid,text)
  TO authenticated;
COMMIT;

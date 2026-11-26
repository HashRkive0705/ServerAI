-- Apply after serverai-integration.sql on isolated staging.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regprocedure('public.serverai_seat_waitlist(uuid,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Inventory receipts require the isolated ServerAI staging overlay';
  END IF;
END $$;

CREATE FUNCTION public.serverai_receive_inventory(
  p_restaurant_id uuid, p_item_id text, p_quantity numeric, p_request_id uuid
)
RETURNS TABLE (id text, current_stock numeric, min_stock numeric, status text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  item public.inventory_items%ROWTYPE;
  movement public.inventory_movements%ROWTYPE;
  new_stock numeric;
BEGIN
  IF NOT haysa_private.is_staff(p_restaurant_id) THEN
    RAISE EXCEPTION 'Staff membership required' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR p_quantity IS NULL OR p_quantity <= 0
     OR p_quantity::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'A request ID and positive finite receipt quantity are required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text, 2));
  SELECT * INTO item FROM public.inventory_items i
    WHERE i.restaurant_id = p_restaurant_id AND i.id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item is unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO movement FROM public.inventory_movements m WHERE m.id = p_request_id;
  IF FOUND THEN
    IF movement.restaurant_id IS DISTINCT FROM p_restaurant_id
       OR movement.inventory_item_id IS DISTINCT FROM p_item_id
       OR movement.quantity_change IS DISTINCT FROM p_quantity
       OR movement.reason IS DISTINCT FROM 'Manual restock' THEN
      RAISE EXCEPTION 'Receipt request ID already used' USING ERRCODE = '22023';
    END IF;
  ELSE
    new_stock := item.current_stock + p_quantity;
    INSERT INTO public.inventory_movements (id, restaurant_id, inventory_item_id, quantity_change, reason)
    VALUES (p_request_id, p_restaurant_id, p_item_id, p_quantity, 'Manual restock');
    UPDATE public.inventory_items i
    SET current_stock = new_stock,
        status = CASE WHEN new_stock <= 0 THEN 'Out of Stock'
                      WHEN new_stock <= item.min_stock THEN 'Low Stock'
                      ELSE 'In Stock' END,
        updated_at = now()
    WHERE i.restaurant_id = p_restaurant_id AND i.id = p_item_id
    RETURNING i.* INTO item;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Inventory update was denied' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN QUERY SELECT item.id, item.current_stock, item.min_stock, item.status;
END;
$$;
REVOKE ALL ON FUNCTION public.serverai_receive_inventory(uuid,text,numeric,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.serverai_receive_inventory(uuid,text,numeric,uuid) TO authenticated;
COMMIT;

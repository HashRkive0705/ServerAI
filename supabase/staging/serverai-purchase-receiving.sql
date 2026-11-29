-- Apply after serverai-inventory-receipts.sql on isolated staging.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regprocedure('public.serverai_receive_inventory(uuid,text,numeric,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Purchase receiving requires the isolated inventory receipts migration';
  END IF;
END $$;

-- The old placement UI could already have raised stock. Only future orders
-- enter the new receiving queue. Operators must reconcile historical orders.
ALTER TABLE public.purchase_orders ADD COLUMN receiving_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.purchase_orders ALTER COLUMN receiving_enabled SET DEFAULT true;
REVOKE INSERT, UPDATE ON public.purchase_orders FROM PUBLIC, anon, authenticated;
GRANT INSERT (restaurant_id, inventory_item_id, supplier, quantity, total_price, status),
      UPDATE (status) ON public.purchase_orders TO authenticated;
CREATE POLICY purchase_item_same_restaurant ON public.purchase_orders AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.inventory_items i WHERE i.id = inventory_item_id
      AND i.restaurant_id = purchase_orders.restaurant_id)
  );
CREATE TABLE haysa_private.purchase_receipts (
  purchase_order_id text PRIMARY KEY,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  movement_id uuid NOT NULL UNIQUE REFERENCES public.inventory_movements(id),
  received_by uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE haysa_private.purchase_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.purchase_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON haysa_private.purchase_receipts TO authenticated;
CREATE POLICY purchase_receipts_staff_read ON haysa_private.purchase_receipts FOR SELECT TO authenticated
  USING (haysa_private.is_staff(restaurant_id));
CREATE POLICY purchase_receipts_manager_insert ON haysa_private.purchase_receipts FOR INSERT TO authenticated
  WITH CHECK (haysa_private.is_manager(restaurant_id) AND received_by = auth.uid());

CREATE FUNCTION public.serverai_pending_purchases(p_restaurant_id uuid)
RETURNS TABLE (id text, inventory_item_id text, supplier text, quantity numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT p.id::text, p.inventory_item_id::text, p.supplier::text, p.quantity::numeric
  FROM public.purchase_orders p
  WHERE p.restaurant_id = p_restaurant_id AND p.status = 'Placed' AND p.receiving_enabled
    AND haysa_private.is_staff(p_restaurant_id)
    AND NOT EXISTS (SELECT 1 FROM haysa_private.purchase_receipts r
      WHERE r.restaurant_id = p_restaurant_id AND r.purchase_order_id = p.id::text)
  ORDER BY p.id
$$;

CREATE FUNCTION public.serverai_receive_purchase(p_restaurant_id uuid, p_purchase_id text)
RETURNS TABLE (id text, current_stock numeric, min_stock numeric, status text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  purchase public.purchase_orders%ROWTYPE;
  stock record;
  movement uuid;
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant_id) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO purchase FROM public.purchase_orders p
    WHERE p.restaurant_id = p_restaurant_id AND p.id::text = p_purchase_id FOR UPDATE;
  IF NOT FOUND OR NOT purchase.receiving_enabled THEN
    RAISE EXCEPTION 'Purchase is unavailable for receiving' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM haysa_private.purchase_receipts r
    WHERE r.restaurant_id = p_restaurant_id AND r.purchase_order_id = p_purchase_id) THEN
    RETURN QUERY SELECT i.id, i.current_stock, i.min_stock, i.status FROM public.inventory_items i
      WHERE i.restaurant_id = p_restaurant_id AND i.id = purchase.inventory_item_id;
    RETURN;
  END IF;
  IF purchase.status IS DISTINCT FROM 'Placed' THEN
    RAISE EXCEPTION 'Purchase is unavailable for receiving' USING ERRCODE = '22023';
  END IF;

  movement := gen_random_uuid();
  SELECT * INTO STRICT stock FROM public.serverai_receive_inventory(
    p_restaurant_id, purchase.inventory_item_id, purchase.quantity, movement);
  UPDATE public.inventory_movements m SET reason = 'Purchase order receipt'
    WHERE m.id = movement AND m.restaurant_id = p_restaurant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Movement update was denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO haysa_private.purchase_receipts (purchase_order_id, restaurant_id, movement_id, received_by)
  VALUES (p_purchase_id, p_restaurant_id, movement, auth.uid());
  RETURN QUERY SELECT stock.id, stock.current_stock, stock.min_stock, stock.status;
END $$;
REVOKE ALL ON FUNCTION public.serverai_pending_purchases(uuid), public.serverai_receive_purchase(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.serverai_pending_purchases(uuid), public.serverai_receive_purchase(uuid,text) TO authenticated;
COMMIT;

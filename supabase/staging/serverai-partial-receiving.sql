-- Apply after audited stock reconciliation on isolated staging.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regclass('haysa_private.stock_counts') IS NULL THEN
    RAISE EXCEPTION 'Partial receiving requires isolated staging stock reconciliation';
  END IF;
END $$;

CREATE TABLE haysa_private.purchase_deliveries (
  request_id uuid PRIMARY KEY,
  movement_id uuid NOT NULL UNIQUE REFERENCES public.inventory_movements(id),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  quantity numeric NOT NULL CHECK (quantity > 0 AND quantity::text NOT IN ('NaN','Infinity')),
  received_by uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
-- Match the source key type so the migration also composes with older local fixtures.
DO $$
DECLARE key_type text;
BEGIN
  SELECT format_type(atttypid, atttypmod) INTO STRICT key_type
  FROM pg_catalog.pg_attribute
  WHERE attrelid = 'public.purchase_orders'::regclass AND attname = 'id';
  EXECUTE format('ALTER TABLE haysa_private.purchase_deliveries ADD COLUMN purchase_order_id %s NOT NULL REFERENCES public.purchase_orders(id)', key_type);
END $$;
CREATE INDEX purchase_deliveries_order ON haysa_private.purchase_deliveries (purchase_order_id);
ALTER TABLE haysa_private.purchase_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.purchase_deliveries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON haysa_private.purchase_deliveries TO authenticated;
CREATE POLICY purchase_deliveries_staff_read ON haysa_private.purchase_deliveries FOR SELECT TO authenticated
  USING (haysa_private.is_staff(restaurant_id));

-- A legacy full receipt uses the same purchase row lock. Reject it after any
-- partial delivery so its earlier stock update rolls back with the receipt.
CREATE FUNCTION haysa_private.guard_legacy_purchase_receipt() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM haysa_private.purchase_deliveries d
             WHERE d.purchase_order_id::text = NEW.purchase_order_id) THEN
    RAISE EXCEPTION 'Purchase already has partial deliveries' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.guard_legacy_purchase_receipt() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_legacy_purchase_receipt BEFORE INSERT ON haysa_private.purchase_receipts
FOR EACH ROW EXECUTE FUNCTION haysa_private.guard_legacy_purchase_receipt();

CREATE OR REPLACE FUNCTION public.serverai_pending_purchases(p_restaurant_id uuid)
RETURNS TABLE (id text, inventory_item_id text, supplier text, quantity numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT p.id::text, p.inventory_item_id::text, p.supplier::text, pending.quantity
  FROM public.purchase_orders p
  CROSS JOIN LATERAL (SELECT p.quantity - coalesce(sum(d.quantity), 0) AS quantity
    FROM haysa_private.purchase_deliveries d WHERE d.purchase_order_id = p.id) pending
  WHERE p.restaurant_id = p_restaurant_id AND p.status = 'Placed' AND p.receiving_enabled
    AND pending.quantity > 0 AND haysa_private.is_staff(p_restaurant_id)
    AND NOT EXISTS (SELECT 1 FROM haysa_private.purchase_receipts r
      WHERE r.restaurant_id = p_restaurant_id AND r.purchase_order_id = p.id::text)
  ORDER BY p.id
$$;

CREATE FUNCTION public.serverai_receive_purchase_delivery(
  p_restaurant_id uuid, p_purchase_id text, p_quantity numeric, p_request_id uuid
)
RETURNS TABLE (id text, current_stock numeric, min_stock numeric, status text, remaining_quantity numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  purchase public.purchase_orders%ROWTYPE;
  prior haysa_private.purchase_deliveries%ROWTYPE;
  balance numeric;
  movement_id uuid;
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant_id) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR p_quantity IS NULL OR p_quantity <= 0
     OR p_quantity::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'A request ID and positive finite delivery quantity are required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO purchase FROM public.purchase_orders p
    WHERE p.restaurant_id = p_restaurant_id AND p.id::text = p_purchase_id FOR UPDATE;
  IF NOT FOUND OR NOT purchase.receiving_enabled THEN
    RAISE EXCEPTION 'Purchase is unavailable for receiving' USING ERRCODE = '22023';
  END IF;
  SELECT purchase.quantity - coalesce(sum(d.quantity), 0) INTO balance
    FROM haysa_private.purchase_deliveries d WHERE d.purchase_order_id = purchase.id;
  SELECT * INTO prior FROM haysa_private.purchase_deliveries d WHERE d.request_id = p_request_id;
  IF FOUND THEN
    IF (prior.purchase_order_id::text, prior.quantity, prior.received_by)
       IS DISTINCT FROM (p_purchase_id, p_quantity, auth.uid()) THEN
      RAISE EXCEPTION 'Delivery request ID already used' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF purchase.status IS DISTINCT FROM 'Placed' OR p_quantity > balance
       OR balance IS NULL OR balance::text IN ('NaN','Infinity','-Infinity') OR EXISTS (
      SELECT 1 FROM haysa_private.purchase_receipts r WHERE r.purchase_order_id = purchase.id::text
    ) THEN
      RAISE EXCEPTION 'Delivery exceeds the remaining quantity or is unavailable' USING ERRCODE = '22023';
    END IF;
    -- Use a dedicated movement ID so a concurrent manual receipt with the same
    -- client request ID can never be mistaken for this purchase delivery.
    movement_id := gen_random_uuid();
    PERFORM public.serverai_receive_inventory(p_restaurant_id, purchase.inventory_item_id, p_quantity, movement_id);
    UPDATE public.inventory_movements m SET reason = 'Purchase order delivery'
      WHERE m.id = movement_id AND m.restaurant_id = p_restaurant_id;
    INSERT INTO haysa_private.purchase_deliveries (request_id, movement_id, purchase_order_id, restaurant_id, quantity, received_by)
    VALUES (p_request_id, movement_id, purchase.id, p_restaurant_id, p_quantity, auth.uid());
    balance := balance - p_quantity;
  END IF;
  RETURN QUERY SELECT i.id, i.current_stock, i.min_stock, i.status, balance
    FROM public.inventory_items i WHERE i.restaurant_id = p_restaurant_id AND i.id = purchase.inventory_item_id;
END $$;
REVOKE ALL ON FUNCTION public.serverai_receive_purchase_delivery(uuid,text,numeric,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.serverai_receive_purchase_delivery(uuid,text,numeric,uuid) TO authenticated;
COMMIT;

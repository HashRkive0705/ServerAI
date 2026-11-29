-- Apply after purchase receiving on isolated staging.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regprocedure('public.serverai_receive_purchase(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Stock reconciliation requires isolated staging purchase receiving';
  END IF;
END $$;

-- The existing receipt RPCs check membership and scope every write by tenant.
-- Route browser writes through RPCs so a client cannot bypass the ledger.
ALTER FUNCTION public.serverai_receive_inventory(uuid,text,numeric,uuid) SECURITY DEFINER;
ALTER FUNCTION public.serverai_receive_purchase(uuid,text) SECURITY DEFINER;
REVOKE INSERT, UPDATE, DELETE ON public.inventory_items, public.inventory_movements,
  haysa_private.purchase_receipts FROM PUBLIC, anon, authenticated;
DROP POLICY haysa_staff_insert ON public.inventory_items;
DROP POLICY haysa_staff_update ON public.inventory_items;
DROP POLICY haysa_staff_insert ON public.inventory_movements;
DROP POLICY haysa_staff_update ON public.inventory_movements;
CREATE POLICY purchase_receipts_rpc_write ON haysa_private.purchase_receipts AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (false);

CREATE TABLE haysa_private.stock_counts (
  request_id uuid PRIMARY KEY,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  inventory_item_id text NOT NULL REFERENCES public.inventory_items(id),
  previous_stock numeric NOT NULL,
  counted_stock numeric NOT NULL,
  note text NOT NULL,
  counted_by uuid NOT NULL,
  counted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  movement_id uuid UNIQUE REFERENCES public.inventory_movements(id)
);
ALTER TABLE haysa_private.stock_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.stock_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON haysa_private.stock_counts TO authenticated;
CREATE POLICY stock_counts_manager_read ON haysa_private.stock_counts FOR SELECT TO authenticated
  USING (haysa_private.is_manager(restaurant_id));

CREATE FUNCTION public.serverai_reconcile_stock(
  p_restaurant_id uuid, p_item_id text, p_expected_stock numeric,
  p_counted_stock numeric, p_note text, p_request_id uuid
)
RETURNS TABLE (id text, current_stock numeric, min_stock numeric, status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  item public.inventory_items%ROWTYPE;
  audit haysa_private.stock_counts%ROWTYPE;
  movement uuid;
  recorded_delta numeric;
  note_text text := btrim(p_note);
  actor uuid := auth.uid();
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant_id) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR p_expected_stock IS NULL OR p_counted_stock IS NULL
     OR p_counted_stock < 0 OR p_counted_stock::text IN ('NaN','Infinity','-Infinity')
     OR note_text IS NULL OR length(note_text) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'A finite physical count, expected stock, note and request ID are required'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text, 3));
  SELECT * INTO item FROM public.inventory_items i
    WHERE i.restaurant_id = p_restaurant_id AND i.id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item is unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO audit FROM haysa_private.stock_counts c WHERE c.request_id = p_request_id;
  IF FOUND THEN
    IF (audit.restaurant_id, audit.inventory_item_id, audit.previous_stock,
        audit.counted_stock, audit.note, audit.counted_by)
       IS DISTINCT FROM (p_restaurant_id, p_item_id, p_expected_stock,
         p_counted_stock, note_text, actor) THEN
      RAISE EXCEPTION 'Stock count request ID already used' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF item.current_stock IS DISTINCT FROM p_expected_stock THEN
      RAISE EXCEPTION 'Stock changed. Refresh and verify the physical count again' USING ERRCODE = '40001';
    END IF;
    IF p_counted_stock <> item.current_stock THEN
      movement := gen_random_uuid();
      INSERT INTO public.inventory_movements (id, restaurant_id, inventory_item_id, quantity_change, reason)
      VALUES (movement, p_restaurant_id, p_item_id, p_counted_stock - item.current_stock, 'Physical stock count')
      RETURNING quantity_change INTO recorded_delta;
      UPDATE public.inventory_items i
        SET current_stock = p_counted_stock,
            status = CASE WHEN p_counted_stock = 0 THEN 'Out of Stock'
                          WHEN p_counted_stock <= item.min_stock THEN 'Low Stock'
                          ELSE 'In Stock' END,
            updated_at = clock_timestamp()
        WHERE i.restaurant_id = p_restaurant_id AND i.id = p_item_id
        RETURNING i.* INTO STRICT item;
      IF item.current_stock IS DISTINCT FROM p_counted_stock
         OR recorded_delta IS DISTINCT FROM p_counted_stock - p_expected_stock THEN
        RAISE EXCEPTION 'Physical count exceeds the stored quantity precision' USING ERRCODE = '22023';
      END IF;
    END IF;
    INSERT INTO haysa_private.stock_counts (request_id, restaurant_id, inventory_item_id,
      previous_stock, counted_stock, note, counted_by, movement_id)
    VALUES (p_request_id, p_restaurant_id, p_item_id, p_expected_stock, p_counted_stock,
      note_text, actor, movement);
  END IF;
  RETURN QUERY SELECT item.id, item.current_stock, item.min_stock, item.status;
END $$;
REVOKE ALL ON FUNCTION public.serverai_reconcile_stock(uuid,text,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.serverai_reconcile_stock(uuid,text,numeric,numeric,text,uuid) TO authenticated;
COMMIT;

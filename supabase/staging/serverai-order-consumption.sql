-- Apply after isolated staging stock reconciliation and partial receiving.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regclass('haysa_private.purchase_deliveries') IS NULL THEN
    RAISE EXCEPTION 'Order consumption requires isolated staging partial receiving';
  END IF;
END $$;

-- Recipe portions can be smaller than the legacy stock column's 0.01 unit.
-- Keep full precision so stock and the movement ledger use the same quantity.
ALTER TABLE public.inventory_items ALTER COLUMN current_stock TYPE numeric;
ALTER TABLE public.inventory_items ADD CONSTRAINT serverai_stock_quantity_range
  CHECK (abs(current_stock) <= 9999999999.99);

CREATE TABLE haysa_private.order_consumption (
  order_id text NOT NULL REFERENCES public.orders(id),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  inventory_item_id text NOT NULL REFERENCES public.inventory_items(id),
  consumed_movement_id uuid NOT NULL UNIQUE REFERENCES public.inventory_movements(id),
  reversal_movement_id uuid UNIQUE REFERENCES public.inventory_movements(id),
  PRIMARY KEY (order_id, inventory_item_id)
);
ALTER TABLE haysa_private.order_consumption ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.order_consumption FROM PUBLIC, anon, authenticated;

CREATE FUNCTION haysa_private.account_order_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  ingredient record;
  stock public.inventory_items%ROWTYPE;
  reversing boolean := false;
  stock_after numeric;
  movement uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = OLD.status THEN RETURN NEW; END IF;
    IF OLD.status::text = 'Cancelled' AND EXISTS (
      SELECT 1 FROM haysa_private.order_consumption c WHERE c.order_id = NEW.id
    ) THEN
      RAISE EXCEPTION 'An order with reversed stock cannot be reopened' USING ERRCODE = '22023';
    END IF;
    IF OLD.status::text IN ('Served','Completed') THEN
      IF NEW.status::text = 'Cancelled' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.profiles p WHERE p.id = haysa_private.request_user_id()
            AND p.restaurant_id = NEW.restaurant_id AND p.role::text IN ('admin','manager')
        ) THEN
          RAISE EXCEPTION 'Manager approval is required to cancel a completed order' USING ERRCODE = '42501';
        END IF;
        reversing := true;
      ELSIF NEW.status::text IN ('Served','Completed') THEN
        RETURN NEW;
      ELSE
        RAISE EXCEPTION 'A completed order cannot return to preparation' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;
  IF NOT reversing AND NEW.status::text NOT IN ('Served','Completed') THEN RETURN NEW; END IF;

  IF NOT reversing THEN
    -- Imported orders without stable menu IDs do not provide a reliable recipe mapping.
    IF jsonb_typeof(NEW.items) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Order items must be an array' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.items) line
      LEFT JOIN public.menu_items m ON m.id = line->>'menuItemId' AND m.restaurant_id = NEW.restaurant_id
      WHERE line ? 'menuItemId' AND (m.id IS NULL OR CASE
        WHEN jsonb_typeof(line->'quantity') = 'number' THEN
          (line->>'quantity')::numeric NOT BETWEEN 1 AND 10000
          OR mod((line->>'quantity')::numeric, 1) <> 0
        ELSE true END)
    ) THEN
      RAISE EXCEPTION 'Order includes an unavailable menu item or invalid quantity' USING ERRCODE = '22023';
    END IF;
  END IF;

  FOR ingredient IN
    SELECT c.inventory_item_id AS item_id, -m.quantity_change AS delta, true AS valid
    FROM haysa_private.order_consumption c
    JOIN public.inventory_movements m ON m.id = c.consumed_movement_id
    WHERE reversing AND c.order_id = NEW.id AND c.restaurant_id = NEW.restaurant_id
      AND c.reversal_movement_id IS NULL
    UNION ALL
    SELECT ri.inventory_item_id, -sum(ri.quantity * (line->>'quantity')::numeric),
      bool_and(ri.restaurant_id = NEW.restaurant_id AND i.id IS NOT NULL
        AND ri.unit = i.unit AND ri.quantity > 0 AND ri.quantity::text NOT IN ('NaN','Infinity','-Infinity'))
    FROM jsonb_array_elements(CASE WHEN reversing THEN '[]'::jsonb ELSE NEW.items END) line
    JOIN public.recipes r ON r.menu_item_id = line->>'menuItemId' AND r.restaurant_id = NEW.restaurant_id
    JOIN public.recipe_ingredients ri ON ri.recipe_id = r.id
    LEFT JOIN public.inventory_items i ON i.id = ri.inventory_item_id AND i.restaurant_id = NEW.restaurant_id
    GROUP BY ri.inventory_item_id
    ORDER BY 1
  LOOP
    IF ingredient.valid IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Recipe ingredient has an invalid quantity, unit, or restaurant' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO STRICT stock FROM public.inventory_items i
      WHERE i.id = ingredient.item_id AND i.restaurant_id = NEW.restaurant_id FOR UPDATE;
    stock_after := stock.current_stock + ingredient.delta;
    IF stock_after < 0 THEN
      RAISE EXCEPTION 'Insufficient recipe stock for %', stock.name USING ERRCODE = '23514';
    END IF;
    UPDATE public.inventory_items i SET current_stock = stock_after,
      status = CASE WHEN stock_after = 0 THEN 'Out of Stock'
                    WHEN stock_after <= i.min_stock THEN 'Low Stock' ELSE 'In Stock' END,
      updated_at = clock_timestamp()
    WHERE i.id = stock.id AND i.restaurant_id = NEW.restaurant_id;
    INSERT INTO public.inventory_movements (restaurant_id, inventory_item_id, order_id, quantity_change, reason)
    VALUES (NEW.restaurant_id, stock.id, NEW.id, ingredient.delta,
      CASE WHEN reversing THEN 'Order recipe reversal' ELSE 'Order recipe consumption' END)
    RETURNING id INTO movement;
    IF reversing THEN
      UPDATE haysa_private.order_consumption SET reversal_movement_id = movement
      WHERE order_id = NEW.id AND inventory_item_id = stock.id;
    ELSE
      INSERT INTO haysa_private.order_consumption (order_id, restaurant_id, inventory_item_id, consumed_movement_id)
      VALUES (NEW.id, NEW.restaurant_id, stock.id, movement);
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.account_order_stock() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER serverai_account_order_stock AFTER INSERT OR UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION haysa_private.account_order_stock();

CREATE INDEX serverai_inventory_movement_reporting
ON public.inventory_movements (restaurant_id, inventory_item_id, created_at);
CREATE INDEX serverai_stock_count_reporting
ON haysa_private.stock_counts (restaurant_id, inventory_item_id, counted_at DESC, request_id DESC);

CREATE FUNCTION public.serverai_inventory_reconciliation(p_restaurant_id uuid)
RETURNS TABLE (id text, name text, unit text, current_stock numeric, net_movement numeric,
               recipe_usage numeric, last_counted_stock numeric, last_counted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant_id) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT i.id, i.name, i.unit, i.current_stock, coalesce(m.net, 0), coalesce(m.recipe, 0),
         c.counted_stock, c.counted_at
  FROM public.inventory_items i
  LEFT JOIN LATERAL (
    SELECT sum(m.quantity_change) AS net,
      -sum(m.quantity_change) FILTER (WHERE m.reason IN ('Order recipe consumption','Order recipe reversal')) AS recipe
    FROM public.inventory_movements m
    WHERE m.restaurant_id = i.restaurant_id AND m.inventory_item_id = i.id
      AND m.created_at >= now() - interval '30 days'
  ) m ON true
  LEFT JOIN LATERAL (
    SELECT c.counted_stock, c.counted_at FROM haysa_private.stock_counts c
    WHERE c.restaurant_id = i.restaurant_id AND c.inventory_item_id = i.id
    ORDER BY c.counted_at DESC, c.request_id DESC LIMIT 1
  ) c ON true
  WHERE i.restaurant_id = p_restaurant_id
  ORDER BY i.name, i.id;
END $$;
REVOKE ALL ON FUNCTION public.serverai_inventory_reconciliation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.serverai_inventory_reconciliation(uuid) TO authenticated;
COMMIT;

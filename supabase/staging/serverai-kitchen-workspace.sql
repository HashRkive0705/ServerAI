BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regprocedure('haysa_private.guard_staff_order_financials()') IS NULL THEN
    RAISE EXCEPTION 'Kitchen workspace requires verified isolated staging';
  END IF;
END $$;

CREATE FUNCTION haysa_private.is_kitchen_actor() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles
    WHERE id=haysa_private.request_user_id() AND role::text='kitchen')
$$;
REVOKE ALL ON FUNCTION haysa_private.is_kitchen_actor() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION haysa_private.is_kitchen_actor() TO authenticated;

DO $$
DECLARE relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['orders','guests','reservations','tables',
    'waitlist_entries','menu_items','recipes','recipe_ingredients','inventory_items',
    'inventory_movements','purchase_orders','staff','staff_attendance','ai_insights'] LOOP
    EXECUTE format('CREATE POLICY serverai_floor_roles ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT haysa_private.is_kitchen_actor())) WITH CHECK (NOT (SELECT haysa_private.is_kitchen_actor()))', relation_name);
  END LOOP;
  FOREACH relation_name IN ARRAY ARRAY['purchase_receipts','purchase_deliveries'] LOOP
    EXECUTE format('CREATE POLICY serverai_floor_roles ON haysa_private.%I AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT (SELECT haysa_private.is_kitchen_actor()))', relation_name);
  END LOOP;
END $$;

-- This legacy receipt RPC is SECURITY DEFINER and bypasses inventory RLS.
-- Tighten its explicit caller check without changing idempotency or accounting.
DO $$
DECLARE definition text := pg_get_functiondef('public.serverai_receive_inventory(uuid,text,numeric,uuid)'::regprocedure);
BEGIN
  IF strpos(definition, 'IF NOT haysa_private.is_staff(p_restaurant_id) THEN')=0 THEN
    RAISE EXCEPTION 'Manual inventory receipt definition differs from the reviewed migration';
  END IF;
  EXECUTE replace(replace(definition, 'IF NOT haysa_private.is_staff(p_restaurant_id) THEN',
    'IF NOT haysa_private.is_manager(p_restaurant_id) THEN'), 'Staff membership required', 'Manager membership required');
END $$;

CREATE FUNCTION haysa_private.require_kitchen_venue(p_restaurant_id uuid) RETURNS void
LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN public.restaurants r ON r.id=p.restaurant_id
    WHERE p.id=haysa_private.request_user_id() AND p.role::text='kitchen'
      AND p.restaurant_id=p_restaurant_id AND r.status='active'
  ) THEN
    RAISE EXCEPTION 'Active kitchen membership required' USING ERRCODE='42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION haysa_private.require_kitchen_venue(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.serverai_kitchen_tickets(p_restaurant_id uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM haysa_private.require_kitchen_venue(p_restaurant_id);
  RETURN QUERY SELECT jsonb_build_object('id',o.id,'table_no',o.table_no,'time',o.time,
      'status',o.status,'special_instructions',o.special_instructions,'items',
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'name',COALESCE(line->>'name','Item'),
        'quantity',COALESCE(line->'quantity',line->'qty',to_jsonb(1)),
        'completedAt',line->'completedAt') ORDER BY position)
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.items)='array'
          THEN o.items ELSE '[]'::jsonb END) WITH ORDINALITY AS i(line,position)), '[]'::jsonb))
    FROM public.orders o
    WHERE o.restaurant_id=p_restaurant_id AND o.status::text IN ('Pending','Preparing')
    ORDER BY o.id;
END $$;

CREATE FUNCTION public.serverai_kitchen_advance(p_restaurant_id uuid,p_order_id text,p_line_index integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ticket public.orders%ROWTYPE; stamp jsonb := to_jsonb(statement_timestamp());
BEGIN
  -- Serialize authorization with managed membership changes before locking the ticket.
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  PERFORM haysa_private.require_kitchen_venue(p_restaurant_id);
  SELECT * INTO ticket FROM public.orders
    WHERE restaurant_id=p_restaurant_id AND id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_line_index IS NULL AND ticket.status::text='Ready' THEN RETURN true; END IF;
  IF ticket.status::text NOT IN ('Pending','Preparing') THEN RETURN false; END IF;
  IF p_line_index IS NULL THEN
    UPDATE public.orders SET status='Ready',
      timeline=jsonb_set(COALESCE(ticket.timeline,'{}'::jsonb),'{ready}',stamp)
      WHERE id=ticket.id;
    RETURN true;
  END IF;
  IF jsonb_typeof(ticket.items) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF p_line_index < 0 OR p_line_index >= jsonb_array_length(ticket.items)
     OR jsonb_typeof(ticket.items->p_line_index) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF ticket.items->p_line_index->>'completedAt' IS NULL THEN
    UPDATE public.orders SET items=jsonb_set(ticket.items,ARRAY[p_line_index::text,'completedAt'],stamp)
      WHERE id=ticket.id;
  END IF;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.serverai_kitchen_tickets(uuid),public.serverai_kitchen_advance(uuid,text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_kitchen_tickets(uuid),public.serverai_kitchen_advance(uuid,text,integer)
  TO authenticated;
COMMIT;

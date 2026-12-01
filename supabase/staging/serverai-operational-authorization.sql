BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regclass('haysa_private.venue_owners') IS NULL THEN
    RAISE EXCEPTION 'Operational authorization requires verified isolated staging';
  END IF;
END $$;

-- Keep the profile update and grant removal atomic with branch switching.
CREATE FUNCTION haysa_private.revoke_venue_owner(p_user_id uuid, p_restaurant_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE selected uuid; replacement uuid;
BEGIN
  IF current_user <> 'postgres' OR session_user <> current_user OR auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Database operator required' USING ERRCODE='42501';
  END IF;
  SELECT restaurant_id INTO selected FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  DELETE FROM haysa_private.venue_owners WHERE owner_id=p_user_id AND restaurant_id=p_restaurant_id;
  IF NOT FOUND THEN RETURN; END IF;
  IF selected=p_restaurant_id THEN
    SELECT r.id INTO replacement
      FROM haysa_private.venue_owners o JOIN public.restaurants r ON r.id=o.restaurant_id
      WHERE o.owner_id=p_user_id AND r.status='active' ORDER BY r.id LIMIT 1;
    IF replacement IS NULL THEN
      UPDATE public.profiles SET role='customer',restaurant_id=NULL WHERE id=p_user_id;
    ELSE
      UPDATE public.profiles SET restaurant_id=replacement WHERE id=p_user_id;
    END IF;
  END IF;
  INSERT INTO haysa_private.venue_access_audit(restaurant_id,subject_id,action,assigned_role)
    VALUES(p_restaurant_id,p_user_id,'owner_revoked','owner');
END $$;
REVOKE ALL ON FUNCTION haysa_private.revoke_venue_owner(uuid,uuid) FROM PUBLIC, anon, authenticated;

-- Constrain existing permissive policies while preserving their tenant checks.
DO $$
DECLARE relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['menu_items','recipes','recipe_ingredients',
    'purchase_orders','inventory_items','inventory_movements','ai_insights'] LOOP
    EXECUTE format('CREATE POLICY serverai_management_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (haysa_private.is_manager(restaurant_id))', relation_name);
    EXECUTE format('CREATE POLICY serverai_management_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (haysa_private.is_manager(restaurant_id)) WITH CHECK (haysa_private.is_manager(restaurant_id))', relation_name);
  END LOOP;
  FOREACH relation_name IN ARRAY ARRAY['staff','staff_attendance'] LOOP
    EXECUTE format('CREATE POLICY serverai_management_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING (haysa_private.is_manager(restaurant_id))', relation_name);
  END LOOP;
END $$;
CREATE POLICY serverai_management_settings ON public.restaurants AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (haysa_private.is_manager(id)) WITH CHECK (haysa_private.is_manager(id));

CREATE FUNCTION haysa_private.guard_staff_order_financials() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor_role text; line jsonb; unit_price numeric; expected_total numeric := 0;
BEGIN
  SELECT role::text INTO actor_role FROM public.profiles
    WHERE id=haysa_private.request_user_id() AND restaurant_id=NEW.restaurant_id;
  IF actor_role IS DISTINCT FROM 'staff' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF (NEW.total, NEW.payment_status, NEW.payment_method, NEW.items)
        IS DISTINCT FROM (OLD.total, OLD.payment_status, OLD.payment_method, OLD.items) THEN
      RAISE EXCEPTION 'Staff cannot change ticket pricing, items or payment' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.payment_status IS DISTINCT FROM 'Unpaid' OR NEW.payment_method IS NOT NULL
     OR NEW.status::text IS DISTINCT FROM 'Pending' THEN
    RAISE EXCEPTION 'Staff may only open unpaid pending tickets' USING ERRCODE='42501';
  END IF;
  -- An idempotent insert can replay after menu prices have changed.
  IF EXISTS (SELECT 1 FROM public.orders WHERE id=NEW.id AND restaurant_id=NEW.restaurant_id) THEN
    RETURN NEW;
  END IF;
  IF jsonb_typeof(NEW.items) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.items)=0 THEN
    RAISE EXCEPTION 'A new ticket requires priced menu items' USING ERRCODE='42501';
  END IF;
  FOR line IN SELECT value FROM jsonb_array_elements(NEW.items) LOOP
    SELECT price INTO unit_price FROM public.menu_items
      WHERE id=line->>'menuItemId' AND restaurant_id=NEW.restaurant_id FOR SHARE;
    IF NOT FOUND OR unit_price IS NULL OR jsonb_typeof(line->'price') IS DISTINCT FROM 'number'
       OR jsonb_typeof(line->'quantity') IS DISTINCT FROM 'number'
       OR (line->>'quantity')::numeric <= 0
       OR (line->>'price')::numeric IS DISTINCT FROM unit_price THEN
      RAISE EXCEPTION 'Ticket price must match the venue menu' USING ERRCODE='42501';
    END IF;
    expected_total := expected_total + unit_price * (line->>'quantity')::numeric;
  END LOOP;
  IF NEW.total IS DISTINCT FROM round(expected_total, 2) THEN
    RAISE EXCEPTION 'Ticket total must match the venue menu' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.guard_staff_order_financials() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER serverai_guard_staff_order_financials BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION haysa_private.guard_staff_order_financials();
COMMIT;

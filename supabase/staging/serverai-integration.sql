-- Candidate only. Apply after the two pinned Customer Portal migrations on isolated staging.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging' THEN
    RAISE EXCEPTION 'ServerAI integration requires isolated staging';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles
      WHERE rolname IN ('anon','authenticated') AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'Browser roles must not bypass row-level security';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles browser CROSS JOIN pg_catalog.pg_roles privileged
    WHERE browser.rolname IN ('anon','authenticated')
      AND (privileged.rolsuper OR privileged.rolbypassrls OR privileged.rolname='haysa_customer_api')
      AND pg_catalog.pg_has_role(browser.oid, privileged.oid, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'Browser roles must not be members of privileged database roles';
  END IF;
  IF to_regprocedure('haysa_private.is_staff(uuid)') IS NULL
     OR to_regprocedure('public.customer_portal_reservations()') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_proc
       WHERE oid = to_regprocedure('public.handle_new_user()')
         AND proowner = to_regrole('haysa_customer_api')
     ) THEN
    RAISE EXCEPTION 'Apply both reviewed Portal candidates before ServerAI integration';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_attribute source ON source.attrelid = c.conrelid AND c.conkey = ARRAY[source.attnum]
    JOIN pg_catalog.pg_attribute target ON target.attrelid = c.confrelid AND c.confkey = ARRAY[target.attnum]
    WHERE c.conrelid = 'public.reservations'::regclass AND c.contype = 'f'
      AND c.confrelid = 'auth.users'::regclass AND c.convalidated
      AND source.attname = 'customer_id' AND target.attname = 'id'
  ) THEN
    RAISE EXCEPTION 'Validated customer ownership relationship required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.orders'::regclass AND contype = 'c'
      AND pg_catalog.pg_get_constraintdef(oid) LIKE '%status%'
      AND pg_catalog.pg_get_constraintdef(oid) LIKE '%Cancelled%'
  ) OR (SELECT count(*) FROM pg_catalog.pg_attribute
      WHERE attrelid = 'public.orders'::regclass
        AND attname IN ('items','timeline') AND atttypid = 'jsonb'::regtype
        AND NOT attisdropped) <> 2 THEN
    RAISE EXCEPTION 'Order contract requires Cancelled status and JSONB items/timeline; reconcile actual catalog first';
  END IF;

END $$;

-- These functions are invoked by existing triggers. Their reviewed bodies
-- qualify application objects and need no caller-controlled search path.
DO $$
DECLARE
  signature text;
  trigger_function oid;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.set_updated_at()',
    'public.sync_ai_reservation_insights()',
    'public.sync_reservation_to_guest_and_table()',
    'public.handle_new_user()'
  ] LOOP
    trigger_function := pg_catalog.to_regprocedure(signature);
    IF trigger_function IS NULL THEN
      CONTINUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc
       WHERE oid = trigger_function AND prorettype = 'pg_catalog.trigger'::regtype) THEN
      RAISE EXCEPTION 'Expected a trigger function for %', signature;
    END IF;
    EXECUTE format('ALTER FUNCTION %s SET search_path = %L', signature, '');
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', signature);
    IF EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles browser CROSS JOIN pg_catalog.pg_roles reachable
      WHERE browser.rolname IN ('anon','authenticated')
        AND pg_catalog.pg_has_role(browser.oid, reachable.oid, 'MEMBER')
        AND pg_catalog.has_function_privilege(reachable.oid, trigger_function, 'EXECUTE')
    ) THEN
      RAISE EXCEPTION 'Unsafe inherited trigger function execution for %', signature;
    END IF;
  END LOOP;
END $$;

-- Preserve authenticated legacy RPC calls while enforcing the caller's RLS.
-- The reviewed bodies qualify application objects and use the caller's UID.
DO $$
DECLARE
  signature text;
  rpc oid;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.get_my_role()',
    'public.get_my_restaurant_id()',
    'public.create_recipe(text,text,jsonb)'
  ] LOOP
    rpc := pg_catalog.to_regprocedure(signature);
    IF rpc IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER FUNCTION %s SECURITY INVOKER SET search_path = %L', signature, '');
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', signature);
    IF EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles reachable
      WHERE pg_catalog.pg_has_role('anon', reachable.oid, 'MEMBER')
        AND pg_catalog.has_function_privilege(reachable.oid, rpc, 'EXECUTE')
    ) THEN
      RAISE EXCEPTION 'Unsafe anonymous execution for %', signature;
    END IF;
  END LOOP;
END $$;

-- Resolve management authority from the caller's own immutable profile.
CREATE FUNCTION haysa_private.is_manager(tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.restaurant_id = tenant
      AND p.role::text IN ('admin','manager'));
$$;
REVOKE ALL ON FUNCTION haysa_private.is_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION haysa_private.is_manager(uuid) TO authenticated;

-- Replace operational policies that previously relied only on tenant membership.
-- Requiring a staff role also denies customers accidentally assigned a tenant.
DO $$
DECLARE
  relation_name text;
  existing record;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['guests','staff','staff_attendance','waitlist_entries','orders',
    'menu_items','inventory_items','inventory_movements','purchase_orders',
    'recipes','recipe_ingredients','ai_insights'] LOOP
    IF to_regclass(format('public.%I', relation_name)) IS NULL THEN
      IF relation_name IN ('guests','staff','staff_attendance','waitlist_entries','orders') THEN
        RAISE EXCEPTION 'Missing required operational relation: %', relation_name;
      END IF;
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation_name);
    FOR existing IN SELECT policyname FROM pg_catalog.pg_policies
       WHERE schemaname = 'public' AND tablename = relation_name LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', existing.policyname, relation_name);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', relation_name);
    -- Remove explicit column grants too. Table-level REVOKE does not remove them.
    FOR existing IN SELECT attname FROM pg_catalog.pg_attribute
       WHERE attrelid = format('public.%I', relation_name)::regclass AND attnum > 0 AND NOT attisdropped LOOP
      EXECUTE format('REVOKE ALL (%I) ON public.%I FROM PUBLIC, anon, authenticated', existing.attname, relation_name);
    END LOOP;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated', relation_name);
    EXECUTE format('CREATE POLICY haysa_staff_read ON public.%I FOR SELECT TO authenticated USING (haysa_private.is_staff(restaurant_id))', relation_name);
    IF relation_name NOT IN ('staff','staff_attendance') THEN
      EXECUTE format('CREATE POLICY haysa_staff_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (haysa_private.is_staff(restaurant_id))', relation_name);
      EXECUTE format('CREATE POLICY haysa_staff_update ON public.%I FOR UPDATE TO authenticated USING (haysa_private.is_staff(restaurant_id)) WITH CHECK (haysa_private.is_staff(restaurant_id))', relation_name);
    END IF;
  END LOOP;
END $$;

-- Roster rows feed attendance authorization. Only trusted managers can write
-- them, and their restaurant predicate must hold for both the old and new row.
CREATE POLICY haysa_manager_staff_insert ON public.staff FOR INSERT TO authenticated
  WITH CHECK (haysa_private.is_manager(restaurant_id));
CREATE POLICY haysa_manager_staff_update ON public.staff FOR UPDATE TO authenticated
  USING (haysa_private.is_manager(restaurant_id))
  WITH CHECK (haysa_private.is_manager(restaurant_id));

-- RLS does not constrain TRUNCATE. Remove administration privileges retained
-- by the Portal-era table grants without changing its scoped CRUD policies.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.profiles, public.customer_profiles,
  public.reservations, public.tables, public.restaurants FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  relation regclass;
  column_name name;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'public.profiles'::regclass, 'public.customer_profiles'::regclass,
    'public.reservations'::regclass, 'public.tables'::regclass
  ] LOOP
    EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon', relation);
    FOR column_name IN SELECT attname FROM pg_catalog.pg_attribute
      WHERE attrelid = relation AND attnum > 0 AND NOT attisdropped LOOP
      EXECUTE format('REVOKE ALL (%I) ON TABLE %s FROM PUBLIC, anon', column_name, relation);
    END LOOP;
  END LOOP;
END $$;

CREATE FUNCTION haysa_private.can_manage_attendance(tenant uuid, member_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.staff s ON s.restaurant_id = p.restaurant_id
    WHERE p.id = auth.uid() AND p.restaurant_id = tenant
      AND p.role::text IN ('admin','manager') AND s.id::text = member_id
  );
$$;
REVOKE ALL ON FUNCTION haysa_private.can_manage_attendance(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION haysa_private.can_manage_attendance(uuid,text) TO authenticated;

CREATE POLICY haysa_attendance_insert ON public.staff_attendance FOR INSERT TO authenticated
  WITH CHECK (haysa_private.can_manage_attendance(restaurant_id, staff_id::text)
    AND marked_by = auth.uid());
CREATE POLICY haysa_attendance_update ON public.staff_attendance FOR UPDATE TO authenticated
  USING (haysa_private.can_manage_attendance(restaurant_id, staff_id::text))
  WITH CHECK (haysa_private.can_manage_attendance(restaurant_id, staff_id::text)
    AND marked_by = auth.uid());

-- Invoker rights preserve Portal-era tenant restrictions on both tables.
CREATE FUNCTION public.serverai_seat_waitlist(p_restaurant_id uuid, p_waitlist_id text, p_table_id text)
RETURNS TABLE(waitlist_id text, table_id text, guest_name text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  party public.waitlist_entries%ROWTYPE;
  target public.tables%ROWTYPE;
BEGIN
  IF NOT haysa_private.is_staff(p_restaurant_id) THEN
    RAISE EXCEPTION 'Staff membership required' USING ERRCODE = '42501';
  END IF;

  -- Coordinate with the Portal's allocation RPCs.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_restaurant_id::text, 1));
  SELECT * INTO party FROM public.waitlist_entries w
    WHERE w.restaurant_id = p_restaurant_id AND w.id = p_waitlist_id FOR UPDATE;
  IF NOT FOUND OR party.status NOT IN ('Waiting','Notified') THEN
    RAISE EXCEPTION 'Waitlist party is no longer eligible' USING ERRCODE = '23P01';
  END IF;

  SELECT * INTO target FROM public.tables t
    WHERE t.restaurant_id = p_restaurant_id AND t.id = p_table_id FOR UPDATE;
  IF NOT FOUND OR target.status NOT IN ('Vacant','available') OR target.capacity IS NULL OR party.size IS NULL OR party.size < 1 OR target.capacity < party.size THEN
    RAISE EXCEPTION 'Table is no longer available for this party' USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.reservations r
      WHERE r.restaurant_id = p_restaurant_id AND r.status IN ('Expected','Seated')
        AND (r.table_no IN (target.id, target.table_number::text, 'Table ' || target.table_number::text)
          OR (r.starts_at IS NULL AND NULLIF(r.table_no,'') IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM public.tables known
              WHERE known.restaurant_id = p_restaurant_id AND known.id = r.table_no)))
        AND (r.status = 'Seated' OR r.starts_at IS NULL OR tstzrange(r.starts_at,r.ends_at,'[)') &&
          tstzrange(now(),now() + interval '2 hours','[)'))
  ) THEN
    RAISE EXCEPTION 'Table conflicts with a reservation' USING ERRCODE = '23P01';
  END IF;

  UPDATE public.tables SET status = CASE WHEN target.status = 'available' THEN 'occupied' ELSE 'Occupied' END,
    current_guest = party.name WHERE id = target.id AND restaurant_id = p_restaurant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Table write was denied' USING ERRCODE = '42501'; END IF;
  UPDATE public.waitlist_entries SET status = 'Seated'
    WHERE id = party.id AND restaurant_id = p_restaurant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Waitlist write was denied' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT party.id::text, target.id::text, party.name::text;
END;
$$;
REVOKE ALL ON FUNCTION public.serverai_seat_waitlist(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.serverai_seat_waitlist(uuid,text,text) TO authenticated;
-- Table REVOKE cannot remove privileges inherited from another role. Refuse
-- the entire candidate rather than silently leave an RLS-bypassing grant.
DO $$
DECLARE relation record; browser_role text;
BEGIN
  FOR relation IN SELECT c.oid, c.relowner, c.oid::regclass AS name
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN (
      'profiles','customer_profiles','reservations','tables','restaurants',
      'guests','staff','staff_attendance','waitlist_entries','orders',
      'menu_items','inventory_items','inventory_movements','purchase_orders',
      'recipes','recipe_ingredients','ai_insights','customer_notifications',
      'customer_reviews','customer_loyalty_ledger')
  LOOP
    IF relation.name <> 'public.restaurants'::regclass AND EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles reachable
      WHERE pg_catalog.pg_has_role('anon', reachable.oid, 'MEMBER')
        AND (pg_catalog.has_any_column_privilege(reachable.oid, relation.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
          OR pg_catalog.has_table_privilege(reachable.oid, relation.oid, 'DELETE,TRUNCATE,TRIGGER'))
    ) THEN
      RAISE EXCEPTION 'Unsafe inherited anonymous grants for %', relation.name;
    END IF;
    FOREACH browser_role IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF pg_catalog.pg_has_role(browser_role, relation.relowner, 'MEMBER')
         OR pg_catalog.has_table_privilege(browser_role, relation.oid, 'TRUNCATE')
         OR pg_catalog.has_any_column_privilege(browser_role, relation.oid, 'REFERENCES')
         OR pg_catalog.has_table_privilege(browser_role, relation.oid, 'TRIGGER') THEN
        RAISE EXCEPTION 'Unsafe effective administrative privileges for % on %; review inherited grants and ownership', browser_role, relation.name;
      END IF;
    END LOOP;
  END LOOP;
END $$;
COMMIT;

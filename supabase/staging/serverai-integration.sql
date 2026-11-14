-- Candidate only. Apply after the two pinned Customer Portal migrations on isolated staging.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging' THEN
    RAISE EXCEPTION 'ServerAI integration requires isolated staging';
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
END $$;

-- Replace permissive policies on these operational tables. Other shared tables
-- retain the Portal policies and require separate grant/catalog reconciliation.
DO $$
DECLARE
  relation_name text;
  existing record;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['guests','staff_attendance','waitlist_entries','orders'] LOOP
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
    IF relation_name <> 'staff_attendance' THEN
      EXECUTE format('CREATE POLICY haysa_staff_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (haysa_private.is_staff(restaurant_id))', relation_name);
      EXECUTE format('CREATE POLICY haysa_staff_update ON public.%I FOR UPDATE TO authenticated USING (haysa_private.is_staff(restaurant_id)) WITH CHECK (haysa_private.is_staff(restaurant_id))', relation_name);
    END IF;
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
COMMIT;

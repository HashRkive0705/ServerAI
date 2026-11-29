-- Apply after the Portal provisioning and ServerAI authorization migrations.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regprocedure('haysa_private.is_manager(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Staff enrollment requires the isolated ServerAI staging overlay';
  END IF;
END $$;

CREATE TABLE haysa_private.staff_enrollments (
  profile_id uuid PRIMARY KEY,
  restaurant_id uuid NOT NULL,
  assigned_role text NOT NULL CHECK (assigned_role IN ('admin','manager','staff','kitchen')),
  enrolled_by name NOT NULL DEFAULT session_user,
  enrolled_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON haysa_private.staff_enrollments FROM PUBLIC, anon, authenticated;

CREATE FUNCTION haysa_private.enroll_staff(p_user_id uuid, p_restaurant_id uuid, p_role text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF session_user <> current_user OR auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Database operator session required' USING ERRCODE = '42501';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('admin','manager','staff','kitchen') THEN
    RAISE EXCEPTION 'Invalid staff role' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = p_restaurant_id AND r.status = 'active') THEN
    RAISE EXCEPTION 'Active restaurant required' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM auth.users u
    WHERE u.id = p_user_id AND u.email_confirmed_at IS NOT NULL AND u.phone_confirmed_at IS NULL FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.customer_profiles c WHERE c.user_id = p_user_id) THEN
    RAISE EXCEPTION 'A dedicated, email-verified staff identity is required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles p SET restaurant_id = p_restaurant_id,
    role = (jsonb_populate_record(NULL::public.profiles, jsonb_build_object('role', p_role))).role
    WHERE p.id = p_user_id AND p.restaurant_id IS NULL AND p.role = 'customer';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an unassigned profile can be enrolled' USING ERRCODE = '22023';
  END IF;
  INSERT INTO haysa_private.staff_enrollments (profile_id, restaurant_id, assigned_role)
  VALUES (p_user_id, p_restaurant_id, p_role);
END;
$$;
REVOKE ALL ON FUNCTION haysa_private.enroll_staff(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
COMMIT;

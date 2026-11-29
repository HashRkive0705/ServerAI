-- Supabase-managed Auth schema USAGE cannot be delegated by hosted postgres.
-- Expose only the signed-in identity and that identity's verified phone to the Portal role.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regprocedure('public.serverai_reconcile_stock(uuid,text,numeric,numeric,text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Portal Auth bridge requires the isolated staging baseline';
  END IF;
END $$;

CREATE FUNCTION haysa_private.request_user_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid()
$$;
CREATE FUNCTION haysa_private.request_verified_phone() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.phone FROM auth.users u
  WHERE u.id = auth.uid() AND u.phone_confirmed_at IS NOT NULL
$$;
REVOKE ALL ON FUNCTION haysa_private.request_user_id(), haysa_private.request_verified_phone()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION haysa_private.request_user_id(), haysa_private.request_verified_phone()
  TO haysa_customer_api;
REVOKE SELECT(id,phone,phone_confirmed_at) ON auth.users FROM haysa_customer_api;

GRANT haysa_customer_api TO postgres WITH SET TRUE;
GRANT CREATE ON SCHEMA public, haysa_private TO haysa_customer_api;
SET LOCAL ROLE haysa_customer_api;

CREATE OR REPLACE FUNCTION haysa_private.verified_customer() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE identity uuid := haysa_private.request_user_id();
BEGIN
  IF identity IS NULL OR nullif(haysa_private.request_verified_phone(), '') IS NULL THEN
    RAISE EXCEPTION 'Sign in with a verified phone number' USING ERRCODE = '42501';
  END IF;
  RETURN identity;
END $$;

CREATE OR REPLACE FUNCTION haysa_private.is_staff(restaurant uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = haysa_private.request_user_id()
      AND restaurant_id = restaurant AND role::text IN ('admin','manager','staff','kitchen')
  )
$$;

-- Preserve the Portal-owned implementation and replace only its Auth lookup.
DO $$
DECLARE
  definition text := pg_get_functiondef('public.customer_portal_save_profile(text,text,text,jsonb)'::regprocedure);
  old_lookup constant text := 'SELECT phone INTO verified_phone FROM auth.users WHERE id=identity;';
BEGIN
  IF strpos(definition, old_lookup) = 0 THEN
    RAISE EXCEPTION 'Portal save-profile definition differs from the reviewed candidate';
  END IF;
  EXECUTE replace(definition, old_lookup, 'verified_phone := haysa_private.request_verified_phone();');
END $$;

RESET ROLE;
REVOKE CREATE ON SCHEMA public, haysa_private FROM haysa_customer_api;
REVOKE SET OPTION FOR haysa_customer_api FROM postgres;
COMMIT;

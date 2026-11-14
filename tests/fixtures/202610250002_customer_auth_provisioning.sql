-- STAGING CANDIDATE. Verified source: user-supplied Auth trigger metadata CSV.
-- Existing memberships are intentionally not reclassified. Audit them separately.
BEGIN;
DO $$ BEGIN
 IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging' THEN
   RAISE EXCEPTION 'Refusing migration: explicitly approved isolated staging is required'; END IF;
 IF to_regprocedure('haysa_private.verified_customer()') IS NULL OR
    NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND tgname='on_auth_user_created'
      AND tgfoid=to_regprocedure('public.handle_new_user()')) THEN
   RAISE EXCEPTION 'The reviewed Auth provisioning trigger or customer API is missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.handle_new_user()') AND md5(regexp_replace(prosrc,'\s+','','g'))='69df9bfabbedbcd34054be66506d0bd4') THEN
   RAISE EXCEPTION 'Auth provisioning definition differs from the reviewed metadata. Reconcile before replacing it.'; END IF;
END $$;
GRANT INSERT(id,restaurant_id,full_name,phone,email,role) ON public.profiles TO haysa_customer_api;
CREATE POLICY haysa_api_provision_customer ON public.profiles FOR INSERT TO haysa_customer_api
 WITH CHECK(role::text='customer' AND restaurant_id IS NULL);
CREATE OR REPLACE FUNCTION haysa_private.guard_membership() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' AND current_user='haysa_customer_api' AND NEW.role::text='customer' AND NEW.restaurant_id IS NULL THEN
   RETURN NEW;
 END IF;
 IF auth.uid() IS NOT NULL AND (TG_OP='INSERT' OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.role IS DISTINCT FROM OLD.role OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id) THEN
   RAISE EXCEPTION 'Membership is server managed' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.profiles(id,restaurant_id,full_name,phone,email,role)
 VALUES(NEW.id,NULL,left(coalesce(nullif(trim(NEW.raw_user_meta_data->>'full_name'),''),'Customer'),100),NEW.phone,NEW.email,'customer')
 ON CONFLICT(id) DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC,anon,authenticated;
ALTER FUNCTION public.handle_new_user() OWNER TO haysa_customer_api;
COMMIT;

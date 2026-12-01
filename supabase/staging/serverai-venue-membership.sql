-- Operator-owned migration. Managed Auth lookups and the legacy profile guard
-- are intentionally outside the normal staging migrator's privileges.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
     OR current_user <> 'postgres' OR to_regprocedure('haysa_private.guard_kitchen_order_write()') IS NULL THEN
    RAISE EXCEPTION 'Venue membership requires the verified isolated staging operator';
  END IF;
END $$;

CREATE TABLE haysa_private.venue_owners (
  restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id),
  owner_id uuid NOT NULL REFERENCES public.profiles(id)
);
CREATE INDEX venue_owners_owner_idx ON haysa_private.venue_owners(owner_id);
CREATE TABLE haysa_private.venue_staff_access (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  role text NOT NULL CHECK (role IN ('manager','staff','kitchen')),
  state text NOT NULL CHECK (state IN ('invited','active','suspended','revoked'))
);
CREATE INDEX venue_staff_restaurant_idx ON haysa_private.venue_staff_access(restaurant_id);
CREATE TABLE haysa_private.venue_access_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  actor_id uuid,
  action text NOT NULL,
  assigned_role text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE haysa_private.venue_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.venue_staff_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.venue_access_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.venue_owners, haysa_private.venue_staff_access,
  haysa_private.venue_access_audit FROM PUBLIC, anon, authenticated;

-- Legacy policies still authorize against the active venue in profiles.
-- Browser UPDATE cannot touch membership columns. The trusted operator and
-- the narrow definer RPCs below may project a verified grant onto that row.
GRANT haysa_customer_api TO postgres WITH SET TRUE;
GRANT CREATE ON SCHEMA haysa_private TO haysa_customer_api;
SET LOCAL ROLE haysa_customer_api;
CREATE OR REPLACE FUNCTION haysa_private.guard_membership() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP='INSERT' AND current_user='haysa_customer_api'
     AND NEW.role::text='customer' AND NEW.restaurant_id IS NULL THEN RETURN NEW; END IF;
  IF current_user <> 'postgres' AND auth.uid() IS NOT NULL
     AND (TG_OP='INSERT' OR NEW.id IS DISTINCT FROM OLD.id
       OR NEW.role IS DISTINCT FROM OLD.role OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id) THEN
    RAISE EXCEPTION 'Membership is server managed' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
RESET ROLE;
REVOKE CREATE ON SCHEMA haysa_private FROM haysa_customer_api;
REVOKE SET OPTION FOR haysa_customer_api FROM postgres;

CREATE FUNCTION haysa_private.grant_venue_owner(p_user_id uuid, p_restaurant_id uuid) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE profile public.profiles%ROWTYPE;
BEGIN
  IF current_user <> 'postgres' OR session_user <> current_user OR auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Database operator required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO profile FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=p_user_id
                              AND u.email_confirmed_at IS NOT NULL AND u.phone_confirmed_at IS NULL)
     OR EXISTS (SELECT 1 FROM public.customer_profiles c WHERE c.user_id=p_user_id)
     OR EXISTS (SELECT 1 FROM haysa_private.venue_staff_access s WHERE s.user_id=p_user_id)
     OR NOT ((profile.role::text='customer' AND profile.restaurant_id IS NULL)
       OR (profile.role::text='admin' AND EXISTS (
         SELECT 1 FROM haysa_private.venue_owners o WHERE o.owner_id=p_user_id))) THEN
    RAISE EXCEPTION 'An eligible verified owner identity is required' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id=p_restaurant_id AND status='active') THEN
    RAISE EXCEPTION 'Active venue required' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.venue_owners(restaurant_id,owner_id) VALUES (p_restaurant_id,p_user_id);
  IF profile.restaurant_id IS NULL THEN
    UPDATE public.profiles SET role='admin',restaurant_id=p_restaurant_id WHERE id=p_user_id;
  END IF;
  INSERT INTO haysa_private.venue_access_audit(restaurant_id,subject_id,action,assigned_role)
  VALUES(p_restaurant_id,p_user_id,'owner_granted','owner');
END $$;

CREATE FUNCTION public.serverai_owner_venues() RETURNS TABLE(id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.id,r.name FROM haysa_private.venue_owners o JOIN public.restaurants r ON r.id=o.restaurant_id
  WHERE o.owner_id=auth.uid() AND r.status='active' ORDER BY r.name,r.id
$$;

CREATE FUNCTION public.serverai_switch_owner_venue(p_restaurant_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid();
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=actor AND role::text='admin' FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM haysa_private.venue_owners o JOIN public.restaurants r ON r.id=o.restaurant_id
    WHERE o.owner_id=actor AND o.restaurant_id=p_restaurant_id AND r.status='active'
  ) THEN RAISE EXCEPTION 'Venue ownership required' USING ERRCODE='42501'; END IF;
  UPDATE public.profiles SET restaurant_id=p_restaurant_id
  WHERE id=actor AND role::text='admin' AND restaurant_id IS DISTINCT FROM p_restaurant_id;
  IF FOUND THEN
    INSERT INTO haysa_private.venue_access_audit(restaurant_id,subject_id,actor_id,action,assigned_role)
    VALUES(p_restaurant_id,actor,actor,'venue_selected','owner');
  END IF;
  RETURN p_restaurant_id;
END $$;

-- Managers may onboard staff and kitchen accounts only in their own venue.
-- Owners may also appoint managers, and must select the venue first.
CREATE FUNCTION haysa_private.can_manage_venue_actor(venue uuid, assigned_role text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p JOIN public.restaurants r ON r.id=p.restaurant_id
    WHERE p.id=auth.uid() AND p.restaurant_id=venue AND r.status='active'
    AND ((p.role::text='admin' AND EXISTS (
      SELECT 1 FROM haysa_private.venue_owners o WHERE o.restaurant_id=venue AND o.owner_id=p.id))
      OR (p.role::text='manager' AND assigned_role IN ('staff','kitchen'))))
$$;

CREATE FUNCTION public.serverai_invite_venue_staff(p_restaurant_id uuid,p_user_id uuid,p_role text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE profile public.profiles%ROWTYPE;
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('manager','staff','kitchen')
     OR NOT haysa_private.can_manage_venue_actor(p_restaurant_id,p_role) THEN
    RAISE EXCEPTION 'Venue membership management denied' USING ERRCODE='42501';
  END IF;
  SELECT * INTO profile FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND OR profile.role::text <> 'customer' OR profile.restaurant_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.customer_profiles c WHERE c.user_id=p_user_id)
     OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=p_user_id
        AND u.email_confirmed_at IS NOT NULL AND u.phone_confirmed_at IS NULL) THEN
    RAISE EXCEPTION 'Use a dedicated verified email account' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.venue_staff_access(user_id,restaurant_id,role,state)
    VALUES (p_user_id,p_restaurant_id,p_role,'invited')
  ON CONFLICT (user_id) DO UPDATE SET restaurant_id=excluded.restaurant_id,role=excluded.role,state='invited'
    WHERE haysa_private.venue_staff_access.state='revoked';
  IF NOT FOUND THEN RAISE EXCEPTION 'Account already has a venue invitation or assignment' USING ERRCODE='22023'; END IF;
  INSERT INTO haysa_private.venue_access_audit(restaurant_id,subject_id,actor_id,action,assigned_role)
  VALUES(p_restaurant_id,p_user_id,auth.uid(),'invited',p_role);
END $$;

CREATE FUNCTION public.serverai_venue_invitation() RETURNS TABLE(restaurant_id uuid,name text,role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.id,r.name,s.role FROM haysa_private.venue_staff_access s JOIN public.restaurants r ON r.id=s.restaurant_id
  WHERE s.user_id=auth.uid() AND s.state='invited' AND r.status='active'
$$;

CREATE FUNCTION public.serverai_accept_venue_invitation() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE access haysa_private.venue_staff_access%ROWTYPE; actor uuid := auth.uid();
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=actor AND role::text='customer' AND restaurant_id IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No eligible venue invitation' USING ERRCODE='42501'; END IF;
  UPDATE haysa_private.venue_staff_access s SET state='active'
  WHERE s.user_id=actor AND s.state='invited'
    AND EXISTS(SELECT 1 FROM public.restaurants r WHERE r.id=s.restaurant_id AND r.status='active')
    AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=actor AND u.email_confirmed_at IS NOT NULL AND u.phone_confirmed_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM public.customer_profiles p WHERE p.user_id=actor)
  RETURNING * INTO access;
  IF NOT FOUND THEN RAISE EXCEPTION 'No eligible venue invitation' USING ERRCODE='42501'; END IF;
  UPDATE public.profiles SET restaurant_id=access.restaurant_id, role=
    (jsonb_populate_record(NULL::public.profiles,jsonb_build_object('role',access.role))).role WHERE id=actor;
  INSERT INTO haysa_private.venue_access_audit(restaurant_id,subject_id,actor_id,action,assigned_role)
  VALUES(access.restaurant_id,actor,actor,'activated',access.role);
END $$;

CREATE FUNCTION public.serverai_venue_staff(p_restaurant_id uuid)
RETURNS TABLE(user_id uuid, role text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.user_id,s.role,s.state FROM haysa_private.venue_staff_access s
  WHERE s.restaurant_id=p_restaurant_id AND haysa_private.can_manage_venue_actor(p_restaurant_id,s.role)
  ORDER BY s.user_id
$$;

CREATE FUNCTION public.serverai_set_venue_staff_state(p_restaurant_id uuid,p_user_id uuid,p_state text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE access haysa_private.venue_staff_access%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR UPDATE;
  SELECT * INTO access FROM haysa_private.venue_staff_access
    WHERE restaurant_id=p_restaurant_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND OR NOT haysa_private.can_manage_venue_actor(p_restaurant_id,access.role) THEN
    RAISE EXCEPTION 'Venue membership management denied' USING ERRCODE='42501';
  END IF;
  IF p_state=access.state THEN RETURN; END IF;
  IF p_state IS NULL OR NOT ((p_state='suspended' AND access.state='active')
     OR (p_state='invited' AND access.state='suspended')
     OR (p_state='revoked' AND access.state<>'revoked')) THEN
    RAISE EXCEPTION 'Invalid membership transition' USING ERRCODE='22023';
  END IF;
  UPDATE haysa_private.venue_staff_access SET state=p_state WHERE user_id=p_user_id;
  IF p_state IN ('suspended','revoked') THEN
    UPDATE public.profiles SET role='customer',restaurant_id=NULL
    WHERE id=p_user_id AND restaurant_id=p_restaurant_id AND role::text=access.role;
  END IF;
  INSERT INTO haysa_private.venue_access_audit(restaurant_id,subject_id,actor_id,action,assigned_role)
  VALUES(p_restaurant_id,p_user_id,auth.uid(),p_state,access.role);
END $$;

REVOKE ALL ON FUNCTION haysa_private.grant_venue_owner(uuid,uuid),
 haysa_private.can_manage_venue_actor(uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.serverai_owner_venues(), public.serverai_switch_owner_venue(uuid),
 public.serverai_invite_venue_staff(uuid,uuid,text), public.serverai_venue_invitation(),
 public.serverai_accept_venue_invitation(), public.serverai_venue_staff(uuid),
 public.serverai_set_venue_staff_state(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_owner_venues(), public.serverai_switch_owner_venue(uuid),
 public.serverai_invite_venue_staff(uuid,uuid,text), public.serverai_venue_invitation(),
 public.serverai_accept_venue_invitation(), public.serverai_venue_staff(uuid),
 public.serverai_set_venue_staff_state(uuid,uuid,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

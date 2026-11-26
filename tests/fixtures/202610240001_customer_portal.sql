-- STAGING CANDIDATE ONLY. Requires metadata reconciliation and explicit approval.
-- Never run against production. No live data backfill or ownership inference.
BEGIN;
DO $preflight$
DECLARE relation_name text;
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging' THEN
    RAISE EXCEPTION 'Refusing migration: explicitly approved isolated staging is required';
  END IF;
  FOREACH relation_name IN ARRAY ARRAY['restaurants','reservations','tables','profiles','customer_profiles'] LOOP
    IF to_regclass('public.' || relation_name) IS NULL THEN
      RAISE EXCEPTION 'Missing existing relation: %. Obtain schema metadata first.', relation_name;
    END IF;
  END LOOP;
  -- Existing customer_id must reference the verified Auth identity, not an
  -- unknown CRM/profile mapping. Otherwise a reviewed adapter is necessary.
  IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_attribute source
        ON source.attrelid=c.conrelid AND c.conkey=ARRAY[source.attnum]
      JOIN pg_catalog.pg_attribute target
        ON target.attrelid=c.confrelid AND c.confkey=ARRAY[target.attnum]
      WHERE c.conrelid='public.reservations'::regclass AND c.contype='f'
        AND c.confrelid='auth.users'::regclass AND c.convalidated
        AND source.attname='customer_id' AND target.attname='id'
  ) THEN
    RAISE EXCEPTION 'Unverified reservations.customer_id -> auth.users relationship';
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_attribute source
        ON source.attrelid=c.conrelid AND c.conkey=ARRAY[source.attnum]
      JOIN pg_catalog.pg_attribute target
        ON target.attrelid=c.confrelid AND c.confkey=ARRAY[target.attnum]
      WHERE c.conrelid='public.profiles'::regclass AND c.contype='f'
        AND c.confrelid='auth.users'::regclass AND c.convalidated
        AND source.attname='id' AND target.attname='id'
  ) THEN
    RAISE EXCEPTION 'Unverified profiles.id -> auth.users relationship';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND ((table_name='reservations' AND column_name='id' AND data_type<>'text')
        OR (table_name='restaurants' AND column_name='id' AND data_type<>'uuid')
        OR (table_name='tables' AND column_name='id' AND data_type<>'text'))) THEN
    RAISE EXCEPTION 'Shared key types differ from the reviewed contract';
  END IF;
END;
$preflight$;

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA haysa_private;
REVOKE ALL ON SCHEMA haysa_private FROM PUBLIC, anon, authenticated;
CREATE ROLE haysa_customer_api NOLOGIN NOINHERIT NOBYPASSRLS;
GRANT USAGE ON SCHEMA public, auth, haysa_private TO haysa_customer_api;
GRANT EXECUTE ON FUNCTION auth.uid() TO haysa_customer_api;
GRANT SELECT(id,phone,phone_confirmed_at) ON auth.users TO haysa_customer_api;

-- Additive extensions to existing domain tables, not replacement tables.
ALTER TABLE public.customer_profiles ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id);
ALTER TABLE public.customer_profiles ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.customer_profiles ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX haysa_customer_profile_owner ON public.customer_profiles(user_id) WHERE user_id IS NOT NULL;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS ends_at timestamptz;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 1;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS request_id uuid;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS request_fingerprint text;
ALTER TABLE public.reservations ADD CONSTRAINT haysa_positive_party CHECK(party_size BETWEEN 1 AND 20) NOT VALID;
ALTER TABLE public.reservations ADD CONSTRAINT haysa_booking_interval CHECK
  ((starts_at IS NULL AND ends_at IS NULL) OR (starts_at IS NOT NULL AND ends_at > starts_at)) NOT VALID;
CREATE UNIQUE INDEX haysa_booking_request ON public.reservations(customer_id,request_id) WHERE request_id IS NOT NULL;
CREATE INDEX haysa_customer_booking_history ON public.reservations(customer_id,created_at DESC);
ALTER TABLE public.reservations ADD CONSTRAINT haysa_no_overlapping_table
  EXCLUDE USING gist (restaurant_id WITH =, table_no WITH =, tstzrange(starts_at,ends_at,'[)') WITH &&)
  WHERE (status IN ('Expected','Seated') AND starts_at IS NOT NULL AND table_no IS NOT NULL AND table_no <> '');

-- New feature records: authoritative notifications, reviews and loyalty awards.
CREATE TABLE public.customer_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES auth.users(id),
  reservation_id text REFERENCES public.reservations(id) ON DELETE SET NULL,
  event_key text NOT NULL, kind text NOT NULL, title text NOT NULL, body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
  delivery_status text NOT NULL DEFAULT 'in_app' CHECK(delivery_status='in_app'),
  UNIQUE(customer_id,event_key)
);
CREATE TABLE public.customer_reviews (
  reservation_id text PRIMARY KEY REFERENCES public.reservations(id),
  customer_id uuid NOT NULL REFERENCES auth.users(id), rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
  feedback text NOT NULL CHECK(length(feedback)<=2000), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.customer_loyalty_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES auth.users(id),
  reservation_id text NOT NULL UNIQUE REFERENCES public.reservations(id),
  points integer NOT NULL CHECK(points>=0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE haysa_private.loyalty_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), enabled boolean NOT NULL DEFAULT false,
  points_per_visit integer NOT NULL DEFAULT 100 CHECK(points_per_visit BETWEEN 0 AND 10000),
  silver_threshold integer NOT NULL DEFAULT 1500, gold_threshold integer NOT NULL DEFAULT 3000,
  platinum_threshold integer NOT NULL DEFAULT 5000,
  CHECK(0<silver_threshold AND silver_threshold<gold_threshold AND gold_threshold<platinum_threshold)
);
-- No restaurant is enabled automatically. The owner must approve actual hours,
-- duration and bookable partners in staging before the first online booking.
CREATE TABLE haysa_private.booking_policy (
  restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id), enabled boolean NOT NULL DEFAULT false,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK(timezone='Asia/Kolkata'),
  opens_at time NOT NULL, closes_at time NOT NULL, CHECK(opens_at<closes_at),
  duration_minutes integer NOT NULL DEFAULT 90 CHECK(duration_minutes BETWEEN 30 AND 240)
);
INSERT INTO haysa_private.loyalty_policy(singleton) VALUES(true);
GRANT SELECT ON haysa_private.loyalty_policy,haysa_private.booking_policy TO haysa_customer_api;
GRANT SELECT, INSERT, UPDATE ON public.customer_profiles, public.reservations TO haysa_customer_api;
GRANT SELECT ON public.restaurants, public.tables, public.profiles TO haysa_customer_api;
GRANT SELECT, INSERT, UPDATE ON public.customer_notifications TO haysa_customer_api;
GRANT SELECT, INSERT ON public.customer_reviews, public.customer_loyalty_ledger TO haysa_customer_api;

CREATE FUNCTION haysa_private.verified_customer() RETURNS uuid LANGUAGE plpgsql STABLE
SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid := auth.uid();
BEGIN
  IF identity IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id=identity AND phone_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Sign in with a verified phone number' USING ERRCODE='42501';
  END IF;
  RETURN identity;
END $$;
CREATE FUNCTION haysa_private.is_staff(restaurant uuid) RETURNS boolean LANGUAGE sql STABLE
SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND restaurant_id=restaurant
    AND role::text IN ('admin','manager','staff','kitchen'));
$$;

-- Membership must be trusted. Clients cannot self-provision or edit staff roles.
CREATE FUNCTION haysa_private.guard_membership() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND (TG_OP='INSERT' OR NEW.id IS DISTINCT FROM OLD.id
      OR NEW.role IS DISTINCT FROM OLD.role OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id) THEN
    RAISE EXCEPTION 'Membership is server managed' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER haysa_customer_membership_guard BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION haysa_private.guard_membership();

-- Replace overlapping policies only in approved staging. Staff CRUD remains
-- tenant scoped. These replacements need reconciliation with the live snapshot.
DO $$ DECLARE item record; BEGIN
  FOR item IN SELECT tablename,policyname FROM pg_policies WHERE schemaname='public'
    AND tablename IN ('reservations','customer_profiles','tables','profiles') LOOP
    EXECUTE format('DROP POLICY %I ON public.%I',item.policyname,item.tablename);
  END LOOP;
END $$;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY haysa_api_profiles ON public.profiles FOR SELECT TO haysa_customer_api USING(true);
CREATE POLICY haysa_own_staff_profile ON public.profiles FOR SELECT TO authenticated USING(id=(SELECT auth.uid()));
CREATE POLICY haysa_edit_staff_display_profile ON public.profiles FOR UPDATE TO authenticated
  USING(id=(SELECT auth.uid())) WITH CHECK(id=(SELECT auth.uid()));
ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;
CREATE POLICY haysa_api_restaurants ON public.restaurants FOR SELECT TO haysa_customer_api USING(true);
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tables ENABLE ROW LEVEL SECURITY;
CREATE POLICY haysa_api_bookings ON public.reservations TO haysa_customer_api USING(true) WITH CHECK(true);
CREATE POLICY haysa_api_profiles_customer ON public.customer_profiles TO haysa_customer_api USING(true) WITH CHECK(true);
CREATE POLICY haysa_api_tables ON public.tables FOR SELECT TO haysa_customer_api USING(true);
CREATE POLICY haysa_customer_bookings ON public.reservations FOR SELECT TO authenticated
  USING(customer_id=(SELECT auth.uid()));
CREATE POLICY haysa_staff_bookings ON public.reservations TO authenticated
  USING(haysa_private.is_staff(restaurant_id)) WITH CHECK(haysa_private.is_staff(restaurant_id));
CREATE POLICY haysa_own_profile ON public.customer_profiles FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY haysa_staff_tables ON public.tables TO authenticated
  USING(haysa_private.is_staff(restaurant_id)) WITH CHECK(haysa_private.is_staff(restaurant_id));
REVOKE ALL ON public.customer_profiles,public.reservations,public.tables FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.customer_profiles FROM authenticated;
GRANT SELECT ON public.customer_profiles,public.reservations TO authenticated;
GRANT USAGE ON SCHEMA haysa_private TO authenticated;
GRANT EXECUTE ON FUNCTION haysa_private.is_staff(uuid) TO authenticated;

ALTER TABLE public.customer_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_loyalty_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY haysa_api_notifications ON public.customer_notifications TO haysa_customer_api USING(true) WITH CHECK(true);
CREATE POLICY haysa_api_reviews ON public.customer_reviews TO haysa_customer_api USING(true) WITH CHECK(true);
CREATE POLICY haysa_api_ledger ON public.customer_loyalty_ledger TO haysa_customer_api USING(true) WITH CHECK(true);
CREATE POLICY haysa_own_notifications ON public.customer_notifications FOR SELECT TO authenticated USING(customer_id=(SELECT auth.uid()));
CREATE POLICY haysa_own_reviews ON public.customer_reviews FOR SELECT TO authenticated USING(customer_id=(SELECT auth.uid()));
CREATE POLICY haysa_own_ledger ON public.customer_loyalty_ledger FOR SELECT TO authenticated USING(customer_id=(SELECT auth.uid()));
REVOKE ALL ON public.customer_notifications,public.customer_reviews,public.customer_loyalty_ledger FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.customer_notifications,public.customer_reviews,public.customer_loyalty_ledger TO authenticated;

CREATE FUNCTION public.customer_portal_restaurants() RETURNS jsonb LANGUAGE sql STABLE
SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'city',r.city,'address',r.address,
   'logo_url',r.logo_url,'description',r.description,'slug',r.slug,'phone',r.phone,
   'opening_hours',r.opening_hours,'status',r.status,'booking_enabled',coalesce(p.enabled,false)) ORDER BY r.name),'[]')
 FROM public.restaurants r LEFT JOIN haysa_private.booking_policy p ON p.restaurant_id=r.id WHERE r.status='active';
$$;

CREATE FUNCTION haysa_private.booking_json(booking public.reservations) RETURNS jsonb LANGUAGE sql STABLE
SET search_path='' AS $$ SELECT to_jsonb(booking)||jsonb_build_object(
  'restaurant_name',r.name,'restaurant_city',r.city,'restaurant_image',r.logo_url,
  'review',(SELECT jsonb_build_object('rating',rating,'feedback',feedback) FROM public.customer_reviews WHERE reservation_id=booking.id))
  FROM public.restaurants r WHERE r.id=booking.restaurant_id; $$;

CREATE FUNCTION public.customer_portal_profile() RETURNS jsonb LANGUAGE plpgsql STABLE
SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid := haysa_private.verified_customer(); result jsonb;
BEGIN
  SELECT jsonb_build_object('id',id,'name',name,'phone',phone,'city',city,'email',email,
    'preferences',preferences,'created_at',created_at) INTO result FROM public.customer_profiles WHERE user_id=identity;
  RETURN result;
END $$;
CREATE FUNCTION public.customer_portal_save_profile(p_name text,p_city text,p_email text DEFAULT NULL,p_preferences jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid := haysa_private.verified_customer(); verified_phone text;
BEGIN
  IF length(trim(p_name)) NOT BETWEEN 2 AND 100 OR length(trim(p_city)) NOT BETWEEN 2 AND 100
     OR (p_email IS NOT NULL AND p_email<>'' AND (length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
     OR (p_preferences IS NOT NULL AND (jsonb_typeof(p_preferences)<>'object' OR octet_length(p_preferences::text)>8192)) THEN
    RAISE EXCEPTION 'Invalid profile details' USING ERRCODE='22023';
  END IF;
  SELECT phone INTO verified_phone FROM auth.users WHERE id=identity;
  INSERT INTO public.customer_profiles(id,user_id,name,phone,city,email,preferences)
    VALUES(gen_random_uuid(),identity,trim(p_name),verified_phone,trim(p_city),nullif(trim(p_email),''),coalesce(p_preferences,'{}'))
    ON CONFLICT(user_id) WHERE user_id IS NOT NULL DO UPDATE SET name=excluded.name,phone=excluded.phone,
      city=excluded.city,email=CASE WHEN p_email IS NULL THEN public.customer_profiles.email ELSE nullif(trim(p_email),'') END,
      preferences=coalesce(p_preferences,public.customer_profiles.preferences),updated_at=now();
  RETURN public.customer_portal_profile();
END $$;

CREATE FUNCTION public.customer_portal_reservations() RETURNS jsonb LANGUAGE plpgsql STABLE
SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid := haysa_private.verified_customer(); result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(haysa_private.booking_json(r) ORDER BY r.created_at DESC),'[]') INTO result
   FROM public.reservations r WHERE customer_id=identity;
 RETURN result;
END $$;

CREATE FUNCTION haysa_private.parse_booking_time(value text) RETURNS timestamptz LANGUAGE plpgsql STABLE
SET search_path='' AS $$
DECLARE result timestamptz;
BEGIN
  IF value ~ '^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$' THEN result:=value::timestamptz;
  ELSIF value ~ '^[A-Z][a-z]+ [0-9]{1,2}, [0-9]{4}, [0-9]{1,2}:[0-9]{2} (AM|PM)$' THEN
    result:=to_timestamp(value,'FMMonth DD, YYYY, HH12:MI AM')::timestamp AT TIME ZONE 'Asia/Kolkata';
  ELSE RAISE EXCEPTION 'A dated booking time with timezone is required' USING ERRCODE='22023'; END IF;
  IF result<=now() OR result>now()+interval '90 days' THEN
    RAISE EXCEPTION 'Choose a time within the next 90 days' USING ERRCODE='22023'; END IF;
  RETURN result;
END $$;

CREATE FUNCTION haysa_private.available_table(restaurant uuid, guests integer, start_time timestamptz, excluded text DEFAULT NULL)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT t.id FROM public.tables t JOIN haysa_private.booking_policy p ON p.restaurant_id=t.restaurant_id
 WHERE t.restaurant_id=restaurant AND t.capacity>=guests AND p.enabled
 AND (start_time AT TIME ZONE p.timezone)::time >= p.opens_at
 AND (start_time AT TIME ZONE p.timezone)::date = ((start_time+make_interval(mins=>p.duration_minutes)) AT TIME ZONE p.timezone)::date
 AND ((start_time+make_interval(mins=>p.duration_minutes)) AT TIME ZONE p.timezone)::time <= p.closes_at
 AND t.status IN ('Vacant','Reserved') AND NOT EXISTS (
   SELECT 1 FROM public.reservations r WHERE r.restaurant_id=restaurant AND r.table_no=t.id
   AND r.status IN ('Expected','Seated') AND r.id IS DISTINCT FROM excluded
   AND (r.starts_at IS NULL OR tstzrange(r.starts_at,r.ends_at,'[)') && tstzrange(start_time,start_time+make_interval(mins=>p.duration_minutes),'[)')))
 -- Unmapped legacy assignments are not safe to ignore when calculating capacity.
 AND NOT EXISTS(SELECT 1 FROM public.reservations legacy WHERE legacy.restaurant_id=restaurant
   AND legacy.status IN ('Expected','Seated') AND legacy.id IS DISTINCT FROM excluded
   AND NOT EXISTS(SELECT 1 FROM public.tables known WHERE known.restaurant_id=restaurant AND known.id=legacy.table_no)
   AND (legacy.starts_at IS NULL OR tstzrange(legacy.starts_at,legacy.ends_at,'[)') && tstzrange(start_time,start_time+make_interval(mins=>p.duration_minutes),'[)')))
 ORDER BY t.capacity,t.id LIMIT 1;
$$;
CREATE FUNCTION public.customer_portal_availability(p_restaurant_id uuid,p_party_size integer,p_time text,p_exclude_reservation_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.verified_customer(); start_time timestamptz; assigned text;
BEGIN
 IF p_party_size NOT BETWEEN 1 AND 20 OR p_party_size IS NULL THEN RAISE EXCEPTION 'Invalid guest count' USING ERRCODE='22023'; END IF;
 IF p_exclude_reservation_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.reservations WHERE id=p_exclude_reservation_id AND customer_id=identity) THEN
   RAISE EXCEPTION 'Reservation not found' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.restaurants WHERE id=p_restaurant_id AND status='active') THEN
   RAISE EXCEPTION 'Restaurant unavailable' USING ERRCODE='22023'; END IF;
 start_time:=haysa_private.parse_booking_time(p_time);
 assigned:=haysa_private.available_table(p_restaurant_id,p_party_size,start_time,p_exclude_reservation_id);
 RETURN jsonb_build_object('available',assigned IS NOT NULL,'message',CASE WHEN assigned IS NULL THEN 'No table available for this time and party size.' ELSE 'Available now; checked again when you submit.' END);
END $$;

CREATE FUNCTION public.customer_portal_create_reservation(p_request_id uuid,p_restaurant_id uuid,p_time text,p_party_size integer,p_notes text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.verified_customer(); profile public.customer_profiles; booking public.reservations;
  start_time timestamptz; assigned text; fingerprint text;
BEGIN
 IF p_request_id IS NULL OR p_party_size IS NULL OR p_party_size NOT BETWEEN 1 AND 20 OR length(coalesce(p_notes,''))>2000 THEN
   RAISE EXCEPTION 'Invalid booking details' USING ERRCODE='22023'; END IF;
 fingerprint:=md5(jsonb_build_array(p_restaurant_id,p_time,p_party_size,coalesce(p_notes,''))::text);
 -- Per-customer and per-restaurant transaction locks serialize rate checks,
 -- idempotency and allocation; the exclusion constraint is a second safeguard.
 PERFORM pg_advisory_xact_lock(hashtextextended(identity::text,0));
 SELECT * INTO booking FROM public.reservations WHERE customer_id=identity AND request_id=p_request_id;
 IF FOUND THEN
   IF booking.request_fingerprint<>fingerprint THEN RAISE EXCEPTION 'Request key already used for different booking details' USING ERRCODE='22023'; END IF;
   RETURN haysa_private.booking_json(booking);
 END IF;
 IF (SELECT count(*) FROM public.reservations WHERE customer_id=identity AND created_at>now()-interval '1 hour')>=10 THEN
   RAISE EXCEPTION 'Too many booking requests. Try again later.' USING ERRCODE='P0001'; END IF;
 SELECT * INTO profile FROM public.customer_profiles WHERE user_id=identity;
 IF NOT FOUND THEN RAISE EXCEPTION 'Complete your profile before booking' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.restaurants WHERE id=p_restaurant_id AND status='active') THEN
   RAISE EXCEPTION 'Restaurant unavailable' USING ERRCODE='22023'; END IF;
 start_time:=haysa_private.parse_booking_time(p_time);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_restaurant_id::text,1));
 assigned:=haysa_private.available_table(p_restaurant_id,p_party_size,start_time);
 IF assigned IS NULL THEN RAISE EXCEPTION 'This time is no longer available. Choose another time.' USING ERRCODE='23P01'; END IF;
 INSERT INTO public.reservations(id,restaurant_id,customer_id,guest_name,phone,time,starts_at,ends_at,party_size,table_no,status,notes,request_id,request_fingerprint)
 VALUES('RES-'||gen_random_uuid()::text,p_restaurant_id,identity,profile.name,profile.phone,p_time,start_time,
   start_time+make_interval(mins=>(SELECT duration_minutes FROM haysa_private.booking_policy WHERE restaurant_id=p_restaurant_id)),p_party_size,assigned,'Expected',p_notes,p_request_id,fingerprint)
 RETURNING * INTO booking;
 RETURN haysa_private.booking_json(booking);
END $$;

CREATE FUNCTION public.customer_portal_update_reservation(p_id text,p_time text DEFAULT NULL,p_party_size integer DEFAULT NULL,p_notes text DEFAULT NULL,p_version bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.verified_customer(); booking public.reservations; start_time timestamptz; assigned text;
BEGIN
 SELECT * INTO booking FROM public.reservations WHERE id=p_id AND customer_id=identity FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Reservation not found' USING ERRCODE='42501'; END IF;
 IF booking.status<>'Expected' OR booking.starts_at IS NULL OR booking.starts_at<=now() THEN
   RAISE EXCEPTION 'This reservation can no longer be modified' USING ERRCODE='22023'; END IF;
 IF p_version IS NOT NULL AND booking.version<>p_version THEN RAISE EXCEPTION 'Booking changed. Refresh before editing.' USING ERRCODE='40001'; END IF;
 IF p_party_size IS NOT NULL AND p_party_size NOT BETWEEN 1 AND 20 OR length(coalesce(p_notes,''))>2000 THEN
   RAISE EXCEPTION 'Invalid booking details' USING ERRCODE='22023'; END IF;
 start_time:=CASE WHEN p_time IS NULL THEN booking.starts_at ELSE haysa_private.parse_booking_time(p_time) END;
 PERFORM pg_advisory_xact_lock(hashtextextended(booking.restaurant_id::text,1));
 assigned:=haysa_private.available_table(booking.restaurant_id,coalesce(p_party_size,booking.party_size),start_time,p_id);
 IF assigned IS NULL THEN RAISE EXCEPTION 'No table available for this change' USING ERRCODE='23P01'; END IF;
 UPDATE public.reservations SET time=coalesce(p_time,time),starts_at=start_time,
   ends_at=start_time+make_interval(mins=>(SELECT duration_minutes FROM haysa_private.booking_policy WHERE restaurant_id=booking.restaurant_id)),
   party_size=coalesce(p_party_size,party_size),table_no=assigned,notes=coalesce(p_notes,notes),updated_at=now()
   WHERE id=p_id AND customer_id=identity RETURNING * INTO booking;
 RETURN haysa_private.booking_json(booking);
END $$;
CREATE FUNCTION public.customer_portal_cancel_reservation(p_id text,p_version bigint DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.verified_customer(); booking public.reservations;
BEGIN
 SELECT * INTO booking FROM public.reservations WHERE id=p_id AND customer_id=identity FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Reservation not found' USING ERRCODE='42501'; END IF;
 IF booking.status='Cancelled' THEN RETURN haysa_private.booking_json(booking); END IF;
 IF p_version IS NOT NULL AND booking.version<>p_version THEN RAISE EXCEPTION 'Booking changed. Refresh before cancelling.' USING ERRCODE='40001'; END IF;
 IF booking.status<>'Expected' OR booking.starts_at IS NULL OR booking.starts_at<=now() THEN
   RAISE EXCEPTION 'This reservation can no longer be cancelled online' USING ERRCODE='22023'; END IF;
 UPDATE public.reservations SET status='Cancelled',updated_at=now() WHERE id=p_id AND customer_id=identity RETURNING * INTO booking;
 RETURN haysa_private.booking_json(booking);
END $$;

CREATE FUNCTION haysa_private.booking_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE event_type text; changed boolean;
BEGIN
 IF TG_OP='UPDATE' THEN
   IF NEW.id<>OLD.id OR NEW.customer_id IS DISTINCT FROM OLD.customer_id OR NEW.restaurant_id<>OLD.restaurant_id THEN
     RAISE EXCEPTION 'Reservation identity is immutable' USING ERRCODE='42501'; END IF;
   IF OLD.status IN ('Completed','Cancelled') AND NEW.status<>OLD.status THEN
     RAISE EXCEPTION 'A terminal reservation status cannot be reopened' USING ERRCODE='22023'; END IF;
   changed := (to_jsonb(NEW)-'updated_at'-'version') IS DISTINCT FROM (to_jsonb(OLD)-'updated_at'-'version');
   NEW.version:=OLD.version+CASE WHEN changed THEN 1 ELSE 0 END;
 ELSE changed:=true; END IF;
 IF NEW.customer_id IS NULL OR NOT changed THEN RETURN NEW; END IF;
 event_type:=CASE WHEN TG_OP='INSERT' THEN 'submitted' WHEN NEW.status='Cancelled' THEN 'cancelled'
   WHEN NEW.status='Completed' THEN 'completed' WHEN TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN 'status_changed' ELSE 'modified' END;
 INSERT INTO public.customer_notifications(customer_id,reservation_id,event_key,kind,title,body)
 VALUES(NEW.customer_id,NEW.id,NEW.id||':'||NEW.version,event_type,'Reservation '||replace(event_type,'_',' '),
   'Reservation '||NEW.id||' · '||NEW.status) ON CONFLICT DO NOTHING;
 IF NEW.status='Completed' AND (SELECT enabled FROM haysa_private.loyalty_policy WHERE singleton) THEN
   INSERT INTO public.customer_loyalty_ledger(customer_id,reservation_id,points)
   SELECT NEW.customer_id,NEW.id,points_per_visit FROM haysa_private.loyalty_policy WHERE singleton ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
-- AFTER would persist version separately. BEFORE needs no second update; the
-- notification FK is deferred until the new booking exists in this transaction.
ALTER TABLE public.customer_notifications ALTER CONSTRAINT customer_notifications_reservation_id_fkey DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE public.customer_loyalty_ledger ALTER CONSTRAINT customer_loyalty_ledger_reservation_id_fkey DEFERRABLE INITIALLY DEFERRED;
CREATE TRIGGER haysa_customer_booking_event BEFORE INSERT OR UPDATE ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION haysa_private.booking_event();

CREATE FUNCTION public.customer_portal_notifications() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.verified_customer(); result jsonb;
BEGIN
 INSERT INTO public.customer_notifications(customer_id,reservation_id,event_key,kind,title,body)
 SELECT identity,r.id,'reminder:'||r.id||':'||r.version,'reminder','Your table is coming up',r.time
 FROM public.reservations r JOIN public.customer_profiles p ON p.user_id=identity
 WHERE r.customer_id=identity AND r.status='Expected' AND r.starts_at>now() AND r.starts_at<=now()+interval '1 hour'
 AND coalesce((p.preferences#>>'{notifications,in_app}')::boolean,true) ON CONFLICT DO NOTHING;
 SELECT coalesce(jsonb_agg(to_jsonb(n) ORDER BY n.created_at DESC),'[]') INTO result FROM
   (SELECT id,reservation_id,kind,title,body,created_at,read_at,delivery_status FROM public.customer_notifications
    WHERE customer_id=identity ORDER BY created_at DESC LIMIT 100) n;
 RETURN result;
END $$;
CREATE FUNCTION public.customer_portal_read_notifications(p_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.verified_customer();
BEGIN
 UPDATE public.customer_notifications SET read_at=coalesce(read_at,now()) WHERE customer_id=identity AND (p_id IS NULL OR id=p_id);
 RETURN public.customer_portal_notifications();
END $$;
CREATE FUNCTION public.customer_portal_loyalty() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.verified_customer(); result jsonb;
BEGIN
 SELECT jsonb_build_object('enabled',p.enabled,'points',coalesce((SELECT sum(points) FROM public.customer_loyalty_ledger WHERE customer_id=identity),0),
   'thresholds',jsonb_build_array(p.silver_threshold,p.gold_threshold,p.platinum_threshold),
   'history',coalesce((SELECT jsonb_agg(to_jsonb(l) ORDER BY created_at DESC) FROM public.customer_loyalty_ledger l WHERE customer_id=identity),'[]'),
   'rewards','[]'::jsonb) INTO result FROM haysa_private.loyalty_policy p WHERE singleton;
 RETURN result;
END $$;
CREATE FUNCTION public.customer_portal_review(p_id text,p_rating integer,p_feedback text) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.verified_customer(); result jsonb;
BEGIN
 IF p_rating NOT BETWEEN 1 AND 5 OR p_rating IS NULL OR p_feedback IS NULL OR length(p_feedback)>2000 THEN RAISE EXCEPTION 'Invalid review' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.reservations WHERE id=p_id AND customer_id=identity AND status='Completed') THEN RAISE EXCEPTION 'Only your completed bookings can be reviewed' USING ERRCODE='42501'; END IF;
 INSERT INTO public.customer_reviews(reservation_id,customer_id,rating,feedback) VALUES(p_id,identity,p_rating,p_feedback)
 ON CONFLICT(reservation_id) DO NOTHING;
 SELECT to_jsonb(r) INTO result FROM public.customer_reviews r WHERE reservation_id=p_id AND customer_id=identity;
 IF result->>'feedback'<>p_feedback OR (result->>'rating')::integer<>p_rating THEN
   RAISE EXCEPTION 'A review already exists for this reservation' USING ERRCODE='22023'; END IF;
 RETURN result;
END $$;

-- Only this narrow, non-login role owns definer functions. It cannot create
-- objects, change grants, bypass RLS or be assumed by API clients.
DO $$ DECLARE item record; BEGIN
 FOR item IN SELECT p.oid::regprocedure AS identity,n.nspname,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='haysa_private' OR (n.nspname='public' AND p.proname LIKE 'customer_portal_%') LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',item.identity);
   EXECUTE format('ALTER FUNCTION %s OWNER TO haysa_customer_api',item.identity);
   IF item.nspname='public' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',item.identity); END IF;
 END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION haysa_private.is_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_restaurants() TO anon;
COMMIT;

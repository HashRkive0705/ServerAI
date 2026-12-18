-- Candidate only. Requires the reviewed walk-in visits and reservation-order
-- candidates. Install solely through a separately authorized staging operator.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regclass('haysa_private.walkin_visits') IS NULL
    OR to_regprocedure('haysa_private.require_walkin_floor(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Anonymous arrivals require reviewed walk-in visits and isolated staging';
  END IF;
END $$;
ALTER TABLE haysa_private.walkin_visits ALTER COLUMN waitlist_id DROP NOT NULL;
ALTER TABLE haysa_private.walkin_visits ADD COLUMN party_size integer;
UPDATE haysa_private.walkin_visits v SET party_size=w.size
  FROM public.waitlist_entries w WHERE w.id=v.waitlist_id;
ALTER TABLE haysa_private.walkin_visits ALTER COLUMN party_size SET DEFAULT 2;
UPDATE haysa_private.walkin_visits SET party_size=2 WHERE party_size IS NULL;
ALTER TABLE haysa_private.walkin_visits ALTER COLUMN party_size SET NOT NULL;
ALTER TABLE haysa_private.walkin_visits ADD CONSTRAINT walkin_party_size CHECK(party_size > 0);

CREATE FUNCTION haysa_private.capture_walkin_party_size() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.waitlist_id IS NOT NULL THEN
    SELECT size INTO STRICT NEW.party_size FROM public.waitlist_entries WHERE id=NEW.waitlist_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.capture_walkin_party_size() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER capture_walkin_party_size BEFORE INSERT ON haysa_private.walkin_visits
  FOR EACH ROW EXECUTE FUNCTION haysa_private.capture_walkin_party_size();

-- Retain every terminal's request, including requests that recover the same
-- active table visit. A retry remains bound to that visit after a table move.
CREATE TABLE haysa_private.walkin_start_requests (
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  request_id uuid NOT NULL,
  initial_table_id text NOT NULL REFERENCES public.tables(id),
  party_size integer NOT NULL CHECK(party_size > 0),
  visit_id uuid NOT NULL REFERENCES haysa_private.walkin_visits(id),
  requested_by uuid NOT NULL,
  PRIMARY KEY(restaurant_id,request_id)
);
ALTER TABLE haysa_private.walkin_start_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.walkin_start_requests FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.serverai_start_anonymous_visit(p_venue uuid,p_table text,p_size integer,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE visit haysa_private.walkin_visits%ROWTYPE;
  prior haysa_private.walkin_start_requests%ROWTYPE;
  target public.tables%ROWTYPE;
BEGIN
  PERFORM haysa_private.require_walkin_floor(p_venue);
  IF p_request IS NULL OR p_size IS NULL OR p_size < 1 THEN
    RAISE EXCEPTION 'Valid request and party size required' USING ERRCODE='22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_venue::text,1));
  SELECT * INTO prior FROM haysa_private.walkin_start_requests
    WHERE restaurant_id=p_venue AND request_id=p_request;
  IF FOUND THEN
    IF prior.initial_table_id IS DISTINCT FROM p_table OR prior.party_size IS DISTINCT FROM p_size THEN
      RAISE EXCEPTION 'Arrival request already used for different details' USING ERRCODE='22023';
    END IF;
    SELECT * INTO STRICT visit FROM haysa_private.walkin_visits WHERE id=prior.visit_id;
  ELSE
    SELECT * INTO target FROM public.tables
      WHERE restaurant_id=p_venue AND id=p_table FOR UPDATE;
    IF NOT FOUND OR target.capacity IS NULL OR target.capacity < p_size
      OR target.status NOT IN ('Vacant','available','Occupied','occupied') THEN
      RAISE EXCEPTION 'Table unavailable for this party' USING ERRCODE='23P01';
    END IF;
    SELECT * INTO visit FROM haysa_private.walkin_visits
      WHERE restaurant_id=p_venue AND table_id=p_table AND status='active' FOR UPDATE;
    IF FOUND THEN
      IF visit.party_size<>p_size THEN
        RAISE EXCEPTION 'An active visit already occupies this table' USING ERRCODE='23P01';
      END IF;
    ELSE
      IF target.status NOT IN ('Vacant','available') THEN
        RAISE EXCEPTION 'Occupied table requires verified existing visit recovery' USING ERRCODE='23P01';
      END IF;
      IF EXISTS(SELECT FROM public.reservations r WHERE r.restaurant_id=p_venue
        AND r.status IN ('Expected','Seated')
        AND (r.table_no IN (target.id,target.table_number::text,'Table '||target.table_number::text)
          OR (r.starts_at IS NULL AND NULLIF(r.table_no,'') IS NOT NULL
            AND NOT EXISTS(SELECT FROM public.tables known
              WHERE known.restaurant_id=p_venue AND known.id=r.table_no)))
        AND (r.status='Seated' OR r.starts_at IS NULL OR
          tstzrange(r.starts_at,r.ends_at,'[)') && tstzrange(now(),now()+interval '2 hours','[)'))) THEN
        RAISE EXCEPTION 'Table conflicts with a reservation' USING ERRCODE='23P01';
      END IF;
      INSERT INTO haysa_private.walkin_visits(restaurant_id,waitlist_id,table_id,guest_name,seated_by,changed_by,party_size)
        VALUES(p_venue,NULL,p_table,'Walk-in party',haysa_private.request_user_id(),haysa_private.request_user_id(),p_size)
        RETURNING * INTO visit;
      UPDATE public.tables SET status=CASE WHEN target.status='available' THEN 'occupied' ELSE 'Occupied' END,
        current_guest='Walk-in party' WHERE id=p_table AND restaurant_id=p_venue;
    END IF;
    INSERT INTO haysa_private.walkin_start_requests
      (restaurant_id,request_id,initial_table_id,party_size,visit_id,requested_by)
      VALUES(p_venue,p_request,p_table,p_size,visit.id,haysa_private.request_user_id());
  END IF;
  RETURN jsonb_build_object('id',visit.id,'table_id',visit.table_id,'guest_name',visit.guest_name,
    'revision',visit.revision,'status',visit.status,'party_size',visit.party_size);
END $$;
REVOKE ALL ON FUNCTION public.serverai_start_anonymous_visit(uuid,text,integer,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_start_anonymous_visit(uuid,text,integer,uuid) TO authenticated;

-- The existing move RPC must use the persisted party size for arrivals with
-- no waitlist record. Existing named waitlist visits retain their own size.
DO $$
DECLARE body text:=pg_catalog.pg_get_functiondef('public.serverai_change_walkin_visit(uuid,uuid,uuid,text,text)'::regprocedure);
BEGIN
  IF strpos(body,'SELECT size INTO party_size FROM public.waitlist_entries WHERE id=visit.waitlist_id;')=0 THEN
    RAISE EXCEPTION 'Walk-in move definition differs; review compatibility first';
  END IF;
  EXECUTE replace(body,'SELECT size INTO party_size FROM public.waitlist_entries WHERE id=visit.waitlist_id;',
    'party_size := visit.party_size;');
END $$;
-- Prevent the generic POS route from silently omitting an active visit link.
-- Existing ticket replays remain valid; their original identity stays immutable.
DO $$
DECLARE body text:=pg_catalog.pg_get_functiondef('haysa_private.guard_walkin_order_link()'::regprocedure);
BEGIN
  IF strpos(body,'IF NEW.walkin_visit_id IS NULL THEN RETURN NEW; END IF;')=0 THEN
    RAISE EXCEPTION 'Walk-in order guard differs; review compatibility first';
  END IF;
  EXECUTE replace(body,'IF NEW.walkin_visit_id IS NULL THEN RETURN NEW; END IF;',
    'IF NEW.walkin_visit_id IS NULL THEN
      IF NOT EXISTS(SELECT FROM public.orders o WHERE o.id=NEW.id AND o.restaurant_id=NEW.restaurant_id)
        AND EXISTS(SELECT FROM haysa_private.walkin_visits v JOIN public.tables t ON t.id=v.table_id
          AND t.restaurant_id=v.restaurant_id WHERE v.restaurant_id=NEW.restaurant_id AND v.status=''active''
          AND NEW.table_no IN (t.id,t.table_number::text,''Table ''||t.table_number::text)) THEN
        RAISE EXCEPTION ''Start the order from its occupied floor table to preserve visit identity'' USING ERRCODE=''22023'';
      END IF;
      RETURN NEW;
    END IF;');
END $$;
-- No account link, contact address, phone, consent or loyalty entitlement is
-- created here. Identity linking requires a separate reviewed verification flow.
COMMIT;

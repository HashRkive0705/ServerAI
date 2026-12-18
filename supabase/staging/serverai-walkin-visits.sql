BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regprocedure('haysa_private.guard_reservation_order_link()') IS NULL THEN
    RAISE EXCEPTION 'Walk-in visits require the reservation order links candidate and isolated staging';
  END IF;
END $$;

CREATE TABLE haysa_private.walkin_visits (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  waitlist_id text NOT NULL UNIQUE REFERENCES public.waitlist_entries(id),
  table_id text NOT NULL REFERENCES public.tables(id),
  guest_name text NOT NULL,
  seated_by uuid NOT NULL,
  changed_by uuid NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
  revision uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE UNIQUE INDEX walkin_active_table ON haysa_private.walkin_visits(restaurant_id,table_id) WHERE status='active';
ALTER TABLE haysa_private.walkin_visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.walkin_visits FROM PUBLIC,anon,authenticated;
CREATE FUNCTION haysa_private.active_walkin_for_table(p_venue uuid,p_table text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT haysa_private.is_staff(p_venue) AND NOT haysa_private.is_kitchen_actor() AND EXISTS(SELECT FROM haysa_private.walkin_visits
    WHERE restaurant_id=p_venue AND table_id=p_table AND status='active')
$$;
REVOKE ALL ON FUNCTION haysa_private.active_walkin_for_table(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION haysa_private.active_walkin_for_table(uuid,text) TO authenticated;
CREATE FUNCTION haysa_private.guard_walkin_table() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF current_user<>'postgres' AND
    (NEW.status,NEW.current_guest) IS DISTINCT FROM (OLD.status,OLD.current_guest) AND
    haysa_private.active_walkin_for_table(OLD.restaurant_id,OLD.id) THEN
    RAISE EXCEPTION 'Use the walk-in visit operation to change an occupied table' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.guard_walkin_table() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER serverai_guard_walkin_table BEFORE UPDATE ON public.tables
FOR EACH ROW EXECUTE FUNCTION haysa_private.guard_walkin_table();
ALTER TABLE public.orders ADD COLUMN walkin_visit_id uuid REFERENCES haysa_private.walkin_visits(id);
CREATE INDEX orders_walkin_visit ON public.orders(restaurant_id,walkin_visit_id) WHERE walkin_visit_id IS NOT NULL;

CREATE FUNCTION haysa_private.require_walkin_floor(p_venue uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  IF NOT haysa_private.is_staff(p_venue) OR haysa_private.is_kitchen_actor() THEN
    RAISE EXCEPTION 'Floor staff membership required' USING ERRCODE='42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION haysa_private.require_walkin_floor(uuid) FROM PUBLIC,anon,authenticated;

ALTER FUNCTION public.serverai_seat_waitlist(uuid,text,text) RENAME TO serverai_seat_waitlist_unlinked;
REVOKE ALL ON FUNCTION public.serverai_seat_waitlist_unlinked(uuid,text,text) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.serverai_seat_waitlist(p_restaurant_id uuid,p_waitlist_id text,p_table_id text)
RETURNS TABLE(waitlist_id text,table_id text,guest_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE visit haysa_private.walkin_visits%ROWTYPE; seated record;
BEGIN
  PERFORM haysa_private.require_walkin_floor(p_restaurant_id);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_restaurant_id::text,1));
  SELECT * INTO visit FROM haysa_private.walkin_visits v
    WHERE v.restaurant_id=p_restaurant_id AND v.waitlist_id=p_waitlist_id FOR UPDATE;
  IF FOUND THEN
    IF visit.status<>'active' OR visit.table_id<>p_table_id THEN
      RAISE EXCEPTION 'Walk-in already seated or closed; refresh the floor' USING ERRCODE='22023';
    END IF;
    RETURN QUERY SELECT visit.waitlist_id,visit.table_id,visit.guest_name;
    RETURN;
  END IF;
  SELECT * INTO STRICT seated FROM public.serverai_seat_waitlist_unlinked(p_restaurant_id,p_waitlist_id,p_table_id);
  INSERT INTO haysa_private.walkin_visits(restaurant_id,waitlist_id,table_id,guest_name,seated_by,changed_by)
    VALUES(p_restaurant_id,seated.waitlist_id,seated.table_id,seated.guest_name,
      haysa_private.request_user_id(),haysa_private.request_user_id());
  RETURN QUERY SELECT seated.waitlist_id::text,seated.table_id::text,seated.guest_name::text;
END $$;

CREATE FUNCTION public.serverai_walkin_visit_for_table(p_venue uuid,p_table text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM haysa_private.require_walkin_floor(p_venue);
  RETURN (SELECT jsonb_build_object('id',v.id,'guest_name',v.guest_name,'revision',v.revision,'table_id',v.table_id)
    FROM haysa_private.walkin_visits v WHERE v.restaurant_id=p_venue AND v.table_id=p_table AND v.status='active');
END $$;

CREATE FUNCTION public.serverai_change_walkin_visit(p_venue uuid,p_visit uuid,p_revision uuid,p_action text,p_table text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE visit haysa_private.walkin_visits%ROWTYPE; target public.tables%ROWTYPE; party_size integer;
BEGIN
  PERFORM haysa_private.require_walkin_floor(p_venue);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_venue::text,1));
  SELECT * INTO visit FROM haysa_private.walkin_visits v WHERE v.id=p_visit AND v.restaurant_id=p_venue FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF (p_action='move' AND visit.status='active' AND visit.table_id=p_table)
    OR (p_action IN ('completed','cancelled') AND visit.status=p_action) THEN RETURN true; END IF;
  IF visit.status<>'active' OR visit.revision IS DISTINCT FROM p_revision THEN RETURN false; END IF;
  IF p_action='move' THEN
    SELECT * INTO target FROM public.tables t WHERE t.restaurant_id=p_venue AND t.id=p_table FOR UPDATE;
    SELECT size INTO party_size FROM public.waitlist_entries WHERE id=visit.waitlist_id;
    IF target.id IS NULL OR target.status NOT IN ('Vacant','available') OR target.capacity<party_size
      OR EXISTS (SELECT FROM haysa_private.walkin_visits v WHERE v.restaurant_id=p_venue AND v.table_id=p_table AND v.status='active')
      OR EXISTS(SELECT FROM public.reservations r WHERE r.restaurant_id=p_venue AND r.status IN ('Expected','Seated')
        AND (r.table_no IN (target.id,target.table_number::text,'Table '||target.table_number::text)
          OR (r.starts_at IS NULL AND NULLIF(r.table_no,'') IS NOT NULL
            AND NOT EXISTS(SELECT FROM public.tables known WHERE known.restaurant_id=p_venue AND known.id=r.table_no)))
        AND (r.status='Seated' OR r.starts_at IS NULL OR tstzrange(r.starts_at,r.ends_at,'[)') &&
          tstzrange(now(),now()+interval '2 hours','[)'))) THEN RETURN false; END IF;
    UPDATE public.tables SET status=CASE WHEN target.status='available' THEN 'occupied' ELSE 'Occupied' END,
      current_guest=visit.guest_name WHERE id=target.id AND restaurant_id=p_venue;
  ELSIF p_action IN ('completed','cancelled') THEN
    IF EXISTS(SELECT FROM public.orders o WHERE o.walkin_visit_id=visit.id
      AND (CASE WHEN p_action='cancelled' THEN o.status<>'Cancelled' ELSE o.status NOT IN ('Served','Completed','Cancelled') END))
    THEN RETURN false; END IF;
  ELSE RETURN false;
  END IF;
  UPDATE public.tables SET status=CASE WHEN status='occupied' THEN 'available' ELSE 'Vacant' END,current_guest=NULL
    WHERE id=visit.table_id AND restaurant_id=p_venue;
  UPDATE haysa_private.walkin_visits SET table_id=CASE WHEN p_action='move' THEN p_table ELSE table_id END,
    status=CASE WHEN p_action='move' THEN status ELSE p_action END,
    changed_by=haysa_private.request_user_id(),revision=pg_catalog.gen_random_uuid() WHERE id=visit.id;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.serverai_seat_waitlist(uuid,text,text),public.serverai_walkin_visit_for_table(uuid,text),
  public.serverai_change_walkin_visit(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_seat_waitlist(uuid,text,text),public.serverai_walkin_visit_for_table(uuid,text),
  public.serverai_change_walkin_visit(uuid,uuid,uuid,text,text) TO authenticated;

-- Walk-in orders use the shared table snapshot column but own an independent visit identity.
DO $$
DECLARE original text := pg_get_functiondef('haysa_private.guard_reservation_order_link()'::regprocedure);
BEGIN
  IF strpos(original,'IF NEW.reservation_id IS NULL AND NEW.visit_table_id IS NULL THEN RETURN NEW; END IF;')=0
    OR strpos(original,'IF TG_OP=''UPDATE'' THEN')=0 THEN RAISE EXCEPTION 'Unexpected reservation link guard'; END IF;
  EXECUTE replace(replace(original,
    'IF TG_OP=''UPDATE'' THEN','IF TG_OP=''UPDATE'' THEN IF OLD.walkin_visit_id IS NOT NULL OR NEW.walkin_visit_id IS NOT NULL THEN RETURN NEW; END IF;'),
    'IF NEW.reservation_id IS NULL AND NEW.visit_table_id IS NULL THEN RETURN NEW; END IF;',
    'IF NEW.walkin_visit_id IS NOT NULL OR (NEW.reservation_id IS NULL AND NEW.visit_table_id IS NULL) THEN RETURN NEW; END IF;');
END $$;
CREATE FUNCTION haysa_private.guard_walkin_order_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE visit haysa_private.walkin_visits%ROWTYPE; label text;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.walkin_visit_id IS DISTINCT FROM OLD.walkin_visit_id OR
      (OLD.walkin_visit_id IS NOT NULL AND
       (NEW.reservation_id,NEW.visit_table_id,NEW.table_no,NEW.customer_name,NEW.restaurant_id)
       IS DISTINCT FROM (OLD.reservation_id,OLD.visit_table_id,OLD.table_no,OLD.customer_name,OLD.restaurant_id))
    THEN RAISE EXCEPTION 'Walk-in order identity is immutable' USING ERRCODE='42501'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.walkin_visit_id IS NULL THEN RETURN NEW; END IF;
  PERFORM haysa_private.require_walkin_floor(NEW.restaurant_id);
  IF NEW.reservation_id IS NOT NULL OR NEW.visit_table_id IS NULL THEN
    RAISE EXCEPTION 'Walk-in and reservation identities cannot overlap' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT FROM public.orders o WHERE o.id=NEW.id AND o.restaurant_id=NEW.restaurant_id) THEN
    IF NOT EXISTS(SELECT FROM public.orders o WHERE o.id=NEW.id AND o.restaurant_id=NEW.restaurant_id
      AND o.walkin_visit_id=NEW.walkin_visit_id AND o.visit_table_id=NEW.visit_table_id) THEN
      RAISE EXCEPTION 'Order already belongs to another visit' USING ERRCODE='23505'; END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO visit FROM haysa_private.walkin_visits v WHERE v.id=NEW.walkin_visit_id AND v.restaurant_id=NEW.restaurant_id FOR SHARE;
  SELECT table_number::text INTO label FROM public.tables WHERE id=NEW.visit_table_id AND restaurant_id=NEW.restaurant_id;
  IF visit.id IS NULL OR visit.status<>'active' OR visit.table_id<>NEW.visit_table_id OR label IS DISTINCT FROM NEW.table_no THEN
    RAISE EXCEPTION 'Walk-in is no longer seated at this table' USING ERRCODE='22023'; END IF;
  NEW.customer_name := visit.guest_name;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.guard_walkin_order_link() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER serverai_guard_walkin_order_link BEFORE INSERT OR UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION haysa_private.guard_walkin_order_link();

CREATE FUNCTION public.serverai_visit_sandbox_reconciliation(p_venue uuid,p_walkin uuid,p_reservation text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT haysa_private.is_manager(p_venue) THEN
    RAISE EXCEPTION 'Venue manager required' USING ERRCODE='42501'; END IF;
  IF (p_walkin IS NULL)=(p_reservation IS NULL) THEN
    RAISE EXCEPTION 'Exactly one visit identity is required' USING ERRCODE='22023'; END IF;
  IF NOT (EXISTS(SELECT FROM haysa_private.walkin_visits v WHERE v.id=p_walkin AND v.restaurant_id=p_venue)
    OR EXISTS(SELECT FROM public.reservations r WHERE r.id=p_reservation AND r.restaurant_id=p_venue))
    THEN RAISE EXCEPTION 'Visit unavailable' USING ERRCODE='42501'; END IF;
  RETURN (SELECT jsonb_build_object('currency','INR','orders',count(*),
    'saved_minor',coalesce(sum(round(o.total*100)) FILTER (WHERE o.status<>'Cancelled'),0)::text,
    'cancelled_minor',coalesce(sum(round(o.total*100)) FILTER (WHERE o.status='Cancelled'),0)::text,
    'unbound_orders',count(*) FILTER (WHERE p.id IS NULL AND o.status<>'Cancelled'),
    'amount_mismatches',count(*) FILTER (WHERE p.id IS NOT NULL AND
      (p.amount IS DISTINCT FROM round(o.total*100) OR p.currency<>'INR')),
    'captured_minor',coalesce(sum(p.amount) FILTER (WHERE p.state IN ('paid','partially_refunded','refunded') AND p.currency='INR'),0)::text,
    'refunded_minor',coalesce(sum(p.refunded_amount) FILTER (WHERE p.currency='INR'),0)::text)
    FROM public.orders o LEFT JOIN haysa_private.sandbox_payments p
      ON p.restaurant_id=o.restaurant_id AND p.order_id=o.id
    WHERE o.restaurant_id=p_venue AND (o.walkin_visit_id=p_walkin OR o.reservation_id=p_reservation));
END $$;
REVOKE ALL ON FUNCTION public.serverai_visit_sandbox_reconciliation(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_visit_sandbox_reconciliation(uuid,uuid,text) TO authenticated;
COMMIT;

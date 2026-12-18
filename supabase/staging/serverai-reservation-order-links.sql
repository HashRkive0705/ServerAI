BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regprocedure('haysa_private.require_kitchen_venue(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Reservation order links require verified isolated staging';
  END IF;
END $$;

ALTER TABLE public.orders ADD COLUMN reservation_id text REFERENCES public.reservations(id);
ALTER TABLE public.orders ADD COLUMN visit_table_id text REFERENCES public.tables(id);
CREATE INDEX orders_reservation_lookup ON public.orders(restaurant_id,reservation_id)
  WHERE reservation_id IS NOT NULL;

CREATE FUNCTION haysa_private.guard_reservation_order_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE visit public.reservations%ROWTYPE; seated_table public.tables%ROWTYPE;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.reservation_id,NEW.visit_table_id) IS DISTINCT FROM (OLD.reservation_id,OLD.visit_table_id) THEN
      RAISE EXCEPTION 'Order visit identity is immutable' USING ERRCODE='42501';
    END IF;
    IF OLD.reservation_id IS NOT NULL AND
      (NEW.table_no,NEW.customer_name) IS DISTINCT FROM (OLD.table_no,OLD.customer_name) THEN
      RAISE EXCEPTION 'Linked order retains its original guest and table' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.reservation_id IS NULL AND NEW.visit_table_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.reservation_id IS NULL OR NEW.visit_table_id IS NULL THEN
    RAISE EXCEPTION 'Reservation and table are required together' USING ERRCODE='22023';
  END IF;
  IF NOT haysa_private.is_staff(NEW.restaurant_id) OR haysa_private.is_kitchen_actor() THEN
    RAISE EXCEPTION 'Floor staff membership required' USING ERRCODE='42501';
  END IF;
  -- A replay of a committed insert must remain valid after completion or table movement.
  IF EXISTS (SELECT FROM public.orders o WHERE o.id=NEW.id AND o.restaurant_id=NEW.restaurant_id) THEN
    IF NOT EXISTS (SELECT FROM public.orders o WHERE o.id=NEW.id AND o.restaurant_id=NEW.restaurant_id
      AND o.reservation_id=NEW.reservation_id AND o.visit_table_id=NEW.visit_table_id) THEN
      RAISE EXCEPTION 'Order already belongs to another visit' USING ERRCODE='23505';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO visit FROM public.reservations r
    WHERE r.id=NEW.reservation_id AND r.restaurant_id=NEW.restaurant_id FOR SHARE;
  IF NOT FOUND OR visit.status<>'Seated' OR visit.table_no IS DISTINCT FROM NEW.visit_table_id THEN
    RAISE EXCEPTION 'Reservation is no longer seated at this table' USING ERRCODE='22023';
  END IF;
  SELECT * INTO seated_table FROM public.tables t
    WHERE t.id=NEW.visit_table_id AND t.restaurant_id=NEW.restaurant_id FOR SHARE;
  IF NOT FOUND OR seated_table.table_number::text IS DISTINCT FROM NEW.table_no THEN
    RAISE EXCEPTION 'Selected table does not match the reservation' USING ERRCODE='22023';
  END IF;
  -- The reservation identity is authoritative; a supplied display name cannot change it.
  NEW.customer_name := visit.guest_name;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.guard_reservation_order_link() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER serverai_guard_reservation_order_link BEFORE INSERT OR UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION haysa_private.guard_reservation_order_link();
COMMIT;

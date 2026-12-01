-- Apply after recipe inventory on the isolated staging branch.
BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
     OR to_regprocedure('haysa_private.account_order_stock()') IS NULL THEN
    RAISE EXCEPTION 'Kitchen access requires isolated staging recipe inventory';
  END IF;
END $$;

CREATE FUNCTION haysa_private.guard_kitchen_order_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor_role text;
BEGIN
  SELECT p.role::text INTO actor_role FROM public.profiles p
  WHERE p.id = haysa_private.request_user_id();
  IF actor_role IS DISTINCT FROM 'kitchen' THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Kitchen accounts cannot create tickets' USING ERRCODE = '42501';
  END IF;
  IF OLD.status::text NOT IN ('Pending', 'Preparing')
     OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status::text <> 'Ready')
     OR (to_jsonb(NEW) - ARRAY['status','items','timeline','updated_at'])
         IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','items','timeline','updated_at']) THEN
    RAISE EXCEPTION 'Kitchen accounts may complete lines and mark tickets ready' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(OLD.items) IS DISTINCT FROM 'array' OR jsonb_typeof(NEW.items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(OLD.items) <> jsonb_array_length(NEW.items)
     OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(OLD.items) WITH ORDINALITY old_line(item, position)
       JOIN jsonb_array_elements(NEW.items) WITH ORDINALITY new_line(item, position) USING (position)
       WHERE jsonb_typeof(old_line.item) <> 'object' OR jsonb_typeof(new_line.item) <> 'object'
         OR (old_line.item - 'completedAt') IS DISTINCT FROM (new_line.item - 'completedAt')
         OR ((old_line.item -> 'completedAt') IS DISTINCT FROM (new_line.item -> 'completedAt')
          AND (old_line.item ->> 'completedAt' IS NOT NULL
            OR jsonb_typeof(new_line.item -> 'completedAt') IS DISTINCT FROM 'string'
            OR length(new_line.item ->> 'completedAt') NOT BETWEEN 1 AND 40))
     ) THEN
    RAISE EXCEPTION 'Kitchen completion cannot change ticket items or recorded completion times' USING ERRCODE = '42501';
  END IF;

  IF (NEW.status = OLD.status AND NEW.timeline IS DISTINCT FROM OLD.timeline)
     OR (NEW.status IS DISTINCT FROM OLD.status AND (
       (NEW.timeline - 'ready') IS DISTINCT FROM (OLD.timeline - 'ready')
       OR jsonb_typeof(NEW.timeline -> 'ready') IS DISTINCT FROM 'string'
       OR length(NEW.timeline ->> 'ready') NOT BETWEEN 1 AND 40
     )) THEN
    RAISE EXCEPTION 'Kitchen accounts may only record the ready time' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION haysa_private.guard_kitchen_order_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER serverai_guard_kitchen_order_write
BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW
EXECUTE FUNCTION haysa_private.guard_kitchen_order_write();
COMMIT;

BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment', true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regprocedure('public.serverai_kitchen_advance(uuid,text,integer)') IS NULL
    OR to_regprocedure('public.serverai_kitchen_tickets(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Kitchen revisions require the installed workspace and verified isolated staging';
  END IF;
END $$;

-- Opaque per-write revisions keep prices and internal item identifiers out of the kitchen feed.
ALTER TABLE public.orders ADD COLUMN kitchen_revision uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid();

CREATE FUNCTION haysa_private.rotate_kitchen_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF (NEW.status, NEW.items, NEW.total, NEW.table_no, NEW.special_instructions, NEW.time)
      IS DISTINCT FROM (OLD.status, OLD.items, OLD.total, OLD.table_no, OLD.special_instructions, OLD.time) THEN
    NEW.kitchen_revision := pg_catalog.gen_random_uuid();
  ELSE
    NEW.kitchen_revision := OLD.kitchen_revision;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.rotate_kitchen_revision() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER serverai_rotate_kitchen_revision BEFORE UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION haysa_private.rotate_kitchen_revision();

CREATE OR REPLACE FUNCTION public.serverai_kitchen_tickets(p_restaurant_id uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM haysa_private.require_kitchen_venue(p_restaurant_id);
  RETURN QUERY SELECT jsonb_build_object('id',o.id,'revision',o.kitchen_revision,'table_no',o.table_no,'time',o.time,
      'status',o.status,'special_instructions',o.special_instructions,'items',
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'name',COALESCE(line->>'name','Item'),
        'quantity',COALESCE(line->'quantity',line->'qty',to_jsonb(1)),
        'completedAt',line->'completedAt') ORDER BY position)
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.items)='array'
          THEN o.items ELSE '[]'::jsonb END) WITH ORDINALITY AS i(line,position)), '[]'::jsonb))
    FROM public.orders o
    WHERE o.restaurant_id=p_restaurant_id AND o.status::text IN ('Pending','Preparing')
    ORDER BY o.id;
END $$;

CREATE FUNCTION public.serverai_kitchen_advance(p_restaurant_id uuid,p_order_id text,p_line_index integer,p_expected_revision uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ticket public.orders%ROWTYPE; stamp jsonb := to_jsonb(statement_timestamp());
BEGIN
  -- Serialize authorization with managed membership changes before locking the ticket.
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  PERFORM haysa_private.require_kitchen_venue(p_restaurant_id);
  SELECT * INTO ticket FROM public.orders
    WHERE restaurant_id=p_restaurant_id AND id=p_order_id FOR UPDATE;
  IF NOT FOUND OR ticket.kitchen_revision IS DISTINCT FROM p_expected_revision THEN RETURN false; END IF;
  IF ticket.status::text NOT IN ('Pending','Preparing') THEN RETURN false; END IF;
  IF p_line_index IS NULL THEN
    UPDATE public.orders SET status='Ready',
      timeline=jsonb_set(COALESCE(ticket.timeline,'{}'::jsonb),'{ready}',stamp)
      WHERE id=ticket.id;
    RETURN true;
  END IF;
  IF jsonb_typeof(ticket.items) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF p_line_index < 0 OR p_line_index >= jsonb_array_length(ticket.items)
     OR jsonb_typeof(ticket.items->p_line_index) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF ticket.items->p_line_index->>'completedAt' IS NULL THEN
    UPDATE public.orders SET items=jsonb_set(ticket.items,ARRAY[p_line_index::text,'completedAt'],stamp)
      WHERE id=ticket.id;
  END IF;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.serverai_kitchen_advance(uuid,text,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.serverai_kitchen_advance(uuid,text,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_kitchen_advance(uuid,text,integer,uuid) TO authenticated;

COMMIT;

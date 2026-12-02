BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Guest identity requires verified isolated staging';
  END IF;
END $$;

CREATE TABLE haysa_private.guest_identity_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  guest_id text NOT NULL REFERENCES public.guests(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reservation_id text NOT NULL,
  proposed_by uuid NOT NULL,
  proposed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  approved_at timestamptz,
  ended_at timestamptz,
  ended_by uuid,
  CHECK ((ended_at IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX guest_identity_one_guest ON haysa_private.guest_identity_links(restaurant_id,guest_id)
  WHERE ended_at IS NULL;
CREATE UNIQUE INDEX guest_identity_one_customer ON haysa_private.guest_identity_links(restaurant_id,customer_id)
  WHERE ended_at IS NULL AND approved_at IS NOT NULL;
CREATE INDEX guest_identity_discovery ON haysa_private.guest_identity_links(customer_id,id)
  WHERE ended_at IS NULL;
ALTER TABLE haysa_private.guest_identity_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.guest_identity_links FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.serverai_propose_guest_identity(p_venue uuid,p_guest text,p_reservation text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE customer uuid; link uuid;
BEGIN
  IF NOT haysa_private.is_manager(p_venue) THEN
    RAISE EXCEPTION 'Venue manager required' USING ERRCODE='42501';
  END IF;
  SELECT r.customer_id INTO customer FROM public.reservations r
  WHERE r.id=p_reservation AND r.restaurant_id=p_venue AND r.status='Completed';
  IF customer IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.guests g WHERE g.id=p_guest AND g.restaurant_id=p_venue
  ) THEN RAISE EXCEPTION 'Guest link unavailable' USING ERRCODE='42501'; END IF;

  UPDATE haysa_private.guest_identity_links
  SET ended_at=statement_timestamp(),ended_by=auth.uid()
  WHERE restaurant_id=p_venue AND guest_id=p_guest AND ended_at IS NULL AND approved_at IS NULL
    AND proposed_at<=statement_timestamp()-interval '24 hours';

  INSERT INTO haysa_private.guest_identity_links(restaurant_id,guest_id,customer_id,reservation_id,proposed_by)
    VALUES(p_venue,p_guest,customer,p_reservation,auth.uid())
    ON CONFLICT (restaurant_id,guest_id) WHERE ended_at IS NULL DO NOTHING RETURNING id INTO link;
  IF link IS NULL THEN
    SELECT id INTO link FROM haysa_private.guest_identity_links
    WHERE restaurant_id=p_venue AND guest_id=p_guest AND customer_id=customer
      AND reservation_id=p_reservation AND ended_at IS NULL;
  END IF;
  IF link IS NULL THEN RAISE EXCEPTION 'Guest link already exists' USING ERRCODE='23505'; END IF;
  RETURN link;
END $$;

CREATE FUNCTION public.customer_portal_approve_guest_identity(p_link uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE haysa_private.guest_identity_links l
  SET approved_at=coalesce(l.approved_at,statement_timestamp())
  WHERE l.id=p_link AND l.customer_id=auth.uid() AND l.ended_at IS NULL
    AND (l.approved_at IS NOT NULL OR l.proposed_at>statement_timestamp()-interval '24 hours')
    AND EXISTS (SELECT 1 FROM public.reservations r WHERE r.id=l.reservation_id
      AND r.restaurant_id=l.restaurant_id AND r.customer_id=l.customer_id AND r.status='Completed')
    AND EXISTS (SELECT 1 FROM public.guests g WHERE g.id=l.guest_id AND g.restaurant_id=l.restaurant_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Guest link unavailable' USING ERRCODE='42501'; END IF;
  RETURN true;
END $$;

CREATE FUNCTION public.customer_portal_guest_identity_preview(p_link uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object(
    'venue', venue.name,
    'visit_date', (booking.starts_at AT TIME ZONE venue.attendance_timezone)::date,
    'expires_at', link.proposed_at+interval '24 hours',
    'approved', link.approved_at IS NOT NULL
  )
  FROM haysa_private.guest_identity_links link
  JOIN public.restaurants venue ON venue.id=link.restaurant_id AND venue.status='active'
  JOIN public.guests guest ON guest.id=link.guest_id AND guest.restaurant_id=link.restaurant_id
  JOIN public.reservations booking ON booking.id=link.reservation_id
    AND booking.restaurant_id=link.restaurant_id AND booking.customer_id=link.customer_id
    AND booking.status='Completed'
  WHERE link.id=p_link AND link.customer_id=auth.uid() AND link.ended_at IS NULL
    AND (link.approved_at IS NOT NULL OR link.proposed_at>statement_timestamp()-interval '24 hours');
$$;

CREATE FUNCTION public.serverai_end_guest_identity(p_link uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE haysa_private.guest_identity_links l
  SET ended_at=coalesce(l.ended_at,statement_timestamp()), ended_by=coalesce(l.ended_by,auth.uid())
  WHERE l.id=p_link AND (l.customer_id=auth.uid() OR haysa_private.is_manager(l.restaurant_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'Guest link unavailable' USING ERRCODE='42501'; END IF;
  RETURN true;
END $$;

CREATE FUNCTION public.customer_portal_guest_identity_requests(p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(request) ORDER BY request.id),'[]'::jsonb)
  FROM (
    SELECT link.id, venue.name AS venue,
      (booking.starts_at AT TIME ZONE venue.attendance_timezone)::date AS visit_date,
      link.approved_at IS NOT NULL AS approved,
      CASE WHEN link.approved_at IS NULL THEN link.proposed_at+interval '24 hours' END AS expires_at
    FROM haysa_private.guest_identity_links link
    JOIN public.restaurants venue ON venue.id=link.restaurant_id
    JOIN public.guests guest ON guest.id=link.guest_id AND guest.restaurant_id=link.restaurant_id
    LEFT JOIN public.reservations booking ON booking.id=link.reservation_id
      AND booking.restaurant_id=link.restaurant_id AND booking.customer_id=link.customer_id
      AND booking.status='Completed'
    WHERE link.customer_id=auth.uid() AND link.ended_at IS NULL
      AND (p_after IS NULL OR link.id>p_after)
      AND (link.approved_at IS NOT NULL OR (
        venue.status='active' AND booking.id IS NOT NULL
        AND link.proposed_at>statement_timestamp()-interval '24 hours'
      ))
    ORDER BY link.id LIMIT 25
  ) request;
$$;

CREATE FUNCTION public.serverai_guest_verified_visits(p_venue uuid,p_guest text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE customer uuid; zone text;
BEGIN
  IF NOT haysa_private.is_manager(p_venue) THEN
    RAISE EXCEPTION 'Venue manager required' USING ERRCODE='42501';
  END IF;
  SELECT l.customer_id,r.attendance_timezone INTO customer,zone
    FROM haysa_private.guest_identity_links l JOIN public.restaurants r ON r.id=l.restaurant_id
    JOIN public.guests g ON g.id=l.guest_id AND g.restaurant_id=l.restaurant_id
    WHERE l.restaurant_id=p_venue AND l.guest_id=p_guest AND l.approved_at IS NOT NULL
      AND l.ended_at IS NULL AND r.status='active';
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(v.day ORDER BY v.day DESC),'[]'::jsonb)
    FROM (
      SELECT DISTINCT (starts_at AT TIME ZONE zone)::date AS day
      FROM public.reservations WHERE restaurant_id=p_venue AND customer_id=customer
        AND status='Completed' AND starts_at<=statement_timestamp()
      ORDER BY day DESC LIMIT 20
    ) v
  );
END $$;

REVOKE ALL ON FUNCTION public.serverai_propose_guest_identity(uuid,text,text),
  public.customer_portal_guest_identity_requests(uuid),
  public.customer_portal_guest_identity_preview(uuid),
  public.customer_portal_approve_guest_identity(uuid),public.serverai_end_guest_identity(uuid),
  public.serverai_guest_verified_visits(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_propose_guest_identity(uuid,text,text),
  public.customer_portal_guest_identity_requests(uuid),
  public.customer_portal_guest_identity_preview(uuid),
  public.customer_portal_approve_guest_identity(uuid),public.serverai_end_guest_identity(uuid),
  public.serverai_guest_verified_visits(uuid,text) TO authenticated;
COMMIT;

BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regclass('haysa_private.guest_identity_links') IS NULL THEN
    RAISE EXCEPTION 'Guest sharing status requires the isolated consent baseline';
  END IF;
END $$;

CREATE FUNCTION public.serverai_guest_sharing_status(p_venue uuid,p_guest text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT haysa_private.is_manager(p_venue) THEN
    RAISE EXCEPTION 'Venue manager required' USING ERRCODE='42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'request_id', link.id,
      'status', CASE WHEN link.approved_at IS NOT NULL THEN 'approved'
        WHEN link.proposed_at <= statement_timestamp()-interval '24 hours' THEN 'expired'
        ELSE 'pending' END,
      'expires_at', CASE WHEN link.approved_at IS NULL THEN link.proposed_at+interval '24 hours' END
    )
    FROM haysa_private.guest_identity_links link
    JOIN public.guests guest ON guest.id=link.guest_id AND guest.restaurant_id=link.restaurant_id
    JOIN public.restaurants venue ON venue.id=link.restaurant_id AND venue.status='active'
    WHERE link.restaurant_id=p_venue AND link.guest_id=p_guest AND link.ended_at IS NULL
  );
END $$;

REVOKE ALL ON FUNCTION public.serverai_guest_sharing_status(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_guest_sharing_status(uuid,text) TO authenticated;
COMMIT;

BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regprocedure('haysa_private.request_verified_phone()') IS NULL THEN
    RAISE EXCEPTION 'Loyalty vouchers require verified isolated staging';
  END IF;
END $$;

CREATE TABLE haysa_private.loyalty_reward_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  points integer NOT NULL CHECK (points>0),
  enabled boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at))
);
CREATE TABLE haysa_private.loyalty_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  offer_id uuid NOT NULL REFERENCES haysa_private.loyalty_reward_offers(id),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  title text NOT NULL,
  points integer NOT NULL CHECK (points>0),
  expires_at timestamptz NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  used_at timestamptz,
  used_by uuid,
  UNIQUE(customer_id,request_id),
  UNIQUE(customer_id,offer_id)
);
ALTER TABLE haysa_private.loyalty_reward_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.loyalty_vouchers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.loyalty_reward_offers,haysa_private.loyalty_vouchers FROM PUBLIC,anon,authenticated;

CREATE FUNCTION haysa_private.loyalty_voucher_identity() RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.request_user_id();
BEGIN
  IF identity IS NULL OR nullif(haysa_private.request_verified_phone(),'') IS NULL THEN
    RAISE EXCEPTION 'Verified customer sign-in required' USING ERRCODE='42501';
  END IF;
  RETURN identity;
END $$;
REVOKE ALL ON FUNCTION haysa_private.loyalty_voucher_identity() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION haysa_private.loyalty_spendable(identity uuid) RETURNS bigint
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce((SELECT sum(points) FROM public.customer_loyalty_ledger WHERE customer_id=identity),0)
    -coalesce((SELECT sum(points) FROM haysa_private.loyalty_vouchers WHERE customer_id=identity),0)
$$;
REVOKE ALL ON FUNCTION haysa_private.loyalty_spendable(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.customer_portal_vouchers() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.loyalty_voucher_identity();
BEGIN
  RETURN jsonb_build_object('spendable',haysa_private.loyalty_spendable(identity),
    'offers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.id,'venue',r.name,'title',o.title,'points',o.points,'expiresAt',o.expires_at)
      ORDER BY o.expires_at,o.id)
      FROM haysa_private.loyalty_reward_offers o JOIN public.restaurants r ON r.id=o.restaurant_id
      WHERE o.enabled AND o.expires_at>statement_timestamp() AND r.status='active'
        AND EXISTS(SELECT 1 FROM haysa_private.loyalty_policy WHERE singleton AND enabled)),'[]'::jsonb),
    'vouchers',coalesce((SELECT jsonb_agg(jsonb_build_object('code',v.id,'offerId',v.offer_id,'title',v.title,'venue',r.name,
      'expiresAt',v.expires_at,'usedAt',v.used_at) ORDER BY v.issued_at DESC,v.id)
      FROM haysa_private.loyalty_vouchers v JOIN public.restaurants r ON r.id=v.restaurant_id
      WHERE v.customer_id=identity),'[]'::jsonb));
END $$;

CREATE FUNCTION public.customer_portal_issue_voucher(p_offer uuid,p_request uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.loyalty_voucher_identity();
  prior haysa_private.loyalty_vouchers%ROWTYPE; offer haysa_private.loyalty_reward_offers%ROWTYPE; code uuid;
BEGIN
  IF p_offer IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Offer and request required' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(identity::text,15));
  SELECT * INTO prior FROM haysa_private.loyalty_vouchers WHERE customer_id=identity AND request_id=p_request;
  IF FOUND THEN
    IF prior.offer_id<>p_offer THEN RAISE EXCEPTION 'Voucher request already used' USING ERRCODE='22023'; END IF;
    RETURN prior.id;
  END IF;
  SELECT id INTO code FROM haysa_private.loyalty_vouchers WHERE customer_id=identity AND offer_id=p_offer;
  IF FOUND THEN RETURN code; END IF;
  SELECT o.* INTO offer FROM haysa_private.loyalty_reward_offers o JOIN public.restaurants r ON r.id=o.restaurant_id
    WHERE o.id=p_offer AND o.enabled AND o.expires_at>clock_timestamp() AND r.status='active' FOR SHARE OF o;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM haysa_private.loyalty_policy WHERE singleton AND enabled) THEN
    RAISE EXCEPTION 'Offer unavailable' USING ERRCODE='22023';
  END IF;
  IF haysa_private.loyalty_spendable(identity)<offer.points THEN
    RAISE EXCEPTION 'Insufficient points' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.loyalty_vouchers(customer_id,request_id,offer_id,restaurant_id,title,points,expires_at)
    VALUES(identity,p_request,p_offer,offer.restaurant_id,offer.title,offer.points,offer.expires_at) RETURNING id INTO code;
  RETURN code;
END $$;

CREATE FUNCTION public.serverai_honor_voucher(p_restaurant uuid,p_code uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE voucher haysa_private.loyalty_vouchers%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  IF NOT haysa_private.is_manager(p_restaurant) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id=p_restaurant AND status='active') THEN
    RAISE EXCEPTION 'Active venue required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO voucher FROM haysa_private.loyalty_vouchers WHERE id=p_code AND restaurant_id=p_restaurant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Voucher unavailable' USING ERRCODE='22023'; END IF;
  IF voucher.used_at IS NOT NULL THEN RETURN 'already_used'; END IF;
  IF voucher.expires_at<=clock_timestamp() THEN RETURN 'expired'; END IF;
  UPDATE haysa_private.loyalty_vouchers SET used_at=clock_timestamp(),used_by=haysa_private.request_user_id() WHERE id=p_code;
  RETURN 'used';
END $$;

REVOKE ALL ON FUNCTION public.customer_portal_vouchers(),public.customer_portal_issue_voucher(uuid,uuid),
  public.serverai_honor_voucher(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_vouchers(),public.customer_portal_issue_voucher(uuid,uuid),
  public.serverai_honor_voucher(uuid,uuid) TO authenticated;
COMMIT;

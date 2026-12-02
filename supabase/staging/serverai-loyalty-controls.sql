BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regclass('haysa_private.loyalty_vouchers') IS NULL THEN
    RAISE EXCEPTION 'Loyalty controls require verified isolated staging';
  END IF;
END $$;

ALTER TABLE haysa_private.loyalty_reward_offers ADD COLUMN approval_state text NOT NULL DEFAULT 'draft'
  CHECK (approval_state IN ('draft','approved','paused')),
  ADD COLUMN allow_unused_refund boolean NOT NULL DEFAULT false;
ALTER TABLE haysa_private.loyalty_vouchers ADD COLUMN allow_unused_refund boolean NOT NULL DEFAULT false;
CREATE INDEX serverai_vouchers_venue ON haysa_private.loyalty_vouchers(restaurant_id,issued_at);

CREATE TABLE haysa_private.loyalty_offer_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES haysa_private.loyalty_reward_offers(id),
  actor_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('draft','approved','paused')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE haysa_private.loyalty_point_reversals (
  voucher_id uuid PRIMARY KEY REFERENCES haysa_private.loyalty_vouchers(id),
  points integer NOT NULL CHECK (points>0),
  refunded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE haysa_private.loyalty_offer_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.loyalty_point_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.loyalty_offer_audit,haysa_private.loyalty_point_reversals FROM PUBLIC,anon,authenticated;

CREATE FUNCTION haysa_private.require_loyalty_manager(p_venue uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
  IF NOT haysa_private.is_manager(p_venue) OR NOT EXISTS
    (SELECT 1 FROM public.restaurants WHERE id=p_venue AND status='active') THEN
    RAISE EXCEPTION 'Active restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  RETURN haysa_private.request_user_id();
END $$;
REVOKE ALL ON FUNCTION haysa_private.require_loyalty_manager(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.serverai_draft_loyalty_offer(p_venue uuid,p_title text,p_points integer,p_expires timestamptz,p_refundable boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid; offer uuid;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  actor:=haysa_private.require_loyalty_manager(p_venue);
  IF p_expires IS NULL OR NOT isfinite(p_expires) OR p_expires<=clock_timestamp() THEN
    RAISE EXCEPTION 'Future expiry required' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.loyalty_reward_offers(restaurant_id,title,points,expires_at,allow_unused_refund)
    VALUES(p_venue,trim(p_title),p_points,p_expires,coalesce(p_refundable,false)) RETURNING id INTO offer;
  INSERT INTO haysa_private.loyalty_offer_audit(offer_id,actor_id,action) VALUES(offer,actor,'draft');
  RETURN offer;
END $$;

CREATE FUNCTION public.serverai_decide_loyalty_offer(p_venue uuid,p_offer uuid,p_state text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid; offer haysa_private.loyalty_reward_offers%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  actor:=haysa_private.require_loyalty_manager(p_venue);
  IF NOT EXISTS (SELECT 1 FROM haysa_private.venue_owners WHERE restaurant_id=p_venue AND owner_id=actor) THEN
    RAISE EXCEPTION 'Venue owner required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO offer FROM haysa_private.loyalty_reward_offers WHERE id=p_offer AND restaurant_id=p_venue FOR UPDATE;
  IF NOT FOUND OR p_state IS NULL OR p_state NOT IN ('approved','paused')
    OR (p_state='approved' AND offer.expires_at<=clock_timestamp()) THEN
    RAISE EXCEPTION 'Offer or decision unavailable' USING ERRCODE='22023';
  END IF;
  IF offer.approval_state=p_state THEN RETURN; END IF;
  UPDATE haysa_private.loyalty_reward_offers SET approval_state=p_state,enabled=(p_state='approved') WHERE id=p_offer;
  INSERT INTO haysa_private.loyalty_offer_audit(offer_id,actor_id,action) VALUES(p_offer,actor,p_state);
END $$;

CREATE FUNCTION public.customer_portal_refund_voucher(p_code uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE identity uuid:=haysa_private.loyalty_voucher_identity(); voucher haysa_private.loyalty_vouchers%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(identity::text,15));
  SELECT * INTO voucher FROM haysa_private.loyalty_vouchers WHERE id=p_code AND customer_id=identity FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Voucher unavailable' USING ERRCODE='22023'; END IF;
  IF EXISTS (SELECT 1 FROM haysa_private.loyalty_point_reversals WHERE voucher_id=p_code) THEN RETURN 'already_refunded'; END IF;
  IF NOT voucher.allow_unused_refund OR voucher.used_at IS NOT NULL OR voucher.expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'Voucher is not eligible for a points refund' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.loyalty_point_reversals(voucher_id,points) VALUES(p_code,voucher.points);
  RETURN 'refunded';
END $$;

CREATE OR REPLACE FUNCTION haysa_private.loyalty_spendable(identity uuid) RETURNS bigint
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce((SELECT sum(points) FROM public.customer_loyalty_ledger WHERE customer_id=identity),0)
    -coalesce((SELECT sum(v.points) FROM haysa_private.loyalty_vouchers v WHERE v.customer_id=identity
      AND NOT EXISTS (SELECT 1 FROM haysa_private.loyalty_point_reversals x WHERE x.voucher_id=v.id)),0)
$$;

DO $$
DECLARE issue text:=pg_get_functiondef('public.customer_portal_issue_voucher(uuid,uuid)'::regprocedure);
  wallet text:=pg_get_functiondef('public.customer_portal_vouchers()'::regprocedure);
  honor text:=pg_get_functiondef('public.serverai_honor_voucher(uuid,uuid)'::regprocedure);
BEGIN
  IF strpos(issue,'o.id=p_offer AND o.enabled')=0 OR strpos(issue,'offer.points,offer.expires_at)')=0
    OR strpos(wallet,'WHERE o.enabled AND')=0 OR strpos(wallet,'''usedAt'',v.used_at)')=0
    OR strpos(honor,'IF voucher.used_at IS NOT NULL')=0 THEN
    RAISE EXCEPTION 'Voucher definitions differ from reviewed staging migration';
  END IF;
  EXECUTE replace(replace(replace(issue,'o.id=p_offer AND o.enabled',
    'o.id=p_offer AND o.enabled AND o.approval_state=''approved'''),
    'restaurant_id,title,points,expires_at)', 'restaurant_id,title,points,expires_at,allow_unused_refund)'),
    'offer.points,offer.expires_at)', 'offer.points,offer.expires_at,offer.allow_unused_refund)');
  EXECUTE replace(replace(wallet,'WHERE o.enabled AND','WHERE o.enabled AND o.approval_state=''approved'' AND'),
    '''usedAt'',v.used_at)', '''usedAt'',v.used_at,''refundable'',v.allow_unused_refund,
    ''refundedAt'',(SELECT x.refunded_at FROM haysa_private.loyalty_point_reversals x WHERE x.voucher_id=v.id))');
  EXECUTE replace(honor,'IF voucher.used_at IS NOT NULL',
    'IF EXISTS (SELECT 1 FROM haysa_private.loyalty_point_reversals WHERE voucher_id=p_code) THEN RETURN ''refunded''; END IF;
     IF voucher.used_at IS NOT NULL');
END $$;

CREATE FUNCTION public.serverai_loyalty_reconciliation(p_venue uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid; summary jsonb; offers jsonb;
BEGIN
  actor:=haysa_private.require_loyalty_manager(p_venue);
  SELECT jsonb_build_object('issued',count(*),'used',count(v.used_at),'refunded',count(x.voucher_id),
    'expiredUnused',count(*) FILTER (WHERE v.used_at IS NULL AND x.voucher_id IS NULL AND v.expires_at<=statement_timestamp()),
    'outstanding',count(*) FILTER (WHERE v.used_at IS NULL AND x.voucher_id IS NULL AND v.expires_at>statement_timestamp()),
    'grossPoints',coalesce(sum(v.points),0),'refundedPoints',coalesce(sum(x.points),0),
    'netPoints',coalesce(sum(v.points),0)-coalesce(sum(x.points),0))
    INTO summary FROM haysa_private.loyalty_vouchers v LEFT JOIN haysa_private.loyalty_point_reversals x ON x.voucher_id=v.id
    WHERE v.restaurant_id=p_venue;
  SELECT coalesce(jsonb_agg(to_jsonb(row)),'[]'::jsonb) INTO offers FROM (
    SELECT id,title,points,expires_at,approval_state,allow_unused_refund FROM haysa_private.loyalty_reward_offers
      WHERE restaurant_id=p_venue ORDER BY expires_at DESC,id LIMIT 50
  ) row;
  RETURN jsonb_build_object('summary',summary,'offers',offers,'canApprove',
    EXISTS(SELECT 1 FROM haysa_private.venue_owners WHERE restaurant_id=p_venue AND owner_id=actor));
END $$;

REVOKE ALL ON FUNCTION public.serverai_draft_loyalty_offer(uuid,text,integer,timestamptz,boolean),
  public.serverai_decide_loyalty_offer(uuid,uuid,text),public.customer_portal_refund_voucher(uuid),
  public.serverai_loyalty_reconciliation(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_draft_loyalty_offer(uuid,text,integer,timestamptz,boolean),
  public.serverai_decide_loyalty_offer(uuid,uuid,text),public.customer_portal_refund_voucher(uuid),
  public.serverai_loyalty_reconciliation(uuid) TO authenticated;
COMMIT;

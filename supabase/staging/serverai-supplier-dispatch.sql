BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user<>'postgres' OR to_regclass('haysa_private.inventory_lots') IS NULL THEN
    RAISE EXCEPTION 'Supplier dispatch requires verified isolated staging';
  END IF;
END $$;

CREATE ROLE haysa_supplier_worker NOLOGIN;
GRANT USAGE ON SCHEMA haysa_private TO haysa_supplier_worker;

CREATE TABLE haysa_private.supplier_dispatch (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  purchase_id text NOT NULL UNIQUE,
  snapshot jsonb NOT NULL,
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','working','uncertain','acknowledged','rejected','attention')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease uuid,
  lease_expires_at timestamptz,
  provider_reference text,
  resolved_at timestamptz
);
CREATE INDEX serverai_dispatch_due ON haysa_private.supplier_dispatch(next_attempt_at,id)
  WHERE state IN ('queued','working','uncertain');
ALTER TABLE haysa_private.supplier_dispatch ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.supplier_dispatch FROM PUBLIC,anon,authenticated,haysa_supplier_worker;
CREATE TABLE haysa_private.supplier_worker_routes (
  worker_login name NOT NULL,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  supplier text NOT NULL,
  PRIMARY KEY (worker_login,restaurant_id,supplier)
);
ALTER TABLE haysa_private.supplier_worker_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.supplier_worker_routes FROM PUBLIC,anon,authenticated,haysa_supplier_worker;

CREATE FUNCTION public.serverai_queue_supplier_dispatch(p_restaurant uuid,p_purchase text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE purchase public.purchase_orders%ROWTYPE; result uuid; stock_unit text;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id=haysa_private.request_user_id() FOR SHARE;
  IF NOT haysa_private.is_manager(p_restaurant) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO purchase FROM public.purchase_orders
    WHERE restaurant_id=p_restaurant AND id::text=p_purchase FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase unavailable' USING ERRCODE='42501'; END IF;
  SELECT i.unit INTO stock_unit FROM haysa_private.require_purchase_planner(p_restaurant,purchase.inventory_item_id) i;
  SELECT d.id INTO result FROM haysa_private.supplier_dispatch d WHERE d.purchase_id=p_purchase;
  IF FOUND THEN RETURN result; END IF;
  IF purchase.status<>'Placed' OR NOT purchase.receiving_enabled OR purchase.expected_delivery_on IS NULL
    OR NOT isfinite(purchase.expected_delivery_on)
    OR purchase.quantity<=0 OR NOT (purchase.quantity<='9999999999.99'::numeric)
    OR purchase.total_price NOT BETWEEN 0 AND 9999999999.99 OR trim(purchase.supplier)=''
    OR EXISTS (SELECT 1 FROM haysa_private.purchase_deliveries d WHERE d.purchase_order_id=purchase.id)
    OR EXISTS (SELECT 1 FROM haysa_private.purchase_receipts r WHERE r.purchase_order_id=p_purchase) THEN
    RAISE EXCEPTION 'Only an unreceived placed purchase with a confirmed expected date can be queued' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.supplier_dispatch(restaurant_id,purchase_id,snapshot,requested_by)
    VALUES(p_restaurant,p_purchase,jsonb_build_object('purchaseId',p_purchase,'supplier',purchase.supplier,
      'itemId',purchase.inventory_item_id,'quantity',purchase.quantity::text,'unit',stock_unit,
      'amountInr',purchase.total_price::text,'expectedDeliveryOn',purchase.expected_delivery_on),haysa_private.request_user_id())
    RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.serverai_supplier_dispatch_status(p_restaurant uuid,p_purchase text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT haysa_private.is_manager(p_restaurant) THEN
    RAISE EXCEPTION 'Restaurant manager membership required' USING ERRCODE='42501';
  END IF;
  SELECT jsonb_build_object('state',d.state,'attempts',d.attempts,'reference',d.provider_reference,'resolvedAt',d.resolved_at)
    INTO result FROM haysa_private.supplier_dispatch d WHERE d.restaurant_id=p_restaurant AND d.purchase_id=p_purchase;
  RETURN result;
END $$;

CREATE FUNCTION haysa_private.claim_supplier_dispatch(p_restaurant uuid,p_supplier text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job haysa_private.supplier_dispatch%ROWTYPE; token uuid:=gen_random_uuid(); now_at timestamptz:=clock_timestamp();
  can_send boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM haysa_private.supplier_worker_routes r
    WHERE r.worker_login=session_user AND r.restaurant_id=p_restaurant AND r.supplier=p_supplier) THEN
    RAISE EXCEPTION 'Supplier route unavailable' USING ERRCODE='42501';
  END IF;
  -- The caller only claims routes that have an approved adapter configured.
  UPDATE haysa_private.supplier_dispatch SET state='attention',lease=NULL,lease_expires_at=NULL,resolved_at=now_at
    WHERE restaurant_id=p_restaurant AND snapshot->>'supplier'=p_supplier AND state='working'
      AND lease_expires_at<=now_at AND attempts>=6;
  SELECT * INTO job FROM haysa_private.supplier_dispatch d WHERE d.restaurant_id=p_restaurant
    AND d.snapshot->>'supplier'=p_supplier AND d.attempts<6 AND (
      (d.state IN ('queued','uncertain') AND d.next_attempt_at<=now_at)
      OR (d.state='working' AND d.lease_expires_at<=now_at))
    ORDER BY d.next_attempt_at,d.id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT EXISTS (SELECT 1 FROM public.purchase_orders p
    JOIN public.restaurants r ON r.id=p.restaurant_id
    JOIN public.inventory_items i ON i.id=p.inventory_item_id AND i.restaurant_id=p.restaurant_id
    WHERE p.restaurant_id=job.restaurant_id AND p.id::text=job.purchase_id AND p.status='Placed'
      AND r.status='active' AND i.unit=job.snapshot->>'unit'
      AND p.supplier=job.snapshot->>'supplier' AND p.quantity=(job.snapshot->>'quantity')::numeric
      AND p.total_price=(job.snapshot->>'amountInr')::numeric
      AND p.expected_delivery_on=(job.snapshot->>'expectedDeliveryOn')::date
      AND p.expected_delivery_on>=(now_at AT TIME ZONE r.attendance_timezone)::date
      AND NOT EXISTS (SELECT 1 FROM haysa_private.purchase_deliveries d WHERE d.purchase_order_id=p.id)
      AND NOT EXISTS (SELECT 1 FROM haysa_private.purchase_receipts x WHERE x.purchase_order_id=job.purchase_id))
    INTO can_send;
  UPDATE haysa_private.supplier_dispatch SET state='working',attempts=job.attempts+1,lease=token,
    lease_expires_at=now_at+interval '2 minutes' WHERE id=job.id;
  RETURN jsonb_build_object('id',job.id,'lease',token,'reconcile',job.state<>'queued','canSend',can_send,'purchase',job.snapshot);
END $$;

CREATE FUNCTION haysa_private.finish_supplier_dispatch(p_dispatch uuid,p_lease uuid,p_outcome text,p_reference text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE now_at timestamptz:=clock_timestamp();
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('acknowledged','rejected','uncertain','attention')
     OR (p_outcome='acknowledged' AND (p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9._:/-]{1,120}$'))
     OR (p_outcome<>'acknowledged' AND p_reference IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid supplier response' USING ERRCODE='22023';
  END IF;
  UPDATE haysa_private.supplier_dispatch SET
    state=CASE WHEN p_outcome='uncertain' AND attempts>=6 THEN 'attention' ELSE p_outcome END,
    next_attempt_at=now_at+make_interval(mins=>attempts*attempts),
    provider_reference=p_reference,lease=NULL,lease_expires_at=NULL,
    resolved_at=CASE WHEN p_outcome<>'uncertain' OR attempts>=6 THEN now_at END
    WHERE id=p_dispatch AND state='working' AND lease=p_lease AND lease_expires_at>now_at
      AND EXISTS (SELECT 1 FROM haysa_private.supplier_worker_routes r
        WHERE r.worker_login=session_user AND r.restaurant_id=supplier_dispatch.restaurant_id
          AND r.supplier=supplier_dispatch.snapshot->>'supplier');
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.serverai_queue_supplier_dispatch(uuid,text),public.serverai_supplier_dispatch_status(uuid,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_queue_supplier_dispatch(uuid,text),public.serverai_supplier_dispatch_status(uuid,text)
  TO authenticated;
REVOKE ALL ON FUNCTION haysa_private.claim_supplier_dispatch(uuid,text),haysa_private.finish_supplier_dispatch(uuid,uuid,text,text)
  FROM PUBLIC,anon,authenticated,haysa_supplier_worker;
GRANT EXECUTE ON FUNCTION haysa_private.claim_supplier_dispatch(uuid,text),haysa_private.finish_supplier_dispatch(uuid,uuid,text,text)
  TO haysa_supplier_worker;

DO $$
DECLARE definition text:=pg_get_functiondef('public.serverai_purchase_recommendation(uuid,text)'::regprocedure);
BEGIN
  IF strpos(definition,'item.current_stock := greatest(0,item.current_stock-expired_stock);')=0
    OR strpos(definition,'''expiring_stock'',expiring_stock')=0 OR strpos(definition,'expiring_stock numeric;')=0 THEN
    RAISE EXCEPTION 'Purchase recommendation differs from reviewed stock lot migration';
  END IF;
  definition:=replace(definition,'expiring_stock numeric;','expiring_stock numeric; unknown_expiry_stock numeric;');
  definition:=replace(definition,'item.current_stock := greatest(0,item.current_stock-expired_stock);',
    'SELECT greatest(0,item.current_stock-coalesce(sum(l.quantity),0))
       +coalesce(sum(l.quantity) FILTER (WHERE l.expires_on IS NULL),0)
       INTO unknown_expiry_stock FROM haysa_private.inventory_lots l
       WHERE l.restaurant_id=p_restaurant AND l.item_id=p_item AND l.quantity>0;
     item.current_stock := greatest(0,item.current_stock-expired_stock);');
  definition:=replace(definition,'''expiring_stock'',expiring_stock',
    '''expiring_stock'',expiring_stock,''unknown_expiry_stock'',unknown_expiry_stock');
  EXECUTE definition;
END $$;
COMMIT;

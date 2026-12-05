BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Payment ledger requires verified isolated staging';
  END IF;
END $$;

CREATE ROLE haysa_payment_worker NOLOGIN;
CREATE ROLE haysa_payment_registrar NOLOGIN;
GRANT USAGE ON SCHEMA haysa_private TO haysa_payment_worker;
GRANT USAGE ON SCHEMA haysa_private TO haysa_payment_registrar;

CREATE TABLE haysa_private.sandbox_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
  business_reference text NOT NULL CHECK (length(business_reference) BETWEEN 1 AND 160),
  order_id text REFERENCES public.orders(id),
  provider text NOT NULL CHECK (length(provider) BETWEEN 1 AND 64),
  merchant_id text NOT NULL CHECK (length(merchant_id) BETWEEN 1 AND 160),
  provider_payment_id text NOT NULL CHECK (length(provider_payment_id) BETWEEN 1 AND 160),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 9007199254740991),
  registered_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  refunded_amount bigint NOT NULL DEFAULT 0 CHECK (refunded_amount BETWEEN 0 AND amount),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','failed','paid','partially_refunded','refunded')),
  CHECK ((state IN ('pending','failed','paid') AND refunded_amount=0)
    OR (state='partially_refunded' AND refunded_amount>0 AND refunded_amount<amount)
    OR (state='refunded' AND refunded_amount=amount)),
  UNIQUE (provider,merchant_id,provider_payment_id)
);
CREATE INDEX sandbox_payments_venue_currency ON haysa_private.sandbox_payments(restaurant_id,currency);
CREATE UNIQUE INDEX sandbox_payments_one_order ON haysa_private.sandbox_payments(restaurant_id,order_id)
  WHERE order_id IS NOT NULL;
CREATE TABLE haysa_private.sandbox_payment_events (
  provider text NOT NULL,
  merchant_id text NOT NULL,
  event_id text NOT NULL CHECK (length(event_id) BETWEEN 1 AND 160),
  payment_id uuid NOT NULL REFERENCES haysa_private.sandbox_payments(id),
  body_sha256 text NOT NULL CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
  reported_state text NOT NULL CHECK (reported_state IN ('pending','failed','paid')),
  reported_refund bigint NOT NULL CHECK (reported_refund>=0),
  result text NOT NULL CHECK (result IN ('pending','failed','paid','partially_refunded','refunded','stale_evidence')),
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (provider,merchant_id,event_id)
);
ALTER TABLE haysa_private.sandbox_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE haysa_private.sandbox_payment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.sandbox_payments,haysa_private.sandbox_payment_events FROM PUBLIC,anon,authenticated,haysa_payment_worker;

CREATE FUNCTION haysa_private.register_sandbox_order_payment(
  p_mode text,p_venue uuid,p_order text,p_provider text,p_merchant text,
  p_provider_payment text,p_currency text,p_amount bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE payment_id uuid; source_total numeric;
BEGIN
  IF p_mode IS DISTINCT FROM 'sandbox' OR NOT EXISTS (
    SELECT 1 FROM public.restaurants WHERE id=p_venue AND status='active'
  ) THEN
    RAISE EXCEPTION 'Active sandbox venue required' USING ERRCODE='22023';
  END IF;
  -- An existing binding survives later order edits, cancellations and refunds.
  SELECT id INTO payment_id FROM haysa_private.sandbox_payments
  WHERE provider=p_provider AND merchant_id=p_merchant AND provider_payment_id=p_provider_payment
    AND restaurant_id=p_venue AND order_id=p_order AND currency=p_currency AND amount=p_amount;
  IF FOUND THEN RETURN payment_id; END IF;

  SELECT total INTO source_total FROM public.orders
  WHERE id=p_order AND restaurant_id=p_venue AND status<>'Cancelled'
    AND payment_status='Unpaid' FOR UPDATE;
  IF NOT FOUND OR p_currency IS DISTINCT FROM 'INR' OR p_amount IS NULL OR p_amount<1
    OR p_amount>9007199254740991 OR source_total IS NULL
    OR source_total*100 IS DISTINCT FROM p_amount::numeric THEN
    RAISE EXCEPTION 'Order amount or eligibility is unavailable' USING ERRCODE='22023';
  END IF;
  INSERT INTO haysa_private.sandbox_payments(
    restaurant_id,business_reference,order_id,provider,merchant_id,provider_payment_id,currency,amount
  ) VALUES(p_venue,p_order,p_order,p_provider,p_merchant,p_provider_payment,p_currency,p_amount)
  ON CONFLICT DO NOTHING
  RETURNING id INTO payment_id;
  IF payment_id IS NULL THEN
    SELECT id INTO payment_id FROM haysa_private.sandbox_payments
    WHERE provider=p_provider AND merchant_id=p_merchant AND provider_payment_id=p_provider_payment
      AND restaurant_id=p_venue AND order_id=p_order AND currency=p_currency
      AND amount=p_amount;
  END IF;
  IF payment_id IS NULL THEN
    RAISE EXCEPTION 'Conflicting sandbox payment binding' USING ERRCODE='23505';
  END IF;
  RETURN payment_id;
END $$;
REVOKE ALL ON FUNCTION haysa_private.register_sandbox_order_payment(text,uuid,text,text,text,text,text,bigint)
  FROM PUBLIC,anon,authenticated,haysa_payment_worker;
GRANT EXECUTE ON FUNCTION haysa_private.register_sandbox_order_payment(text,uuid,text,text,text,text,text,bigint)
  TO haysa_payment_registrar;

-- Only a trusted backend may submit normalized, signature-verified evidence.
-- Payment registration is performed separately by the trusted registrar.
CREATE FUNCTION haysa_private.record_sandbox_payment_event(
  p_mode text,p_provider text,p_merchant text,p_provider_payment text,p_event text,
  p_hash text,p_currency text,p_amount bigint,p_state text,p_refund bigint
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE payment haysa_private.sandbox_payments%ROWTYPE;
  prior haysa_private.sandbox_payment_events%ROWTYPE;
  outcome text;
BEGIN
  IF p_mode IS DISTINCT FROM 'sandbox' THEN
    RAISE EXCEPTION 'Sandbox evidence required' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_provider,p_merchant,p_event)::text,34711));
  SELECT * INTO payment FROM haysa_private.sandbox_payments
  WHERE provider=p_provider AND merchant_id=p_merchant AND provider_payment_id=p_provider_payment
  FOR UPDATE;
  IF NOT FOUND OR payment.currency IS DISTINCT FROM p_currency OR payment.amount IS DISTINCT FROM p_amount THEN
    RAISE EXCEPTION 'Payment binding mismatch' USING ERRCODE='22023';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('pending','failed','paid') OR p_refund IS NULL
      OR p_refund<0 OR p_refund>payment.amount OR (p_state<>'paid' AND p_refund<>0) THEN
    RAISE EXCEPTION 'Invalid payment evidence' USING ERRCODE='22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM haysa_private.sandbox_payment_recovery q
    WHERE q.provider=p_provider AND q.merchant_id=p_merchant AND q.event_id=p_event
      AND (q.payment_id<>payment.id OR q.body_sha256 IS DISTINCT FROM p_hash
        OR q.reported_state<>p_state OR q.reported_refund<>p_refund)
  ) THEN RAISE EXCEPTION 'Conflicting recovery event' USING ERRCODE='23505'; END IF;
  outcome := CASE
    WHEN p_refund<payment.refunded_amount
      OR (payment.state IN ('paid','partially_refunded','refunded') AND p_state<>'paid')
      OR (payment.state='failed' AND p_state='pending') THEN 'stale_evidence'
    WHEN p_state<>'paid' THEN p_state
    WHEN p_refund=payment.amount THEN 'refunded'
    WHEN p_refund>0 THEN 'partially_refunded'
    ELSE 'paid' END;
  INSERT INTO haysa_private.sandbox_payment_events(
    provider,merchant_id,event_id,payment_id,body_sha256,reported_state,reported_refund,result
  ) VALUES(p_provider,p_merchant,p_event,payment.id,p_hash,p_state,p_refund,outcome)
  ON CONFLICT (provider,merchant_id,event_id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO STRICT prior FROM haysa_private.sandbox_payment_events
      WHERE provider=p_provider AND merchant_id=p_merchant AND event_id=p_event;
    IF prior.payment_id<>payment.id OR prior.body_sha256 IS DISTINCT FROM p_hash
      OR prior.reported_state<>p_state OR prior.reported_refund<>p_refund THEN
      RAISE EXCEPTION 'Conflicting payment event identity' USING ERRCODE='23505';
    END IF;
    RETURN 'duplicate';
  END IF;
  IF outcome<>'stale_evidence' THEN
    UPDATE haysa_private.sandbox_payments SET refunded_amount=p_refund,state=outcome WHERE id=payment.id;
  END IF;
  RETURN outcome;
END $$;

REVOKE ALL ON FUNCTION haysa_private.record_sandbox_payment_event(
  text,text,text,text,text,text,text,bigint,text,bigint
) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION haysa_private.record_sandbox_payment_event(
  text,text,text,text,text,text,text,bigint,text,bigint
) TO haysa_payment_worker;

-- A trusted adapter can reconcile a lost acknowledgment without exposing
-- payment rows or acknowledging an event whose original bytes differ.
CREATE FUNCTION haysa_private.sandbox_payment_event_receipt(
  p_provider text,p_merchant text,p_provider_payment text,p_event text,p_hash text
) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT event.result
  FROM haysa_private.sandbox_payment_events event
  JOIN haysa_private.sandbox_payments payment ON payment.id=event.payment_id
  WHERE event.provider=p_provider AND event.merchant_id=p_merchant AND event.event_id=p_event
    AND payment.provider=p_provider AND payment.merchant_id=p_merchant
    AND payment.provider_payment_id=p_provider_payment AND event.body_sha256=p_hash;
$$;
REVOKE ALL ON FUNCTION haysa_private.sandbox_payment_event_receipt(text,text,text,text,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION haysa_private.sandbox_payment_event_receipt(text,text,text,text,text)
  TO haysa_payment_worker;

CREATE TABLE haysa_private.sandbox_payment_recovery (
  provider text NOT NULL,
  merchant_id text NOT NULL,
  event_id text NOT NULL CHECK (length(event_id) BETWEEN 1 AND 160),
  payment_id uuid NOT NULL REFERENCES haysa_private.sandbox_payments(id),
  body_sha256 text NOT NULL CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
  reported_state text NOT NULL CHECK (reported_state IN ('pending','failed','paid')),
  reported_refund bigint NOT NULL CHECK (reported_refund>=0),
  queued_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  next_attempt_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  attempts int NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','recorded','rejected','exhausted')),
  last_failure text CHECK (last_failure IN ('invalid_evidence','event_conflict','lock_contention','transaction_retry')),
  processed_at timestamptz,
  PRIMARY KEY (provider,merchant_id,event_id)
);
CREATE INDEX sandbox_payment_recovery_due ON haysa_private.sandbox_payment_recovery(provider,merchant_id,next_attempt_at,event_id)
  WHERE state='queued';
ALTER TABLE haysa_private.sandbox_payment_recovery ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.sandbox_payment_recovery FROM PUBLIC,anon,authenticated,haysa_payment_worker,haysa_payment_registrar;

CREATE TABLE haysa_private.sandbox_payment_recovery_attempts (
  provider text NOT NULL,
  merchant_id text NOT NULL,
  event_id text NOT NULL,
  attempt int NOT NULL CHECK (attempt BETWEEN 1 AND 5),
  state text NOT NULL CHECK (state IN ('queued','recorded','rejected','exhausted')),
  failure text CHECK (failure IN ('invalid_evidence','event_conflict','lock_contention','transaction_retry')),
  attempted_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (provider,merchant_id,event_id,attempt),
  FOREIGN KEY (provider,merchant_id,event_id)
    REFERENCES haysa_private.sandbox_payment_recovery(provider,merchant_id,event_id)
);
ALTER TABLE haysa_private.sandbox_payment_recovery_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON haysa_private.sandbox_payment_recovery_attempts FROM PUBLIC,anon,authenticated,haysa_payment_worker,haysa_payment_registrar;

CREATE FUNCTION haysa_private.enqueue_sandbox_payment_event(
  p_mode text,p_provider text,p_merchant text,p_provider_payment text,p_event text,
  p_hash text,p_currency text,p_amount bigint,p_state text,p_refund bigint
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE payment haysa_private.sandbox_payments%ROWTYPE; prior haysa_private.sandbox_payment_recovery%ROWTYPE;
  recorded haysa_private.sandbox_payment_events%ROWTYPE;
BEGIN
  IF p_mode IS DISTINCT FROM 'sandbox' THEN RAISE EXCEPTION 'Sandbox evidence required' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_provider,p_merchant,p_event)::text,34711));
  SELECT * INTO payment FROM haysa_private.sandbox_payments
  WHERE provider=p_provider AND merchant_id=p_merchant AND provider_payment_id=p_provider_payment
    AND currency=p_currency AND amount=p_amount;
  IF NOT FOUND OR p_state IS NULL OR p_state NOT IN ('pending','failed','paid')
    OR p_refund IS NULL OR p_refund<0 OR p_refund>payment.amount OR (p_state<>'paid' AND p_refund<>0)
  THEN RAISE EXCEPTION 'Invalid payment evidence' USING ERRCODE='22023'; END IF;

  SELECT * INTO recorded FROM haysa_private.sandbox_payment_events
  WHERE provider=p_provider AND merchant_id=p_merchant AND event_id=p_event;
  IF FOUND THEN
    IF recorded.payment_id<>payment.id OR recorded.body_sha256 IS DISTINCT FROM p_hash
      OR recorded.reported_state<>p_state OR recorded.reported_refund<>p_refund THEN
      RAISE EXCEPTION 'Conflicting payment event identity' USING ERRCODE='23505';
    END IF;
    RETURN 'recorded';
  END IF;
  SELECT * INTO prior FROM haysa_private.sandbox_payment_recovery
  WHERE provider=p_provider AND merchant_id=p_merchant AND event_id=p_event;
  IF NOT FOUND THEN
    INSERT INTO haysa_private.sandbox_payment_recovery(provider,merchant_id,event_id,payment_id,body_sha256,reported_state,reported_refund)
    VALUES(p_provider,p_merchant,p_event,payment.id,p_hash,p_state,p_refund);
    RETURN 'queued';
  END IF;
  IF prior.payment_id<>payment.id OR prior.body_sha256 IS DISTINCT FROM p_hash
    OR prior.reported_state<>p_state OR prior.reported_refund<>p_refund THEN
    RAISE EXCEPTION 'Conflicting recovery event' USING ERRCODE='23505';
  END IF;
  RETURN prior.state;
END $$;

-- Invoked explicitly by a trusted sandbox process. No scheduler or adapter
-- calls are installed here. Ledger write and queue entry update are atomic.
CREATE FUNCTION haysa_private.recover_sandbox_payment_events(p_provider text,p_merchant text,p_limit int)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE delivery record; next_state text; failure_reason text; processed int:=0;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Recovery limit must be 1 through 20' USING ERRCODE='22023';
  END IF;
  FOR delivery IN
    SELECT q.*,p.provider_payment_id,p.currency,p.amount
    FROM haysa_private.sandbox_payment_recovery q
    JOIN haysa_private.sandbox_payments p ON p.id=q.payment_id
    WHERE q.provider=p_provider AND q.merchant_id=p_merchant
      AND q.state='queued' AND q.next_attempt_at<=statement_timestamp()
    ORDER BY q.next_attempt_at,q.event_id LIMIT p_limit FOR UPDATE OF q SKIP LOCKED
  LOOP
    failure_reason:=NULL;
    BEGIN
      PERFORM haysa_private.record_sandbox_payment_event('sandbox',delivery.provider,delivery.merchant_id,
        delivery.provider_payment_id,delivery.event_id,delivery.body_sha256,delivery.currency,
        delivery.amount,delivery.reported_state,delivery.reported_refund);
      next_state:='recorded';
    EXCEPTION
      WHEN invalid_parameter_value THEN next_state:='rejected'; failure_reason:='invalid_evidence';
      WHEN unique_violation THEN next_state:='rejected'; failure_reason:='event_conflict';
      WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        next_state:=CASE WHEN delivery.attempts>=4 THEN 'exhausted' ELSE 'queued' END;
        failure_reason:=CASE WHEN SQLSTATE='55P03' THEN 'lock_contention' ELSE 'transaction_retry' END;
    END;
    UPDATE haysa_private.sandbox_payment_recovery q
    SET state=next_state, attempts=q.attempts+1,last_failure=failure_reason,
      next_attempt_at=statement_timestamp()+make_interval(secs=>30*(1<<q.attempts)),
      processed_at=CASE WHEN next_state<>'queued' THEN statement_timestamp() END
    WHERE q.provider=delivery.provider AND q.merchant_id=delivery.merchant_id AND q.event_id=delivery.event_id;
    INSERT INTO haysa_private.sandbox_payment_recovery_attempts(provider,merchant_id,event_id,attempt,state,failure)
    VALUES(delivery.provider,delivery.merchant_id,delivery.event_id,delivery.attempts+1,next_state,failure_reason);
    processed:=processed+1;
  END LOOP;
  RETURN processed;
END $$;

REVOKE ALL ON FUNCTION
  haysa_private.enqueue_sandbox_payment_event(text,text,text,text,text,text,text,bigint,text,bigint),
  haysa_private.recover_sandbox_payment_events(text,text,int) FROM PUBLIC,anon,authenticated,haysa_payment_registrar;
GRANT EXECUTE ON FUNCTION
  haysa_private.enqueue_sandbox_payment_event(text,text,text,text,text,text,text,bigint,text,bigint),
  haysa_private.recover_sandbox_payment_events(text,text,int) TO haysa_payment_worker;

CREATE FUNCTION public.serverai_sandbox_payment_totals(p_venue uuid,p_currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT haysa_private.is_manager(p_venue) THEN
    RAISE EXCEPTION 'Venue manager required' USING ERRCODE='42501';
  END IF;
  IF p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Currency required' USING ERRCODE='22023';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'currency', p_currency,
      'linked_order_count', count(order_id),
      'captured_count', count(*) FILTER (WHERE state IN ('paid','partially_refunded','refunded')),
      'pending_count', count(*) FILTER (WHERE state='pending'),
      'failed_count', count(*) FILTER (WHERE state='failed'),
      'captured_minor', coalesce(sum(amount) FILTER (WHERE state IN ('paid','partially_refunded','refunded')),0)::text,
      'refunded_minor', coalesce(sum(refunded_amount),0)::text,
      'net_captured_minor', coalesce(sum(amount-refunded_amount) FILTER (WHERE state IN ('paid','partially_refunded','refunded')),0)::text
    )
    FROM haysa_private.sandbox_payments
    WHERE restaurant_id=p_venue AND currency=p_currency
  );
END $$;
REVOKE ALL ON FUNCTION public.serverai_sandbox_payment_totals(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_sandbox_payment_totals(uuid,text) TO authenticated;

CREATE FUNCTION public.serverai_sandbox_merchant_reconciliation(
  p_venue uuid,p_provider text,p_merchant text,p_currency text
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT haysa_private.is_manager(p_venue) THEN
    RAISE EXCEPTION 'Venue manager required' USING ERRCODE='42501';
  END IF;
  IF p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$'
    OR coalesce(length(p_provider),0) NOT BETWEEN 1 AND 64
    OR coalesce(length(p_merchant),0) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Merchant and currency required' USING ERRCODE='22023';
  END IF;
  RETURN (
    WITH scoped AS (
      SELECT id,state,amount,refunded_amount FROM haysa_private.sandbox_payments
      WHERE restaurant_id=p_venue AND provider=p_provider AND merchant_id=p_merchant AND currency=p_currency
    ), amounts AS (
      SELECT count(*) FILTER (WHERE state='pending') AS pending_payments,
        coalesce(sum(amount) FILTER (WHERE state IN ('paid','partially_refunded','refunded')),0) AS captured,
        coalesce(sum(refunded_amount),0) AS refunded
      FROM scoped
    ), recovery AS (
      SELECT count(*) FILTER (WHERE q.state='queued' AND q.next_attempt_at<=statement_timestamp()) AS due,
        count(*) FILTER (WHERE q.state='queued' AND q.next_attempt_at>statement_timestamp()) AS waiting,
        count(*) FILTER (WHERE q.state='rejected') AS rejected,
        count(*) FILTER (WHERE q.state='exhausted') AS exhausted,
        min(q.queued_at) FILTER (WHERE q.state='queued') AS oldest_queued_at,
        count(*) FILTER (WHERE q.state IN ('rejected','exhausted') AND q.last_failure='invalid_evidence') AS invalid_evidence,
        count(*) FILTER (WHERE q.state IN ('rejected','exhausted') AND q.last_failure='event_conflict') AS event_conflict,
        count(*) FILTER (WHERE q.state IN ('rejected','exhausted') AND q.last_failure='lock_contention') AS lock_contention,
        count(*) FILTER (WHERE q.state IN ('rejected','exhausted') AND q.last_failure='transaction_retry') AS transaction_retry
      FROM haysa_private.sandbox_payment_recovery q JOIN scoped p ON p.id=q.payment_id
      WHERE q.provider=p_provider AND q.merchant_id=p_merchant
    )
    SELECT jsonb_build_object(
      'currency',p_currency,'evaluated_at',statement_timestamp(),'pending_payments',a.pending_payments,
      'captured_minor',a.captured::text,'refunded_minor',a.refunded::text,'net_captured_minor',(a.captured-a.refunded)::text,
      'due_deliveries',r.due,'waiting_deliveries',r.waiting,'rejected_deliveries',r.rejected,
      'exhausted_deliveries',r.exhausted,'oldest_queued_at',r.oldest_queued_at,
      'terminal_failures',jsonb_build_object('invalid_evidence',r.invalid_evidence,'event_conflict',r.event_conflict,
        'lock_contention',r.lock_contention,'transaction_retry',r.transaction_retry),
      'attention_required',r.rejected+r.exhausted>0
    ) FROM amounts a CROSS JOIN recovery r
  );
END $$;
REVOKE ALL ON FUNCTION public.serverai_sandbox_merchant_reconciliation(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_sandbox_merchant_reconciliation(uuid,text,text,text) TO authenticated;

CREATE FUNCTION public.serverai_sandbox_recovery_review(p_venue uuid,p_provider text,p_merchant text,p_currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT haysa_private.is_manager(p_venue) THEN
    RAISE EXCEPTION 'Venue manager required' USING ERRCODE='42501';
  END IF;
  IF p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$'
    OR coalesce(length(p_provider),0) NOT BETWEEN 1 AND 64
    OR coalesce(length(p_merchant),0) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Merchant and currency required' USING ERRCODE='22023';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(to_jsonb(review) ORDER BY review.processed_at DESC,review.delivery_ref),'[]'::jsonb)
    FROM (
      SELECT q.event_id AS delivery_ref,q.state,q.attempts,q.last_failure AS failure,q.processed_at,
        CASE q.last_failure WHEN 'invalid_evidence' THEN 'review_binding'
          WHEN 'event_conflict' THEN 'review_event_identity'
          WHEN 'lock_contention' THEN 'review_database_contention'
          WHEN 'transaction_retry' THEN 'review_database_retries'
          ELSE 'review_audit' END AS next_action
      FROM haysa_private.sandbox_payment_recovery q
      JOIN haysa_private.sandbox_payments p ON p.id=q.payment_id
      WHERE p.restaurant_id=p_venue AND p.currency=p_currency
        AND q.provider=p_provider AND q.merchant_id=p_merchant
        AND p.provider=p_provider AND p.merchant_id=p_merchant
        AND q.state IN ('rejected','exhausted')
      ORDER BY q.processed_at DESC,q.event_id LIMIT 50
    ) review
  );
END $$;
REVOKE ALL ON FUNCTION public.serverai_sandbox_recovery_review(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.serverai_sandbox_recovery_review(uuid,text,text,text) TO authenticated;
COMMIT;

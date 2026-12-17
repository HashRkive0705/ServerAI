-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/hostedCandidateCatalog.sql.
BEGIN READ ONLY;
SET LOCAL statement_timeout='10s';
DO $accept$
DECLARE
  status_rpc regprocedure := to_regprocedure('public.serverai_guest_sharing_status(uuid,text)');
  totals_rpc regprocedure := to_regprocedure('public.serverai_sandbox_payment_totals(uuid,text)');
  recovery_rpc regprocedure := to_regprocedure('haysa_private.recover_sandbox_payment_events(text,text,integer)');
  reconciliation_rpc regprocedure := to_regprocedure('public.serverai_sandbox_merchant_reconciliation(uuid,text,text,text)');
  review_rpc regprocedure := to_regprocedure('public.serverai_sandbox_recovery_review(uuid,text,text,text)');
  kitchen_rpc regprocedure := to_regprocedure('public.serverai_kitchen_advance(uuid,text,integer,uuid)');
  kitchen_feed regprocedure := to_regprocedure('public.serverai_kitchen_tickets(uuid)');
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa'
  ) THEN RAISE EXCEPTION 'Unexpected staging target'; END IF;
  IF EXISTS (
    SELECT FROM (VALUES ('haysa_guest_sharing_status'), ('haysa_sandbox_payment_ledger'),
      ('haysa_kitchen_revisions')) AS expected(name)
    WHERE (SELECT count(*) FROM supabase_migrations.schema_migrations applied
      WHERE applied.name=expected.name)<>1
  )
    OR status_rpc IS NULL OR totals_rpc IS NULL OR recovery_rpc IS NULL OR reconciliation_rpc IS NULL OR review_rpc IS NULL
  THEN RAISE EXCEPTION 'Expected staging candidates are incomplete'; END IF;
  IF kitchen_rpc IS NULL OR kitchen_feed IS NULL
    OR NOT has_function_privilege('authenticated',kitchen_rpc,'EXECUTE')
    OR NOT has_function_privilege('authenticated',kitchen_feed,'EXECUTE')
    OR has_function_privilege('anon',kitchen_rpc,'EXECUTE')
    OR has_function_privilege('anon',kitchen_feed,'EXECUTE')
    OR coalesce(has_function_privilege('authenticated',
      to_regprocedure('public.serverai_kitchen_advance(uuid,text,integer)'), 'EXECUTE'), false)
    OR NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid=to_regclass('public.orders')
      AND attname='kitchen_revision' AND atttypid='uuid'::regtype
      AND attnotnull AND NOT attisdropped)
    OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid=to_regclass('public.orders')
      AND tgname='serverai_rotate_kitchen_revision' AND tgenabled='O'
      AND tgfoid=to_regprocedure('haysa_private.rotate_kitchen_revision()'))
  THEN RAISE EXCEPTION 'Kitchen revision prerequisites or grants differ from the reviewed release'; END IF;
  IF has_function_privilege('anon',status_rpc,'EXECUTE')
    OR has_function_privilege('anon',reconciliation_rpc,'EXECUTE')
    OR NOT has_function_privilege('authenticated',reconciliation_rpc,'EXECUTE')
    OR has_function_privilege('anon',review_rpc,'EXECUTE')
    OR NOT has_function_privilege('authenticated',review_rpc,'EXECUTE')
    OR has_function_privilege('anon',totals_rpc,'EXECUTE')
    OR NOT has_function_privilege('authenticated',status_rpc,'EXECUTE')
    OR NOT has_function_privilege('authenticated',totals_rpc,'EXECUTE')
    OR has_function_privilege('anon',recovery_rpc,'EXECUTE')
    OR has_function_privilege('authenticated',recovery_rpc,'EXECUTE')
    OR has_function_privilege('haysa_payment_registrar',recovery_rpc,'EXECUTE')
    OR NOT has_function_privilege('haysa_payment_worker',recovery_rpc,'EXECUTE')
  THEN RAISE EXCEPTION 'Unexpected consent, reporting or recovery RPC grants'; END IF;
  IF EXISTS (
    SELECT FROM pg_class c WHERE c.oid IN ('haysa_private.sandbox_payments'::regclass,
      'haysa_private.sandbox_payment_events'::regclass,'haysa_private.sandbox_payment_recovery'::regclass,
      'haysa_private.sandbox_payment_recovery_attempts'::regclass)
      AND (NOT c.relrowsecurity OR has_table_privilege('anon',c.oid,'SELECT')
        OR has_table_privilege('authenticated',c.oid,'SELECT'))
  ) OR EXISTS (
    SELECT FROM pg_roles WHERE rolname IN ('haysa_payment_worker','haysa_payment_registrar')
      AND (rolcanlogin OR rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Unexpected private ledger visibility or worker role'; END IF;
END $accept$;
ROLLBACK;
SELECT 'passed' AS staged_candidate_catalog;

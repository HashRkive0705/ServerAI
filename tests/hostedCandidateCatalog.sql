-- Read-only post-install check. Run on staging with the verified operator.
BEGIN READ ONLY;
SET LOCAL statement_timeout='10s';
DO $accept$
DECLARE
  status_rpc regprocedure := to_regprocedure('public.serverai_guest_sharing_status(uuid,text)');
  totals_rpc regprocedure := to_regprocedure('public.serverai_sandbox_payment_totals(uuid,text)');
  recovery_rpc regprocedure := to_regprocedure('haysa_private.recover_sandbox_payment_events(text,text,integer)');
  reconciliation_rpc regprocedure := to_regprocedure('public.serverai_sandbox_merchant_reconciliation(uuid,text,text,text)');
  review_rpc regprocedure := to_regprocedure('public.serverai_sandbox_recovery_review(uuid,text,text,text)');
BEGIN
  IF current_database()<>'postgres' OR NOT EXISTS (
    SELECT FROM haysa_staging_ops.identity WHERE project_ref='cpcvfaunevrsmxsdlfqa'
  ) THEN RAISE EXCEPTION 'Unexpected staging target'; END IF;
  IF (SELECT count(*) FROM supabase_migrations.schema_migrations
      WHERE name IN ('haysa_guest_sharing_status','haysa_sandbox_payment_ledger'))<>2
    OR (SELECT count(DISTINCT name) FROM supabase_migrations.schema_migrations
      WHERE name IN ('haysa_guest_sharing_status','haysa_sandbox_payment_ledger'))<>2
    OR status_rpc IS NULL OR totals_rpc IS NULL OR recovery_rpc IS NULL OR reconciliation_rpc IS NULL OR review_rpc IS NULL
  THEN RAISE EXCEPTION 'Expected staging candidates are incomplete'; END IF;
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

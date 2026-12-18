-- Catalog-only acceptance report. Findings require review before release.
BEGIN READ ONLY;
WITH protected AS (
  SELECT c.oid,c.relowner,c.relrowsecurity,c.oid::regclass::text AS relation
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('r','p') AND (
    (n.nspname='public' AND c.relname IN ('profiles','customer_profiles','reservations','tables',
      'guests','staff','staff_attendance','waitlist_entries','orders','menu_items',
      'inventory_items','inventory_movements','purchase_orders','recipes',
      'recipe_ingredients','ai_insights','customer_notifications','customer_reviews',
      'customer_loyalty_ledger'))
    OR (n.nspname='haysa_private' AND c.relname IN ('loyalty_reward_offers','loyalty_vouchers',
      'loyalty_offer_audit','loyalty_point_reversals','supplier_dispatch','supplier_worker_routes','cover_investigations',
      'anomaly_monitor_routes','anomaly_monitor_runs','manager_anomaly_notifications','manager_anomaly_reads','walkin_visits','walkin_start_requests'))
  )
), browser AS (
  SELECT oid,rolname,rolsuper,rolbypassrls
  FROM pg_catalog.pg_roles WHERE rolname IN ('anon','authenticated')
), findings AS (
  SELECT 'rls_disabled' AS issue, relation AS object_name,
         'Enable and validate tenant/owner policies in approved staging.' AS detail
  FROM protected WHERE NOT relrowsecurity
  UNION ALL
  SELECT 'anonymous_privilege',p.relation,
         'Anonymous role has effective private table or column privileges.'
  FROM protected p JOIN browser b ON b.rolname='anon'
  WHERE pg_catalog.has_any_column_privilege(b.oid,p.oid,'SELECT,INSERT,UPDATE,REFERENCES')
     OR pg_catalog.has_table_privilege(b.oid,p.oid,'DELETE,TRUNCATE,TRIGGER')
  UNION ALL
  SELECT 'private_browser_privilege',p.relation,
         'Authenticated role can directly access an RPC-only private relation.'
  FROM protected p JOIN browser b ON b.rolname='authenticated'
  WHERE p.relation LIKE 'haysa_private.%' AND (
    pg_catalog.has_any_column_privilege(b.oid,p.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    OR pg_catalog.has_table_privilege(b.oid,p.oid,'DELETE,TRUNCATE,TRIGGER')
  )
  UNION ALL
  SELECT 'browser_administration',p.relation,
         b.rolname || ' has effective owner membership or administrative privileges.'
  FROM protected p CROSS JOIN browser b
  WHERE pg_catalog.pg_has_role(b.oid,p.relowner,'MEMBER')
     OR pg_catalog.has_table_privilege(b.oid,p.oid,'TRUNCATE,TRIGGER')
     OR pg_catalog.has_any_column_privilege(b.oid,p.oid,'REFERENCES')
  UNION ALL
  SELECT 'browser_bypass',rolname::text,'Browser role can bypass row security.'
  FROM browser WHERE rolsuper OR rolbypassrls
  UNION ALL
  SELECT 'privileged_membership',b.rolname::text,
         'Can assume privileged role ' || reachable.rolname
  FROM browser b CROSS JOIN pg_catalog.pg_roles reachable
  WHERE b.oid<>reachable.oid
    AND pg_catalog.pg_has_role(b.oid,reachable.oid,'MEMBER')
    AND (reachable.rolsuper OR reachable.rolbypassrls OR reachable.rolname='haysa_customer_api')
)
SELECT issue,object_name,detail FROM findings ORDER BY issue,object_name,detail;
ROLLBACK;

-- Run before either Portal candidate. Output describes the catalog, never application rows.
WITH required_relations(name) AS (
  VALUES ('restaurants'), ('profiles'), ('customer_profiles'), ('tables'), ('reservations'),
         ('orders'), ('waitlist_entries'), ('guests'), ('staff'), ('staff_attendance'),
         ('menu_items'), ('inventory_items'), ('inventory_movements'), ('purchase_orders'),
         ('recipes'), ('recipe_ingredients'), ('ai_insights')
), required_publication(name) AS (
  VALUES ('orders'), ('reservations'), ('tables'), ('waitlist_entries')
), required_identity_keys(relation_name, column_name) AS (
  VALUES ('profiles', 'id'), ('reservations', 'customer_id')
), findings AS (
  SELECT 'missing_application_table' AS issue, 'public.' || required.name AS object_name
  FROM required_relations required
  LEFT JOIN pg_catalog.pg_class c
    ON c.oid = pg_catalog.to_regclass('public.' || required.name) AND c.relkind IN ('r','p')
  WHERE c.oid IS NULL
  UNION ALL
  SELECT 'missing_realtime_table', 'public.' || required.name
  FROM required_publication required
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_publication_tables p
    WHERE p.pubname='supabase_realtime' AND p.schemaname='public' AND p.tablename=required.name
  )
  UNION ALL
  SELECT 'missing_validated_auth_foreign_key', 'public.' || required.relation_name || '.' || required.column_name
  FROM required_identity_keys required
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_attribute source ON source.attrelid=c.conrelid AND c.conkey=ARRAY[source.attnum]
    JOIN pg_catalog.pg_attribute target ON target.attrelid=c.confrelid AND c.confkey=ARRAY[target.attnum]
    WHERE c.conrelid=pg_catalog.to_regclass('public.' || required.relation_name)
      AND c.confrelid=pg_catalog.to_regclass('auth.users') AND c.contype='f' AND c.convalidated
      AND source.attname=required.column_name AND target.attname='id'
  )
  UNION ALL
  SELECT 'missing_legacy_signup_trigger', 'auth.users.on_auth_user_created'
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid=pg_catalog.to_regclass('auth.users') AND NOT t.tgisinternal
      AND t.tgname='on_auth_user_created' AND t.tgenabled IN ('O','A')
      AND t.tgfoid=pg_catalog.to_regprocedure('public.handle_new_user()')
  )
  UNION ALL
  SELECT 'unexpected_preexisting_portal_object', existing.name
  FROM (VALUES ('haysa_private', pg_catalog.to_regnamespace('haysa_private') IS NOT NULL),
               ('haysa_customer_api', pg_catalog.to_regrole('haysa_customer_api') IS NOT NULL),
               ('public.customer_notifications', pg_catalog.to_regclass('public.customer_notifications') IS NOT NULL),
               ('public.customer_reviews', pg_catalog.to_regclass('public.customer_reviews') IS NOT NULL),
               ('public.customer_loyalty_ledger', pg_catalog.to_regclass('public.customer_loyalty_ledger') IS NOT NULL)
       ) AS existing(name, present)
  WHERE existing.present
)
SELECT issue,object_name FROM findings ORDER BY issue,object_name;

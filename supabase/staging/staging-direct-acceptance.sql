DO $acceptance$
BEGIN
  IF to_regclass('haysa_private.order_consumption') IS NULL
     OR to_regprocedure('public.serverai_inventory_reconciliation(uuid)') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_trigger t
       WHERE t.tgrelid = 'public.orders'::regclass AND t.tgname = 'serverai_account_order_stock'
         AND t.tgenabled IN ('O','A')
     )
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute a
       WHERE a.attrelid = 'public.inventory_items'::regclass AND a.attname = 'current_stock'
         AND a.atttypid = 'numeric'::regtype AND a.atttypmod = -1
     ) THEN
    RAISE EXCEPTION 'Recipe stock migration postconditions failed';
  END IF;
  IF has_table_privilege('anon','haysa_private.order_consumption','SELECT')
     OR has_table_privilege('authenticated','haysa_private.order_consumption','INSERT,UPDATE,DELETE')
     OR has_function_privilege('anon','public.serverai_inventory_reconciliation(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','haysa_private.account_order_stock()','EXECUTE')
     OR EXISTS (
       SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'auth' AND c.relname = 'users'
         AND has_table_privilege(session_user,c.oid,'SELECT,INSERT,UPDATE,DELETE')
     ) THEN
    RAISE EXCEPTION 'Unexpected privileges on recipe stock or managed Auth';
  END IF;
END $acceptance$;
SELECT 'Recipe inventory catalog and privilege checks passed' AS result;

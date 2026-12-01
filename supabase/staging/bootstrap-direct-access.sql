-- Run once in the SQL Editor for HAYSA staging cpcvfaunevrsmxsdlfqa.
-- The dashboard operator sets the login password separately using psql \password.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'postgres' OR current_user <> 'postgres'
      OR to_regclass('haysa_private.purchase_deliveries') IS NULL
      OR to_regprocedure('haysa_private.request_user_id()') IS NULL
      OR to_regclass('supabase_migrations.schema_migrations') IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM supabase_migrations.schema_migrations
        WHERE name = 'haysa_partial_purchase_receiving'
      ) THEN
    RAISE EXCEPTION 'The expected HAYSA staging migration history is missing';
  END IF;
END $$;

CREATE ROLE haysa_staging_migrator LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD NULL;
GRANT haysa_staging_migrator TO postgres WITH SET TRUE;
GRANT CONNECT ON DATABASE postgres TO haysa_staging_migrator;
GRANT USAGE, CREATE ON SCHEMA public, haysa_private TO haysa_staging_migrator;
GRANT USAGE ON SCHEMA supabase_migrations TO haysa_staging_migrator;
GRANT SELECT (version, name) ON supabase_migrations.schema_migrations TO haysa_staging_migrator;
DO $$
BEGIN
  IF NOT has_schema_privilege('haysa_staging_migrator','supabase_migrations','USAGE')
     OR NOT has_column_privilege('haysa_staging_migrator','supabase_migrations.schema_migrations','version','SELECT')
     OR NOT has_column_privilege('haysa_staging_migrator','supabase_migrations.schema_migrations','name','SELECT') THEN
    RAISE EXCEPTION 'Cannot delegate read-only access to the Supabase migration history';
  END IF;
END $$;

CREATE SCHEMA haysa_staging_ops;
REVOKE ALL ON SCHEMA haysa_staging_ops FROM PUBLIC, anon, authenticated;
CREATE TABLE haysa_staging_ops.identity (
  project_ref text PRIMARY KEY CHECK (project_ref = 'cpcvfaunevrsmxsdlfqa')
);
INSERT INTO haysa_staging_ops.identity VALUES ('cpcvfaunevrsmxsdlfqa');
CREATE TABLE haysa_staging_ops.migration_history (
  migration_name text PRIMARY KEY,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT now()
);
GRANT USAGE ON SCHEMA haysa_staging_ops TO haysa_staging_migrator;
GRANT SELECT ON haysa_staging_ops.identity, haysa_staging_ops.migration_history TO haysa_staging_migrator;
GRANT INSERT (migration_name, sha256) ON haysa_staging_ops.migration_history TO haysa_staging_migrator;

GRANT SELECT (id, restaurant_id, role) ON public.profiles TO haysa_staging_migrator;
GRANT SELECT (id, restaurant_id) ON public.menu_items TO haysa_staging_migrator;
GRANT SELECT (id, restaurant_id, menu_item_id) ON public.recipes TO haysa_staging_migrator;
GRANT SELECT (restaurant_id, recipe_id, inventory_item_id, quantity, unit)
  ON public.recipe_ingredients TO haysa_staging_migrator;
GRANT REFERENCES ON public.restaurants TO haysa_staging_migrator;
GRANT EXECUTE ON FUNCTION haysa_private.request_user_id() TO haysa_staging_migrator;
CREATE POLICY haysa_migrator_actor ON public.profiles FOR SELECT TO haysa_staging_migrator
  USING (id = haysa_private.request_user_id());
CREATE POLICY haysa_migrator_menu ON public.menu_items FOR SELECT TO haysa_staging_migrator USING (true);
CREATE POLICY haysa_migrator_recipes ON public.recipes FOR SELECT TO haysa_staging_migrator USING (true);
CREATE POLICY haysa_migrator_ingredients ON public.recipe_ingredients FOR SELECT TO haysa_staging_migrator USING (true);
ALTER TABLE public.orders OWNER TO haysa_staging_migrator;
ALTER TABLE public.inventory_items OWNER TO haysa_staging_migrator;
ALTER TABLE public.inventory_movements OWNER TO haysa_staging_migrator;
ALTER TABLE haysa_private.stock_counts OWNER TO haysa_staging_migrator;

-- Existing audited receipt and reconciliation functions remain postgres-owned.
SET LOCAL ROLE haysa_staging_migrator;
GRANT SELECT, INSERT, UPDATE ON public.orders, public.inventory_items,
  public.inventory_movements, haysa_private.stock_counts TO postgres;
RESET ROLE;
REVOKE SET OPTION FOR haysa_staging_migrator FROM postgres;
COMMIT;

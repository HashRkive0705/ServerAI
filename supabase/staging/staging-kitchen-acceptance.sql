DO $acceptance$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = 'public.orders'::regclass AND t.tgname = 'serverai_guard_kitchen_order_write'
      AND t.tgenabled IN ('O','A')
      AND t.tgfoid = to_regprocedure('haysa_private.guard_kitchen_order_write()')
  ) OR has_function_privilege('authenticated','haysa_private.guard_kitchen_order_write()','EXECUTE') THEN
    RAISE EXCEPTION 'Kitchen order write protection is missing or directly callable';
  END IF;
END $acceptance$;
SELECT 'Kitchen write guard catalog and privilege checks passed' AS result;

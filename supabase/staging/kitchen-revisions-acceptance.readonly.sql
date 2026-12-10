BEGIN READ ONLY;

WITH checks(name, passed) AS (
  VALUES
    ('orders revision column',
      EXISTS (SELECT 1 FROM pg_attribute
        WHERE attrelid=to_regclass('public.orders') AND attname='kitchen_revision'
          AND atttypid='uuid'::regtype AND attnotnull AND NOT attisdropped)),
    ('enabled order revision trigger',
      EXISTS (SELECT 1 FROM pg_trigger
        WHERE tgrelid=to_regclass('public.orders') AND tgname='serverai_rotate_kitchen_revision'
          AND tgenabled='O' AND tgfoid=to_regprocedure('haysa_private.rotate_kitchen_revision()'))),
    ('legacy write blocked',
      NOT coalesce(has_function_privilege('authenticated',
        to_regprocedure('public.serverai_kitchen_advance(uuid,text,integer)'), 'EXECUTE'), false)),
    ('revision write restricted',
      has_function_privilege('authenticated',
        to_regprocedure('public.serverai_kitchen_advance(uuid,text,integer,uuid)'), 'EXECUTE')
      AND NOT has_function_privilege('anon',
        to_regprocedure('public.serverai_kitchen_advance(uuid,text,integer,uuid)'), 'EXECUTE'))
)
SELECT name AS failed_check FROM checks WHERE passed IS DISTINCT FROM true;

COMMIT;

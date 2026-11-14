-- Catalog inspection only. Run against a verified connection with read-only access.
BEGIN READ ONLY;
SELECT current_setting('transaction_read_only') AS transaction_read_only;
SELECT c.oid::regclass AS relation, a.attname AS column_name,
       pg_catalog.format_type(a.atttypid,a.atttypmod) AS type,
       a.attnotnull AS required, pg_catalog.pg_get_expr(d.adbin,d.adrelid) AS column_default
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
WHERE n.nspname='public' AND c.relname IN ('orders','reservations','tables','waitlist_entries','guests','staff','staff_attendance','profiles')
  AND a.attnum>0 AND NOT a.attisdropped
ORDER BY relation,a.attnum;
SELECT conrelid::regclass AS relation, conname, pg_catalog.pg_get_constraintdef(oid) AS definition
FROM pg_catalog.pg_constraint
WHERE conrelid IN ('public.orders'::regclass,'public.reservations'::regclass,'public.tables'::regclass,
  'public.waitlist_entries'::regclass,'public.staff_attendance'::regclass,'public.profiles'::regclass)
ORDER BY relation,conname;
SELECT c.oid::regclass AS relation,t.tgname,t.tgenabled,pg_catalog.pg_get_triggerdef(t.oid) AS definition
FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND ((n.nspname='public' AND c.relname IN ('orders','reservations','tables','waitlist_entries','staff_attendance','profiles'))
  OR (n.nspname='auth' AND c.relname='users'))
ORDER BY relation,t.tgname;
SELECT * FROM pg_catalog.pg_policies WHERE schemaname='public'
  AND tablename IN ('orders','reservations','tables','waitlist_entries','guests','staff','staff_attendance','profiles','customer_profiles')
ORDER BY tablename,policyname;
SELECT c.relname,c.relacl,c.relrowsecurity,pg_catalog.pg_get_userbyid(c.relowner) AS owner
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('orders','reservations','tables','waitlist_entries','guests','staff','staff_attendance','profiles','customer_profiles')
ORDER BY c.relname;
SELECT pubname,tablename FROM pg_catalog.pg_publication_tables
WHERE schemaname='public' AND tablename IN ('orders','reservations','tables','waitlist_entries','customer_notifications');
ROLLBACK;

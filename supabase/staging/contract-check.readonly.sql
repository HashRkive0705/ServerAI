-- Catalog inspection only. Run against a verified connection with read-only access.
BEGIN READ ONLY;
SELECT current_database(), current_user,
       current_setting('transaction_read_only') AS transaction_read_only;
SELECT c.oid::regclass AS relation, a.attname AS column_name,
       pg_catalog.format_type(a.atttypid,a.atttypmod) AS type,
       a.attnotnull AS required, pg_catalog.pg_get_expr(d.adbin,d.adrelid) AS column_default
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
WHERE n.nspname IN ('public','haysa_private') AND c.relkind IN ('r','p','v','m','f')
  AND a.attnum>0 AND NOT a.attisdropped
ORDER BY relation,a.attnum;
SELECT conrelid::regclass AS relation, conname, pg_catalog.pg_get_constraintdef(oid) AS definition
FROM pg_catalog.pg_constraint
WHERE conrelid IN (
  SELECT c.oid FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname IN ('public','haysa_private')
)
ORDER BY relation,conname;
SELECT i.indrelid::regclass AS relation,i.indexrelid::regclass AS index_name,
       i.indisvalid,pg_catalog.pg_get_indexdef(i.indexrelid) AS definition
FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid=i.indrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','haysa_private')
ORDER BY relation,index_name;
SELECT n.nspname,t.typname,array_agg(e.enumlabel ORDER BY e.enumsortorder) AS labels
FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
JOIN pg_catalog.pg_enum e ON e.enumtypid=t.oid
WHERE n.nspname IN ('public','haysa_private')
GROUP BY n.nspname,t.typname ORDER BY n.nspname,t.typname;
SELECT e.extname,e.extversion,n.nspname AS extension_schema
FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace
ORDER BY e.extname;
SELECT c.oid::regclass AS relation,t.tgname,t.tgenabled,pg_catalog.pg_get_triggerdef(t.oid) AS definition
FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND (n.nspname IN ('public','haysa_private')
  OR (n.nspname='auth' AND c.relname='users'))
ORDER BY relation,t.tgname;
SELECT * FROM pg_catalog.pg_policies WHERE schemaname IN ('public','haysa_private')
ORDER BY schemaname,tablename,policyname;
SELECT n.nspname,c.relname,c.relkind,c.relacl,c.relrowsecurity,c.relforcerowsecurity,
       pg_catalog.pg_get_userbyid(c.relowner) AS owner
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','haysa_private') AND c.relkind IN ('r','p','v','m','S','f')
ORDER BY n.nspname,c.relname;
SELECT pubname,schemaname,tablename,attnames,rowfilter FROM pg_catalog.pg_publication_tables
WHERE pubname='supabase_realtime' OR schemaname IN ('public','haysa_private')
ORDER BY pubname,schemaname,tablename;
-- Definitions can contain embedded literals. Review privately before sharing.
SELECT n.nspname,p.proname,p.prosecdef,p.proconfig,p.proacl,
       pg_catalog.pg_get_userbyid(p.proowner) AS owner,
       pg_catalog.pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE p.prokind='f' AND (n.nspname='haysa_private'
  OR (n.nspname='public' AND (p.proname IN ('handle_new_user','set_updated_at',
    'sync_ai_reservation_insights','sync_reservation_to_guest_and_table',
    'create_recipe','get_my_restaurant_id','get_my_role')
    OR p.proname LIKE 'customer_portal_%' OR p.proname LIKE 'serverai_%')))
ORDER BY n.nspname,p.proname,p.oid;
SELECT parent.rolname AS granted_role, child.rolname AS member,
       membership.admin_option
FROM pg_catalog.pg_auth_members membership
JOIN pg_catalog.pg_roles parent ON parent.oid=membership.roleid
JOIN pg_catalog.pg_roles child ON child.oid=membership.member
WHERE parent.rolname IN ('anon','authenticated','haysa_customer_api')
   OR child.rolname IN ('anon','authenticated','authenticator','haysa_customer_api');
-- Include indirect role memberships, role bypass flags and effective grants.
SELECT rolname,rolsuper,rolbypassrls,rolinherit FROM pg_catalog.pg_roles
WHERE rolname IN ('anon','authenticated','authenticator','haysa_customer_api');
SELECT browser.rolname AS browser_role, inherited.rolname AS reachable_role,
       pg_catalog.pg_has_role(browser.oid,inherited.oid,'USAGE') AS inherited_now
FROM pg_catalog.pg_roles browser CROSS JOIN pg_catalog.pg_roles inherited
WHERE browser.rolname IN ('anon','authenticated') AND browser.oid <> inherited.oid
  AND pg_catalog.pg_has_role(browser.oid,inherited.oid,'MEMBER');
SELECT browser.rolname, c.oid::regclass AS relation,
       pg_catalog.pg_has_role(browser.oid,c.relowner,'MEMBER') AS member_of_owner,
       pg_catalog.has_table_privilege(browser.oid,c.oid,'TRUNCATE') AS can_truncate,
       pg_catalog.has_any_column_privilege(browser.oid,c.oid,'REFERENCES') AS can_reference,
       pg_catalog.has_table_privilege(browser.oid,c.oid,'TRIGGER') AS can_trigger
FROM pg_catalog.pg_roles browser CROSS JOIN pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE browser.rolname IN ('anon','authenticated') AND n.nspname='public'
  AND c.relkind IN ('r','p');
SELECT n.nspname,c.relname,a.attname,a.attacl
FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','haysa_private') AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL;
SELECT defaclrole::regrole,defaclnamespace::regnamespace,defaclobjtype,defaclacl
FROM pg_catalog.pg_default_acl;
ROLLBACK;

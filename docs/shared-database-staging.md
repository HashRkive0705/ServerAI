# Shared database staging checkpoint

The Portal SQL at a6154ee owns safe signup,
membership immutability, customer ownership, and customer RPCs. The fixtures under tests/fixtures originate from that contract. The first
Portal migration now additionally verifies validated single-column identity
foreign keys to auth.users.id. Review this local reconciliation alongside the
Portal branch before hosted staging. The original source Git blob IDs are 8280bee03615645b9b6a83184bd33790d5477cce (schema),
0d9bae81e0ef4c75cf64905f413129e1708e28d1 (first migration), and
01fc38a9929d42fe7aaf4dabdc0835daf0cd57ef (signup).
serverai-schema.sql adds synthetic management tables and constraints.

Review contract-check.readonly.sql on the intended project with read-only
access. Confirm the current grants, trigger bodies, role membership, and
dependencies before any hosted staging approval. Specifically confirm that
orders permits Cancelled and items/timeline are JSONB, reservations permits
Expected/Seated/Completed/Cancelled, and table status supports the selected
capitalization. Test the legacy reservation trigger and managed attendance with
real JWTs. Review existing trusted staff assignments before enabling signup.

On separately approved staging, run the two Portal candidates in order and
then the integration candidate. The latter requires their functions and
signup owner plus the isolated-staging session setting. That setting is an
operator acknowledgment; independently verify the staging project ref.
Take a backup first and preserve the prior release and policy definitions in
the staging recovery plan. Keep customer access gated until acceptance passes.

The overlay closes direct public access to guests, attendance, orders, waitlist, staff, menu, inventory, procurement,
recipes and insights, and confines staff reads and writes to their restaurant. Attendance
writes require manager/admin and an employee at the same restaurant, with the
authenticated actor recorded. The seating RPC preserves invoker RLS, holds
the same restaurant advisory lock as Portal allocation, validates capacity
and reservation conflicts, then commits the table and queue status together.
The current walk-in hold check uses a two-hour window. Review it with venue
operations. Direct staff table updates and staff reservation writes retain
existing permissions, so test other allocation paths before claiming global
double-booking protection. Portal availability assumes title-case table
statuses; staging must reconcile legacy lowercase rows before acceptance.

The isolated test proves rollback and stale-update behavior. It does not
exercise multiple independent PostgreSQL connections, PostgREST, hosted Auth,
or Realtime. Test native races between the two apps, validate the order
constraint, and review remaining grants and function execution outside the
twelve operational tables before any launch decision.

## Integrated acceptance update

The roster now has tenant-scoped reads and manager/admin-only insert/update.
Anonymous column grants and administrative table grants are revoked on the
covered tables. Optional menu, inventory, procurement, recipe and insight
relations are secured when present. Missing optional relations are skipped
and must be identified in the hosted catalog review. This overlay does not
claim complete coverage of other tables, views or functions.

The integration suite now creates a customer through the actual Portal RPCs,
books a table, reads it as same-tenant staff, completes the booking, and checks
the customer's persisted status, notification and review. Another customer and
another tenant are denied. This runs inside isolated PGlite with synthetic
identities. Native concurrent connections and hosted Auth/Realtime remain open.

The expanded overlay denies customers operational access even when a legacy
profile has a restaurant ID. Roster writes require admin/manager. Public data
for customer discovery continues through the curated Portal catalog RPC.
TRUNCATE, REFERENCES and TRIGGER are revoked on the Portal's shared tables.
Remaining sequence, function, default and inherited grants require the current
catalog before release. The order guard checks for a Cancelled status check and
JSONB items/timeline. It refuses incompatible catalogs before policy changes;
this is an initial compatibility check, not a proof of every runtime constraint.

## Effective privilege gate

The candidate rejects browser roles configured with SUPERUSER or BYPASSRLS.
After revoking direct administrative grants it checks effective ownership,
TRUNCATE, REFERENCES and TRIGGER privileges on covered tables, including
inherited grants. Any unsafe result rolls back the entire candidate. The
isolated suite proves inherited TRUNCATE rejects without leaving new policies
or the seating RPC behind. The read-only catalog report includes indirect
role memberships, bypass flags, effective administrative grants, column ACLs
and default ACLs. This is a staging safeguard; hosted verification and review
of other relations, functions and sequence privileges remain required.

Browser membership in privileged API, superuser, BYPASSRLS or covered table
owner roles is rejected conservatively, including NOINHERIT memberships.
The gate checks column-level REFERENCES as well as table-level privileges.
Regression tests cover NOINHERIT API membership and inherited column grants.

## Isolated staging release procedure

Provision a separate Supabase project with the required region and plan. Record
its project ref, the two application revisions and the baseline schema revision.
Use synthetic data and staging-only Auth users. Point both applications at the
staging URL and publishable key, and verify both URLs in browser network logs.
Keep database and Auth admin credentials in the staging secret store.

For a new project, first apply the reconciled shared baseline using reviewed
schema-only migrations. Include the HAYSA tables, constraints, application
functions, and required Realtime publication membership. Let Supabase
provision its managed Auth schema. The PGlite fixtures under
`tests/fixtures` include a synthetic Auth substitute for local testing.
Once the baseline is present, configure staging Auth redirect URLs and a
test delivery provider, then create the temporary identities and venues
specified below. Keep the verified project ref, schema revision, and test
fixture IDs with the run record. If the reconciled baseline is unavailable,
record that dependency before applying the Portal or ServerAI candidates.

### Obtaining the shared application baseline

Use a production schema-only export for project `llavoxzbtriwkecdqpns`.
An operator can supply a reviewed SQL file (or a PostgreSQL custom-format
archive from a schema-only dump) through the private workspace. For direct
export access, use a PostgreSQL 17 or newer client and an authorized read-only
database connection through the direct endpoint or session pooler. The
connection must be able to inspect every selected application schema and
acquire the access-share locks needed for `pg_dump`. Supply the connection
through a private libpq service and credential store. Browser publishable
keys cannot authenticate a PostgreSQL dump connection.

```sh
pg_dump --dbname='service=haysa-production-readonly' --schema-only \
  --schema=public --strict-names --no-comments --no-security-labels \
  --no-subscriptions --no-publications --file=haysa-application-schema.sql
```

Add a `--schema` argument for each additional confirmed application-owned
schema that the catalog shows is required. Use a read-only transaction for
catalog inspection and review the dump privately. Capture the definitions and
enabled state of HAYSA-owned triggers attached to managed tables, including
`auth.users.on_auth_user_created`, separately. Include the application
tables' Realtime publication membership, column lists and filters, required
extension names and versions, and required custom role names and effective
grants. A schema-limited dump omits dependencies outside its selected
schemas. The target Supabase stack supplies the managed Auth tables and
functions, and the reviewed staging baseline supplies the application
dependencies, trigger attachments, and publication membership. A Supabase
CLI schema-only dump is also suitable with the same supplemental metadata.

Review function bodies, defaults, checks, view queries, ACLs, and role
ownership before the export enters Git or staging. These definitions can
contain embedded identifiers or secrets even in a schema-only export.
Exclude production rows, customer information, Auth users, role passwords,
tokens, subscriptions and credential configuration. Preserve security
semantics when mapping ownership to staging roles. Record the reviewed
baseline revision and checksum.

Restore the reviewed baseline to a disposable Supabase PostgreSQL 17 stack
with its own managed Auth schema. Run
[`baseline-prerequisites.readonly.sql`](../supabase/staging/baseline-prerequisites.readonly.sql)
before applying either Portal candidate. Resolve its findings alongside the
full catalog report, including conflicts with migration-owned objects and
any incompatible legacy definitions. Apply the exact two Portal candidates
and ServerAI candidates in the order below, and run the post-migration
security acceptance report. Seed only synthetic data using the test stack's
Auth service and rehearse restoration on a separate disposable target.

1. Verify the database host against the staging project's direct connection
   details. Reject the production ref `llavoxzbtriwkecdqpns` and any endpoint
   whose project identity cannot be verified. Run
   [the read-only report](../supabase/staging/contract-check.readonly.sql)
   with `psql -X -v ON_ERROR_STOP=1`. Compare identity FKs, signup trigger
   fingerprint, function definitions and dependencies, status checks, effective
   ACLs, and publication membership with the reviewed baseline.
2. Take a staging restore point before applying the first candidate. On a
   disposable staging project, rehearse recovery by recreating the baseline
   and reseeding synthetic data. If using a managed backup for recovery, confirm
   it covers the database roles, policies, Auth-related objects and publication,
   and rehearse restoration on an isolated target. Record which recovery path
   succeeded and retain the previous application revisions.
3. Run the reviewed Portal SQL files `202610240001_customer_portal.sql` and
   `202610250002_customer_auth_provisioning.sql`, followed by
   `serverai-integration.sql`, `serverai-inventory-receipts.sql`,
   `serverai-daily-covers.sql`, `serverai-staff-enrollment.sql`, and
   `serverai-purchase-receiving.sql`, and
   `serverai-stock-reconciliation.sql`, in
   that order. Use one verified staging
   connection with `-X -v ON_ERROR_STOP=1`, set
   `haysa.environment = 'isolated-staging'` in that session, and run each file
   once. Each file owns its transaction. Stop on the first failure. If a
   preceding file already committed, restore the staging baseline before
   replaying the set. Re-run the report after migration and after recovery.
   After migration, also run
   [the privilege acceptance report](../supabase/staging/security-acceptance.readonly.sql)
   and investigate every finding before continuing.
4. Use two synthetic restaurants, a manager and a staff user for each, and
   two verified customer Auth identities. Provision staff through a trusted
   staging operator. Create a dedicated, email-verified identity through
   staging Auth for each staff member. In a direct database operator session,
   call `haysa_private.enroll_staff(user_uuid, restaurant_uuid, role)`.
   Confirm the audit row and verify a browser manager cannot enroll or
   transfer an identity. Use each user's real access token for application and
   PostgREST checks. Confirm signup metadata cannot assign a staff role and
   that customers cannot update their own role or restaurant. Verify anonymous
   callers, the other customer, and the other restaurant cannot access or
   mutate protected rows. Confirm attendance writes enforce both manager
   authority and the employee's restaurant.
5. Book through the Portal, confirm same-restaurant visibility, seat and
   complete in ServerAI, then verify the customer's notification and review
   through the Portal. Check own-profile helpers and recipe creation with a
   staff JWT, including a valid local recipe and foreign menu and inventory
   inputs. Confirm the reservation triggers still synchronize guest and table
   state and that direct trigger RPC calls are denied.
   Receive stock in two staff sessions and retry one receipt with its
   original request ID. Confirm stock increases once per distinct receipt,
   two movements are visible only within the owning restaurant, and a denied
   or failed receipt leaves neither a stock change nor a movement.
   Place a purchase order and verify stock stays unchanged until a manager
   receives it. Retry receiving in two manager sessions and confirm one
   stock credit, one movement, and one receipt record with the manager ID.
   Verify a second restaurant and regular staff cannot receive that order.
   Reconcile legacy orders manually against their ledgers and physical stock.
   The migration excludes them from the new receiving queue because the old
   form could already have credited stock during placement.
   In the Inventory screen, record a witnessed physical count with a note
   identifying the count sheet or legacy order evidence. For a changed quantity,
   verify one signed movement and one manager audit record. An unchanged count
   records the audit only. Retry the same request and confirm there is no second
   audit record or movement. Race a receipt against a count based on the old
   stock, and verify a stale count refreshes the quantity before operators
   re-enter the count. Confirm direct browser stock and ledger writes are denied.
6. Race two independent customer sessions for the last eligible table at
   the same slot. Verify one allocation commits and the failed request leaves
   no orphaned reservation or side effects. Repeat with waitlist seating
   competing against booking, and verify a different restaurant can allocate
   independently. Capture redacted HTTP outcomes and committed row counts.
   Verify Realtime delivers only permitted changes after reconnect.
   Open a ServerAI POS or kitchen tab and a second restaurant session.
   Verify the owning restaurant sees a committed order or reservation without
   reloading. Disconnect Realtime and verify the 30-second snapshot polling
   recovers state. Reconnect and verify another tenant's writes never load.

The signup candidate pins the fourth mutable search path finding. The
integration candidate pins the three remaining trigger search paths, blocks
browser execution of the trigger functions, and switches the two identity
helpers and recipe RPC to security invoker. Authenticated RPC calls keep their
existing signatures and use the caller's RLS. The legacy recipe body keeps its
existing behavior of skipping ingredients outside the caller's restaurant.

## Disposable PostgreSQL verification

The native test runs the shared fixtures, both Portal candidates, the ServerAI
overlay, and the privilege acceptance report. It uses independent connections
to verify booking contention, independent venue allocation, and atomic
waitlist seating. It also exercises staff completion, customer notifications,
review persistence, and concurrent inventory receipts. The identities are synthetic.

Apply both inventory receipt migrations before enabling the updated ServerAI inventory UI
in staging. The receipt uses invoker RLS and records a manual restock in the
existing movement table. A retry with the same request ID and inputs returns
current stock without incrementing it again. The browser retains the request
ID while the screen is open. Purchase-order receiving covers full deliveries.
Partial deliveries, consumption, and full ledger reconciliation remain open.

Use an empty PostgreSQL 17 cluster listening on loopback. With Docker, from
the repository root after `npm ci`:

```sh
docker run --rm --detach --name haysa-native-pg \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=haysa_native_test \
  -p 127.0.0.1:55432:5432 postgres:17
docker exec haysa-native-pg pg_isready -U postgres -d haysa_native_test
node tests/nativePostgres.mjs
docker stop haysa-native-pg
```

Run the test after the readiness command accepts connections. For a native
installation, create the empty `haysa_native_test` database in a fresh
cluster, use the `postgres` test role, and set `HAYSA_NATIVE_PG_PORT` if
the loopback port differs. Start with a fresh cluster for every run because
role names are cluster-wide. CI runs the same script against a disposable
PostgreSQL 17 service. The Portal-versus-waitlist race passes in both lock
orders locally. Supabase Auth, PostgREST and hosted Realtime still require
separate acceptance.

## HAYSA-Staging integration

### In-app anomaly monitor

Keep the runner disabled until a staging operator provisions an approved
worker login and binds each intended venue in
`haysa_private.anomaly_monitor_routes`. The login inherits
`haysa_anomaly_worker` and has no direct table grants. Configure its
staging pooler host, login, private password and verified CA through
`PGHOST`, `PGUSER`, `PGPASSWORD` and `PGSSLROOTCERT` in the worker
process. After approval, run `node server/startAnomalyMonitor.mjs` from
the development install with `HAYSA_ANOMALY_MONITOR_ENABLED=1`.

The worker verifies staging identity before each bounded tick. It records
one run per venue and completed covers date and retries failed work with
backoff. Five failures move a run to attention. Only in-app manager
notifications are generated. Schedule activation and long-term retention
still need operational approval.

### Supplier dispatch

The Inventory screen lets managers queue a confirmed purchase and inspect
its dispatch status. Queued purchases do not establish supplier receipt or
delivery. The mock tests make no external calls.

For an approved supplier integration, provision a dedicated staging login
with membership in `haysa_supplier_worker`. The staging operator binds the
login, venue and exact supplier name in `haysa_private.supplier_worker_routes`.
Keep database and supplier credentials in the server-side private store.
The worker login needs execution rights on the claim and finish functions
through its role. It has no direct table grants.

Use `server/supplierDispatch.mjs` with a database client and an adapter
configured in the trusted server process. The adapter must support
idempotent submission and authoritative lookup by the dispatch UUID.
An ambiguous or pending response is reconciled before any retry. If a
provider cannot guarantee these semantics, leave its route disabled.
The workflow still needs an approved adapter, sandbox agreement, and
operator handling for cases that reach the attention state.

### Browser Auth smoke test

For the Portal synthetic browser check, start its documented local
synthetic API on port 4400 and synthetic Vite configuration on port 3001,
then run `npm run test:hosted-browser -- --portal-synthetic` from ServerAI.
That mode only permits the two loopback origins and verifies the synthetic
banner before entering fixture phone details. It exercises local profile
persistence without hosted requests or real SMS.

For a local browser startup check without credentials, start ServerAI on
loopback and run `npm run test:hosted-browser -- --preflight`. This mode
blocks non-loopback requests, opens the sign-in form, and creates no users.
It does not cover hosted authentication or cross-app flows.

Run ServerAI on the loopback address `http://127.0.0.1:4173` with the
staging URL and publishable key in its Vite environment. Use a separate
terminal for `npm run test:hosted-browser`. Load
`HAYSA_STAGING_AUTH_ADMIN_KEY` and `HAYSA_STAGING_PUBLISHABLE_KEY` into
that process from the approved private staging secret store. The admin
key belongs only in the runner process. Playwright uses Edge on Windows
and its installed Chromium on other platforms. Debug logging must be off.

The runner uses Supabase Auth Admin to create one randomly named,
email-confirmed `example.invalid` identity. It verifies password sign-in
against the pinned staging URL, denial of access to the unassigned
workspace, persistence across reload, and sign-out. It then deletes the
account and checks that Auth returns not found before reporting success.
The browser is restricted to loopback and the staging origin. If interrupted
or cleanup cannot be confirmed, check the run identifier in the staging
Auth dashboard before starting a new run.

This scenario creates no restaurant or application data. Staff roles,
POS tickets, and cross-terminal sessions need a separate fixture provisioner
with audited venue enrollment and cleanup. Phone OTP needs approved staging
SMS configuration.

### Owner and staff access

The staging operator grants a venue to an existing dedicated, verified
staff Auth identity using `haysa_private.grant_venue_owner(user_id, restaurant_id)`.
Repeat for each approved branch. Ownership is limited to one owner per
venue. An owner selects one active venue at a time. The selection is shared
across the owner's sessions, and ServerAI refreshes the profile when a tab
regains focus.

| Role | Membership permissions |
| --- | --- |
| Owner | List and select owned branches. Invite and manage managers, kitchen users and staff at the selected branch. |
| Manager | Invite and manage kitchen users and staff at the assigned branch. |
| Kitchen and staff | Accept their own pending invitation and use their assigned branch. |
| Customer | Uses Portal access. A Portal customer identity is ineligible for staff or owner enrollment. |

Invitees sign in with a dedicated verified staff identity and share their
account ID with the venue manager or owner. Invitations appear in ServerAI
after sign-in. The system audits invitation, acceptance, suspension and
revocation. Legacy staff assignments and each workspace's resource-level
permission coverage require separate review.

### Direct PostgreSQL access on Windows

The staging MCP endpoint returned “MCP authentication required” after earlier
OAuth refresh responses failed to parse. The direct workflow uses Supavisor
Session pooler on port 5432 and does not require a Supabase CLI or MCP session.

1. Open the Connect dialog for staging project `cpcvfaunevrsmxsdlfqa` and
   copy the **hostname only** from **Session pooler**. Run the following in
   your local Windows PowerShell from the ServerAI checkout. Enter the
   staging database operator password only at the initial hidden prompt,
   then choose a dedicated migrator password and enter it as prompted.
   The operator password is used once and is never saved by the helper.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\supabase\staging\staging-db.ps1 -Action Provision -PoolerHost '<staging-session-pooler-hostname>'
   ```

   The provisioning SQL checks the existing staging migration history, creates
   the role and identity marker, and delegates ownership of orders, stock,
   movements and stock counts. The role cannot assume `postgres`, manage
   roles or databases, bypass RLS, or read managed Auth users. Its other
   reads are limited to the recipe fields and actor membership needed by the
   stock trigger, and migration history. Its schema creation privileges
   cover application objects in `public` and `haysa_private`. Migrations
   that need ownership of other objects require a separately reviewed grant
   from the staging operator.

2. The helper stores the new migrator password through Windows DPAPI under
   `%LOCALAPPDATA%\HAYSA\postgres\staging-cpcvfaunevrsmxsdlfqa`. The
   directory is restricted to the configuring Windows account. Later use on
   that account requires no password prompt. Use `-Action Configure` with
   the same hostname if the database role already exists and you only need
   to save its credential. `-PsqlPath` can select a stable PostgreSQL 17
   installation if the portable client was cleaned out of the temp directory.

3. Use the same script with `-Action Check`, `History`, `Rehearse`,
   `Apply`, or `Accept`. `Apply` first runs the same migration and
   postconditions inside a transaction that rolls back. Its second
   transaction verifies the TLS-routed project and restricted login again,
   takes a migration lock, checks the Supabase history and direct migration
   checksum, and commits the schema and history together. `Accept` is a
   read-only catalog and privilege check. The direct history lives in
   `haysa_staging_ops.migration_history`, separate from Supabase-managed
   history. The rehearsal covers rollback before commit. Preserve a staging
   recovery point before migrating any future data-bearing changes.

For behavioral acceptance after applying the candidate, run
`node --import tsx tests/hostedRecipeStock.mjs` with an approved pair of staged managers
whose synthetic emails end in `@example.invalid`. They must belong to
different venues. Use a fresh synthetic venue named with the prefix
`Synthetic` and containing a single-ingredient recipe. Supply its venue,
menu item and ingredient IDs in `HAYSA_RECIPE_TEST_VENUE`,
`HAYSA_RECIPE_TEST_MENU` and `HAYSA_RECIPE_TEST_STOCK`. Supply the two
fixture emails in `HAYSA_RECIPE_TEST_MANAGER` and
`HAYSA_RECIPE_TEST_OTHER_MANAGER`, the shared fixture password in
`HAYSA_TEST_PASSWORD`, and the staging publishable key in `HAYSA_TEST_KEY`.
The check uses the hosted Auth API and cancels its synthetic orders after
testing. Phone OTP remains blocked pending staging SMS configuration.

### Hosted application baseline and first acceptance

The private production archive reports PostgreSQL 17.11 and contains 17
application tables. Its archive listing contains no table data, sequence
state, subscriptions or foreign-server objects. The catalog records the
managed Auth signup trigger and five Realtime members. The baseline was
rehearsed on disposable PostgreSQL 17.12 with synthetic managed Auth
definitions. Staging retained its own managed schema and default ACLs.
The verified empty staging catalog served as the starting recovery
checkpoint. The baseline, the two Portal candidates and the six ServerAI
candidates committed together in staging migration `20261129205147`.
The transaction ran the privilege acceptance report before commit and
would roll back on any finding. No managed backup restore was exercised.

Hosted PostgREST exposed a difference in managed Auth privileges. Hosted
`postgres` could read the required Auth columns but could not delegate
`USAGE` on the managed `auth` schema. Apply
[`serverai-portal-auth-bridge.sql`](../supabase/staging/serverai-portal-auth-bridge.sql)
after stock reconciliation. It limits Auth lookups to the requesting
identity and its verified phone, and revokes the Portal role's direct
Auth column grants. Staging now uses this bridge.

Run `node tests/hostedStaging.mjs` with the verified project's publishable
key, synthetic Auth fixture password, unique ten-character fixture run
suffix, and synthetic restaurant UUID in `HAYSA_TEST_KEY`,
`HAYSA_TEST_PASSWORD`, `HAYSA_TEST_RUN`, and `HAYSA_TEST_RESTAURANT`.
Provision four synthetic identities named
`acceptance-<suffix>-<index>@example.invalid`. Indices zero and one are
preverified phone customers. Indices two and three are email-verified
managers enrolled at separate synthetic restaurants. Enable the tested
restaurant for bookings and provide exactly one eligible table for the
test slot. Real hosted Auth JWTs, PostgREST, reservation contention,
cross-tenant reads, Realtime delivery, staff completion, customer
notifications and review passed. Signup with a reserved test email was
rejected by hosted Auth, so the fixture used preverified accounts.
Staging Phone Auth is disabled. Delivery-provider and browser acceptance
remain open. One concurrent Portal booking and staff waitlist race also
produced exactly one allocation.

Hosted stock receipt replay, physical count reconciliation, and purchase
receiving with concurrent retries passed. The other restaurant's manager
was denied access. The loopback forecast
and covers CSV API used the real hosted manager JWT and 84 days of staged
synthetic reservations. It returned a forecast and CSV for the owning
manager, rejected a cross-tenant request, and returned insufficient
history for the empty venue. No forecast service was deployed.
The four test login accounts and two fixture venues were disabled after
acceptance.

Apply `serverai-partial-receiving.sql` after stock reconciliation. Staging
accepted the migration, and a rollback-only smoke test verified partial
receipt, same-request retry, and final delivery against its UUID purchase
keys. The receiving queue displays the remaining quantity. Each confirmed
delivery creates an audited stock movement, and over-delivery is refused.
The original full-receipt RPC remains valid for orders with no partial
deliveries.

Apply `serverai-order-consumption.sql` after partial receiving. Staff can
set per-serving amounts in the menu's recipe editor using each stock item's
recorded unit. The first transition to Served or Completed deducts all
configured ingredients atomically. Orders without menu IDs, and menu items
without a recipe, create no stock movement. Stock shortfalls block the
transition; correct or receive stock before retrying. Only a manager can
cancel a terminal order and reverse the actual saved quantities. The
reconciliation report summarizes net movements and recipe usage over the
last 30 days alongside the most recent physical count. The report does
not establish opening stock or replace venue counts.

The candidate passed a disposable restore of the reviewed application
schema, including a 0.003-unit deduction and exact reversal. The saved
staging-only login verified project `cpcvfaunevrsmxsdlfqa` and all three
Supabase migration records. The recipe migration passed a rollback
rehearsal, committed through direct PostgreSQL, and passed the hosted
catalog and privilege checks. On 2026-12-02, two temporary hosted managers
verified exact 0.003 kg deduction, shortfall protection, duplicate
completion and reversal, foreign-tenant read and write denial, and
reconciliation and CSV values. The ledger contained one deduction and
one reversal with a net of zero. Cleanup removed both venues and their
fixture records and revoked both synthetic accounts before deleting them.
Readback showed zero remaining fixture venues, users, profiles, identities,
sessions, and orders. Staging SMS configuration is still required for
browser OTP.

The manager can download the displayed reconciliation report as CSV.
The export retains signed quantities and blank physical counts, and
quotes ingredient names and units for safe spreadsheet use.

Cross-terminal inventory updates invalidate the inventory snapshot. The
browser rereads stock under tenant RLS. Focus, reconnect, and 30-second
polling also refresh the snapshot. Use two hosted staff sessions to observe
an ingredient deduction and reversal without reloading either page.

Apply the kitchen order write guard with
`staging-db.ps1 -Action Apply -Migration KitchenOrders` after the recipe
migration. The runner checks the authenticated project and role, rehearses
the change with rollback, and verifies the trigger and direct function
permissions before commit. A kitchen account may mark active lines
complete and record the Ready transition while the existing tenant
policies continue to filter orders. Creating or cancelling tickets and
overwriting prices, quantities or payment details requires a non-kitchen
role. For a reviewed staging rollback, remove the trigger and function
together with a compensating migration and preserve the migration record.
Staging accepted the migration after a rollback rehearsal. A separate
rollback-only SQL acceptance check created two synthetic venues and a
disabled kitchen identity. The same-venue Ready transition succeeded,
the price change was denied, and the other venue's write affected zero
rows. No fixture rows persisted. Hosted browser acceptance remains open.

To evaluate forecasts offline, run
`python server/forecast/backtest_covers.py <daily-covers.csv> --days 14`
with the pinned Python environment. Export at least 98 consecutive daily
totals for one venue. Each evaluation day uses only its prior 84 days.
The report compares MAE and RMSE against last week's observed covers and
lists how often the served model selected each method. A synthetic
weekly series checks the evaluator but does not establish venue accuracy.

On 2026-11-29, authenticated SQL through `haysa-staging` returned the
`postgres` role on PostgreSQL 17.12. Its project URL matched
`cpcvfaunevrsmxsdlfqa`. The catalog contained managed Auth tables, zero
Auth users, zero public application tables, zero public Realtime publication
members, and no application migrations. A reviewed, schema-only shared
baseline and staging recovery point are prerequisites for applying the
candidates. The synthetic test fixtures omit hosted schema and trigger details.

A second read-only preflight confirmed that staging has `auth.uid()`, the
`supabase_realtime` publication, and `btree_gist` available. The connected
role has CREATE on `public`, CREATEROLE, and TRIGGER on `auth.users`. The
catalog still lacks all 17 expected application tables, both validated Auth
foreign keys, the legacy signup trigger, and four required Realtime members.
The two Portal candidate files match the ServerAI fixture copies at Portal
`f78fcb9` after normalizing line endings. Production's read-only MCP is
configured locally but its tools are absent from the active session. An
unauthenticated MCP initialization returned HTTP 401 with an OAuth
challenge, and the dashboard requires sign-in. A production schema-only export with the
supplemental managed-object metadata above is needed for the rehearsal.

The designated staging ref is `cpcvfaunevrsmxsdlfqa`. Verify that the
`haysa-staging` connection returns that project's URL and that the
production connection returns `llavoxzbtriwkecdqpns` before executing
SQL. Run the catalog preflight separately on both connections and compare
the required relations, validated identity foreign keys, trigger signatures,
and constraints. If staging is a fresh Supabase project, install the
reviewed shared schema-only baseline first. Use synthetic accounts and rows
created in staging, including Auth identities created by its own Auth service.

For local acceptance, set `VITE_SUPABASE_URL` to
`https://cpcvfaunevrsmxsdlfqa.supabase.co` in each app's ignored local
environment file. Set `VITE_SUPABASE_ANON_KEY` to that project's publishable
key in both apps. Enable `VITE_CUSTOMER_API_ENABLED=true` in the Portal's
local staging session after the migration and negative RLS checks. Use
separate local ports and browser profiles for manager and customer sessions.

Install the pinned Python environment from `server/forecast/requirements.txt`.
Start `node server/startForecast.mjs` with `HAYSA_STAGING_PROJECT_REF`,
`HAYSA_STAGING_PUBLISHABLE_KEY`, and optionally `HAYSA_FORECAST_PYTHON`
pointing to the virtual environment interpreter. The API listens at
`127.0.0.1:4315` and Vite routes forecast requests to it. The API accepts
only the configured staging ref and a publishable key, and forwards the
user JWT so PostgreSQL enforces manager membership and tenant RLS. For any
later approved hosted test, configure a same-origin reverse proxy for
`/api/forecast` and `/api/daily-covers`.

As a manager, verify the CSV contains only completed, dated reservation
party sizes for that restaurant, grouped by scheduled day in Asia/Kolkata.
Walk-ins and undated legacy rows are outside this metric. Verify another
restaurant's ID, an expired token, regular staff and customer identities
are denied. The forecast needs observations on each of the 84 days through
yesterday. A day with no reservation rows lacks a confirmed count. The
worker uses the recovered Random Forest and seasonal baseline from Portal
commit `f78fcb9`, selecting by holdout MAE. Its result is a one-day
estimate for completed-reservation covers. The holdout MAE is an error
measure. Test insufficient history first, then add a clearly synthetic
84-day series before testing a successful staged prediction. Verify model
failure leaves the dashboard available and shows a recoverable error.
## Kitchen ticket revision rollout

`supabase/staging/serverai-kitchen-revisions.sql` requires the existing
kitchen workspace and an authorized staging operator. Rehearse with the
native PostgreSQL 17 suite. Verify the staging project identity outside
the SQL session guard, save a recovery point, and schedule the transactional
migration with the matching ServerAI build. The new column backfills all
orders and takes a table lock. Check its impact against staging before
choosing the installation window. Reload the PostgREST schema cache if it
has not picked up the revised RPC signature after commit.

Run `supabase/staging/kitchen-revisions-acceptance.readonly.sql` and expect
zero rows. With approved staging accounts, use two kitchen terminals on the
same synthetic ticket. Commit a line action in one terminal, submit the
other terminal's prior revision, and verify that it refreshes without
overwriting the committed line. Verify a foreign venue cannot access the
ticket and that no stock, payment or loyalty records changed.

Keep kitchen writes paused if migration or post-install checks fail.
An aborted SQL transaction leaves the prior schema intact. For a
post-commit recovery, coordinate application rollback and database
recovery with the authorized operator using the verified recovery point.
The legacy write signature is disabled by this migration.

## Voucher integrity regression acceptance

The native PostgreSQL 17 harness runs tests/voucherIntegrity.mjs after the
existing loyalty candidates. It uses separate customer and manager
connections to test concurrent same-offer requests, balance contention,
honor/refund lock ordering, simultaneous honoring, rolled-back refund and
actual termination of an uncommitted issuing connection. It also checks
cancelled visits receive no points and simultaneous completion awards once.
All identities, offers and points in these tests are synthetic.

The manager desk browser check runs node tests/voucherDeskBrowser.mjs.
It builds the real component through a test-only entry and uses intercepted
loopback RPCs. It checks confirmation/cancellation, reconciliation refresh
after response loss, idempotent replay, refunded/expired status and venue
switching. The regular production build excludes that test entry.

These new scenarios require no hosted migration and do not change approved
earning, refund, payment or expiry rules. Retain the existing operator
installation and read-only acceptance gates for all pending candidates.

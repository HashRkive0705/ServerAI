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

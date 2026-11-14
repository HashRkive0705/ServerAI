# Shared database staging checkpoint

The Portal SQL at bea61d93be3c2b4c4485c9baa91587597bb0ced4 owns safe signup,
membership immutability, customer ownership, and customer RPCs. The three
unaltered copies under tests/fixtures pin that contract for CI. Their Git blob
IDs are 8280bee03615645b9b6a83184bd33790d5477cce (schema),
21e50c3b09523f1c821cca8ef47c01062d829c18 (first migration), and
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

The overlay closes direct public access to guests, attendance, orders and
waitlist, and confines staff reads and writes to their restaurant. Attendance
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
four operational tables before any launch decision.

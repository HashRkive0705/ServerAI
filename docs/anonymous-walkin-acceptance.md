# Anonymous walk-in arrival acceptance

Candidate: `supabase/staging/serverai-anonymous-arrivals.sql`. This is not an
installation record. No hosted staging or production SQL was executed for this
milestone. The existing operator runbook and original pending migrations remain
unchanged. Review this additional candidate separately, after the reservation
order link and persistent walk-in candidates and their sandbox dependencies.

The existing private visit table is reused. No duplicate customer, reservation,
order, loyalty or payment tables are introduced. Named waitlist arrivals retain
their existing record; direct anonymous arrivals require no waitlist entry,
name, phone, email, customer account or consent. Their order display name is the
literal `Walk-in party`. No account-linking endpoint or loyalty entitlement is
introduced. Later identification requires a separately reviewed, verified process.

Floor staff use Seat an anonymous party, select a table and party size, and open
the existing linked POS. Its existing readonly customer/table fields retain the
visit association. Generic new tickets for an active walk-in table are rejected
when the visit link is absent. Existing ticket retries preserve their original
identity. A legacy occupied table without a verified visit cannot be adopted.
An authorized operator must reconcile those legacy records first.

Each terminal records an opaque request UUID, party size and table locally,
scoped to venue and staff. No guest data or credential is stored. The server
persists every request alias. Concurrent starts at the same active table resolve
to one visit. Retries retain that visit through table moves, closure, and reuse of
the former table. The operator must close the preceding party before seating a
new party; the system cannot infer whether a physically present party changed.
Transient failures preserve the request. A full reload can recover it by choosing
the same table and size. A late response cannot reopen a previous venue's order.

The candidate records party size for existing waitlist visits, validates positive
sizes, locks authorized membership and serializes seating with reservation/table
allocation. Existing move, cancellation, immutable order identity, inventory and
sandbox payment protections remain active. Completion is operational closure,
not an assertion of real-world payment settlement. Anonymous completion creates
no customer loyalty award.

## Verified locally

Native PostgreSQL 17.12: competing terminals; stable request aliases; recovery
after moves and table reuse; changed-input rejection; undersized table rejection;
foreign venue, customer and kitchen denial; immediate role-change denial;
private-table grants; detection of an intentionally introduced anonymous grant
in the read-only report; omitted order-link rejection; legacy occupied-table
rejection; multiple orders; immutable linkage; completed/cancelled transitions;
rollback/retry; no anonymous loyalty. Existing native visit reconciliation,
reservation, inventory, voucher and sandbox ledger scenarios are retained.

Headless Chromium: original-request recovery after committed/lost response and
reload; scoped session storage; closed response handling; stale venue response
rejection; no JavaScript errors. The full-workspace floor/POS/kitchen scenario also loses both the arrival
response and the committed ticket response, retries the same visit/request and
order identity, verifies one saved ticket and no customer/reservation link,
and reaches the kitchen. Its existing role-change and membership-removal
checks remain intact. This additional coverage receives no second backlog
reduction. Browser transport is isolated
and synthetic; it is not hosted Auth or Realtime acceptance.

## Compatibility and hosted verification still required

Verified against repository candidates, not fresh hosted metadata: table IDs are
text; restaurant and actor IDs are UUIDs; waitlist size is a positive integer;
profiles supply current restaurant/role membership; floor authorization uses the
reviewed private helpers. No anonymous visit is a customer-profile relationship.
The new candidate deliberately refuses drift in the move/order guard definitions
rather than guessing how to rewrite an unknown installed function.

The operator must verify actual constraints, role grants, helper ownership,
empty search paths, existing active/legacy parties, historical waitlist sizes,
trigger order and reservation allocation locks. Review the backfill and a recovery
point before installing candidates in dependency order. Preserve visits, request
aliases and order links during coordinated app/database recovery. Run the
catalog-only security acceptance and real two-tenant staff/customer/kitchen Auth
matrix, staff suspension, reconnect, multiple-terminal and cross-app tests after
installation. Preserve kitchen billing privacy. No live payment, SMS or worker
configuration is implied. Fresh Supabase metadata access remains unavailable
because the connector's OAuth refresh failed; this must be repaired normally.

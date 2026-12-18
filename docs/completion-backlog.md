# HAYSA completion backlog

ServerAI development branch: codex/haysa-completion. The cloud branch
dev/haysa-management-persistence and commit 492c42b were absent from the
fetched ServerAI refs. Customer Portal baseline: codex/portal-stabilization
at edd0a06. Its two SQL candidates match the ServerAI fixture copies and
own the customer RPC and Auth provisioning work. Its 59 checks passed,
including synthetic HTTP and UI flows. It also contains the recovered
Random Forest forecasting pipeline under `ml/`.

| Priority | Work | Owner | State | Remaining hours | Dependency and exit criteria |
| --- | --- | --- | --- | ---: | --- |
| Critical | Recover cloud work and reconcile contract | Shared | Portal source and SQL reconciled; original cloud ref unavailable | 9 | Obtain original Git bundle only if it contains additional unmerged work |
| Critical | Fresh metadata and isolated staging | Shared | Reviewed schema-only export rehearsed in PostgreSQL 17 and applied atomically with security candidates on cpcvfaunevrsmxsdlfqa | 0 | Preserve the private archive and the migration run record |
| Critical | Signup, role and tenant security | Shared | Hosted SQL verified the projected kitchen feed, restricted writes, foreign-venue denial and immediate suspension. Legacy manual stock receipt now requires management | 4 | Complete endpoint review and hosted browser role matrix |
| Critical | Shared grants and RLS | Shared | Native PostgreSQL also verifies that a seated party's name is visible only to staff with access to that venue's floor | 8 | Complete the remaining resource audit and verify role changes with real browser Auth |
| Critical | Type checks, dependencies and CI | Both apps | ServerAI clean install and both GitHub Actions jobs passed on 83c9bed. Portal 2316661 passed a clean install, source scan, 57 tests, type checking, build and dependency audit | 8 | Maintain CI evidence on both development branches |
| High | POS and KDS persistence | Shared | POS and Order Details show the saved ticket total. The downloadable order summary records the saved total, order and payment status, table and staff display name | 2 | Verify hosted POS and KDS across separate authenticated terminals and obtain approved tax, service charge and discount rules before producing fiscal invoices |
| Critical | Reservations, seating and waitlist | Shared | Hosted booking and waitlist contention, staff completion, customer notifications and review passed | 11 | Complete browser acceptance |
| Critical | OTP and hosted Realtime | Shared | Portal explains verification throttling and synthetic Chromium verified recovery. Staging Phone Auth is disabled | 36 | Configure approved staging Phone Auth and provider, then exercise OTP, reconnect and other scoped events |
| High | Menu and stock | ServerAI | Tagged receipts, lot balances, expiry, spoilage and lot history are implemented. Hosted recipe use and reversal follow the tracked lots | 5 | Verify browser flow and cross-terminal updates, reconcile opening stock, and add audited lot assignment for legacy stock |
| Critical | Cross-app acceptance, release and pilot | Shared | Walk-in seating creates a persistent anonymous visit. PostgreSQL and Chromium cover linked orders, table changes, closure, cancellation and visit-level sandbox reconciliation | 50 | Authorized operator installs the rehearsed migrations. Verify hosted two-tenant browser acceptance, monitoring, rollback, privacy and pilot checks |
| Medium | Staff lifecycle and payroll | ServerAI | Owners and managers can configure the attendance time zone, export historical date ranges and close overnight shifts against their start date | 34 | Browser validation, legacy staff transition, concurrent shift starts, reporting corrections and approved payroll rules |
| Medium | Procurement and recipe consumption | ServerAI | Hosted recipe deduction, shortfall protection, retries, reversal, tenant isolation, reconciliation and CSV passed. Synthetic fixtures removed | 0 | Preserve staged evidence and reconcile legacy orders under the venue stock work |
| Medium | Payments and refunds | Shared | Manager-only sandbox recovery review shows scoped terminal deliveries and next actions. A mock sink preserves newer incident state on late replay | 10 | Approve provider adapter, sandbox credentials, refund and reservation deposit rules. Verify isolated provider recovery, operational ownership, and an approved alert sink |
| Medium | Messaging, loyalty and reviews | Shared | Manager drafts, owner approvals, opt-in unused voucher refunds and venue reconciliation passed hosted SQL acceptance | 47 | Approve live commercial policies, resolve used or expired voucher exceptions, complete hosted browser acceptance, and verify delivery and moderation |
| Low | Directory and gateway | Portal | Partial | 24 | Verified listings, maps and ecosystem URLs |
| Medium | Reporting and machine learning data | Shared | The Portal discloses exactly which session data the JSON download includes. Guest Relations distinguishes directory profiles from verified customer metrics | 46 | Verify hosted exports and reconcile payment-date and consumption reporting |
| Medium | Forecasting and model serving | Shared | Offline covers evaluation compares disjoint holdouts and checks an explicitly supplied MAE threshold | 43 | Evaluate authorized venue histories. Approve alert thresholds and order-level evaluation |
| Medium | Recommendations, segmentation and anomalies | Shared | Manager request rediscovery and Portal expiry are locally verified. Read-only post-install catalog checks cover consent and sandbox role grants | 24 | Rehearse and install the manager status migration through an approved staging operator. Verify both interfaces with isolated hosted accounts. Approve disclosure scope and verify attributable records before displaying balances or spend |
| Medium | Grounded assistants | Shared | ServerAI assistant limits replies to current-venue records. Intelligence shows loaded reservation counts, actual stock against minimums and the manager covers forecast | 30 | Evaluate with operators; extend sales, reporting and role-scoped assistance |
| Low | Full-product acceptance and documentation | Shared | ServerAI workspace routes are lazy-loaded | 19 | Complete browser performance, recovery and release readiness checks |

Estimated remaining engineering effort is **410 hours** across both apps
and shared services. This excludes time waiting for test-provider availability.

## Execution checkpoint

The estimate moved from 414 to 410 hours for direct anonymous arrivals without
waitlist/customer records, persistent per-terminal request aliases, linked POS
entry, reload/venue recovery, and native concurrency/privacy acceptance. This is
additional to the six-hour walk-in foundation credited below; none of that work
is counted twice. Cross-app acceptance moves from 54 to 50 hours. Shared grants
and RLS remains eight hours because fresh hosted metadata and real Auth role
acceptance remain outstanding. The new anonymous-arrival SQL candidate needs
separate operator compatibility review; it has not been installed remotely.
See `docs/anonymous-walkin-acceptance.md` for assumptions and evidence.


The estimate moved from 420 to 414 hours after the persistent walk-in
candidate, linked POS workflow, and manager visit reconciliation passed.
The database serializes seating and table moves with reservation
allocation, binds orders to the visit and original table, rejects direct
table release while a walk-in is active, and retains existing order and
payment accounting. Completion requires terminal operational orders.
Cancellation requires orders to be cancelled through the existing
workflow. Anonymous visits do not enter the identified-customer loyalty
ledger. Native PostgreSQL verified replay, venue denial, two captured
order amounts without duplicate counting, cancellation and table release.
Chromium verified the linked draft and table move. The manager
reconciliation RPC also supports reservation visits.

The fifth staging candidate is `supabase/staging/serverai-walkin-visits.sql`.
It requires the four earlier candidates, including reservation order
links and the sandbox ledger. Use the authorized staging operator and
recovery point, then rehearse this transaction with the native suite.
It wraps the installed seating RPC, adds a private RLS-protected visit
table, and adds an order link and guarded floor mutation RPCs. Coordinate
the ServerAI build with the install. Existing occupied walk-ins without
a verified visit are intentionally blocked from linked ordering until
an operator reconciles their identity. Post-commit recovery must preserve
new visits and links through coordinated recovery of the database and app.

The estimate moved from 422 to 420 hours after the manager voucher desk
gained a review/confirm step and refreshes reconciliation after uncertain
responses or already-used retries. Headless Chromium simulates a committed
use with a lost response, recovers it without a second honor, and verifies
refunded/expired status, cancellation before use and clearing the review on
venue switch. A foreign venue receives no successful use. PostgreSQL 17
also verifies concurrent completion of one visit creates one loyalty award.
No business policy or hosted schema changed. Hosted browser and live
provider acceptance remain pending. The original 429-hour checkpoint has
therefore decreased by four hours for concurrent reservation-linking work,
three for new native voucher integrity scenarios and two for desk recovery.


The estimate moved from 425 to 422 hours after native voucher integrity
acceptance on a fresh disposable PostgreSQL 17.12 cluster. Two concurrent
issuance requests return one voucher, competing offers cannot overdraw one
balance, and honor/refund races have one committed outcome in both orders.
Concurrent honoring returns used/already_used, a rolled-back refund permits
one later reversal, and terminating an uncommitted issuer connection leaves
no voucher or debit before a safe retry. Cancelled visits earn no points,
foreign customers cannot refund or view vouchers, and another venue cannot
honor them. These checks extend existing sequential coverage without changing
loyalty policy or installing any hosted migration.


The estimate moved from 429 to 425 hours after the reservation-linked POS
candidate and browser workflow passed. The database validates the seated
reservation and table under row locks, retains the original association,
rejects foreign reads and stale table writes, and allows multiple orders
and exact retries. Existing sandbox binding and loyalty-on-completion
rules remain authoritative. Native PostgreSQL verified duplicate payment
registration rejection and one loyalty award for two orders. Walk-in
orders still need persistent visit identity. Hosted verification and
commercial billing rules remain open.

The fourth staging candidate is
`supabase/staging/serverai-reservation-order-links.sql`. Apply only after
the three existing candidates with the authorized staging operator and a
recovery point. It requires ownership of orders, reservations and tables,
CREATE on the function schema, and the installed kitchen workspace.
Rehearse with the native PostgreSQL suite, and verify synthetic seated
reservations, table movement, immutable order links, foreign-role denial
and duplicate payment and loyalty handling before enabling the new
reservation-order workflow. The migration is transactional and adds
nullable foreign keys, a scoped index and a trigger. A pre-commit failure
rolls back the whole candidate. For post-commit recovery coordinate the
matching app rollback and the database recovery point with the operator,
preserving any newly recorded visit links.

The estimate moved from 431 to 429 hours after staff could open a POS
draft from a seated party's table. Chromium verified the prefilled guest
and table, submitted the order and observed it in the kitchen. Native
PostgreSQL verified that foreign venue staff, customers and kitchen-only
accounts cannot read the seated party's waitlist name. Linking the order
to a completed visit remains open.

The estimate moved from 433 to 431 hours for waitlist and table refresh
after an uncertain seating response and a single executable catalog
check covering all three staging candidates. Chromium confirmed the
occupied table and removed the seated party from the queue after a lost
response. Disposable PostgreSQL 17 verified that the catalog check
rejects missing kitchen migration history and a disabled revision trigger.

The estimate moved from 435 to 433 hours for new Portal consent recovery
work on codex/portal-stabilization at 47b4cff. Delayed previews and approvals
cannot restore an invalidated review after focus or expiry. Headless Chromium
holds responses to verify both cases and failed revocation followed by retry.
The Portal's 58 tests, isolated PostgreSQL/API checks, type checking, production
build and secret scan passed. Its critical Vite advisory was resolved within
major 8 and npm audit is clear. The new Chromium check is prepared in Portal
CI. The Portal commit is local, pending separate push approval. No new remote
Portal CI result is claimed. Existing schema and security work was not credited
again. Hosted consent and role acceptance remain open.


The estimate moved from 437 to 435 hours after coordinating the three
staging candidates in one operator procedure and verifying the kitchen
failure and recovery paths in Chromium. A missing feed clears the prior
snapshot and offers a retry. A feed without revisions allows ticket reads
while disabling kitchen writes. Hosted installation and two-tenant
browser acceptance remain pending.

The estimate moved from 440 to 437 hours after kitchen-only writes began
matching an opaque ticket revision under the order lock. PostgreSQL 17
rehearsed the migration and verified concurrent completion, line reorder,
quantity and total conflicts, cross-venue denial and unchanged stock,
sandbox payment and loyalty records. Headless Chromium verified refresh
and an explicit retry on the revised line. The floor workflow also checks
the saved amount before line completion or dispatch. The reviewed staging
candidate disables the legacy write signature and requires a coordinated
operator installation with the matching app build. Hosted acceptance
remains pending.

The estimate moved from 442 to 440 hours after floor order progression
started matching saved line items before marking an order Ready or Served,
and matching the saved order total before serving. Headless Chromium
verified that independent item and total changes refresh the order and
require another action. PostgreSQL 17 verified that a manager's concurrent
edit rejects the stale serving attempt, leaves stock unchanged, and
deducts the revised recipe quantity when staff serve the reviewed order.
Hosted browser acceptance and stale line identity on the projected
kitchen-only RPC remain open.

The estimate moved from 444 to 442 hours after cancellation began matching
the saved payment status as well as venue, order and order status.
PostgreSQL 17 verified that a pending payment committed by a concurrent
transaction invalidates the cancellation without reversing stock. Headless
Chromium verified refresh after that conflict, explicit cancellation
confirmation with a separate refund notice, and removal of ticket-price
controls after a simulated manager-to-staff role change. Refund policy and
hosted provider acceptance remain open.

The estimate moved from 446 to 444 hours after replacing hard-coded order
detail surcharges and the simulated print action with the saved order amount
and a downloadable operational summary. Headless Chromium verified the
displayed and downloaded amounts, table, and recorded unpaid status.
PostgreSQL 17 verified concurrent POS inserts at two venues, acceptance of
the corresponding saved decimal totals in sandbox registration, and
rejection of a mismatched amount and cross-venue binding. Commercial
tax, service charge, discount and fiscal invoice rules remain open.

The estimate moved from 448 to 446 hours after replacing fixed POS tables
with venue records and aligning the displayed ticket total with the amount
saved on submission. The order uses the signed-in staff display name.
Headless Chromium switched venues, verified that the prior selection
cleared, submitted the selected table and displayed total, and confirmed
the table on the kitchen ticket. PostgreSQL 17 verified that two staff
identities could read only their own venue's table rows. Hosted
cross-terminal verification remains pending.

The estimate moved from 450 to 448 hours after ServerAI staff status
updates began checking the reservation version alongside venue and status.
Headless Chromium verified that a stale seating action refreshes the table
and party details and requires an explicit retry. PostgreSQL 17 verified
that a concurrent customer edit prevents a stale staff write, that another
customer cannot cancel the booking, and that the owner's cancellation
releases the table for another customer without exposing the replacement
booking. Hosted cross-app acceptance remains pending.

The estimate moved from 452 to 450 hours after headless Chromium exercised a
stale kitchen-line write, refreshed the committed line from another
terminal, retried without overwriting that line, and recovered a committed
serve operation after losing the response. A simulated membership removal
closed the workspace on focus without exposing the open ticket. The
browser test uses an intercepted local API and now runs in ServerAI CI.
PostgreSQL 17 separately verified the staff and venue checks, one stock
movement for the serving request and retry, and no loyalty entry until
reservation completion. Hosted browser acceptance remains pending.

The estimate moved from 453 to 452 hours after PostgreSQL 17 verified that
an interrupted reservation rolls back, replaying its request key emits one
submission notification, and a rolled-back kitchen update leaves a second
terminal's committed line intact while another venue can update its own
ticket. Retrying the rolled-back line preserves the second terminal's
completion timestamp. The workspace refreshes orders after failed or
conflicting status and kitchen-line writes. All 76 ServerAI tests, type
checking and the build passed.

The estimate moved from 456 to 454 hours after the new composed PostgreSQL 17
workflow passed. It verified staff seating and completion, foreign-venue
denial, POS retry behavior, projected kitchen tickets, ingredient deduction
and cancellation reversal, sandbox capture reporting, a single loyalty
award on repeated completion, and immediate denial of verified visits after
consent revocation. ServerAI passed 76 unit tests, type checking and build.
Customer Portal at 21ff2fc passed 58 checks, the source secret scan, type
checking and build. The estimate then moved from 454 to 453 hours after
headless Chromium verified restaurant discovery, reservation creation,
denial of a staff update from another venue, authorized staff seating and
completion through the synthetic API, the visible completion notification,
and booking isolation after account switching. Hosted acceptance remains
in the estimate.

The candidate manager recovery review returns up to 50 terminal
deliveries by authorized venue, merchant, provider and currency. Each
entry has a bounded next action and the response excludes signed
payloads, body digests and customer or payment identifiers. Native
PostgreSQL checks scope and field access. A local mock alert sink
verified that replaying an older open snapshot does not reopen a newer
cleared incident. No sink was configured outside the test.

Offline covers evaluation compares served and weekly-baseline MAE
across disjoint observed windows. It rejects overlap and only flags
threshold exceedance when a threshold is explicitly supplied.
Synthetic validation used equal four-day holdouts. The public YAZ
evidence and serving policy remain unchanged.

Synthetic Chromium signed in a second customer after the first signed
out in the same browser context. The second profile loads and the first
account's consent stays unavailable. Consent RPCs were mocked and
scoped to the fixture's authenticated session. Hosted ownership
acceptance remains pending approved staging Auth Admin access.

Sandbox recovery records each attempt and adds only a bounded failure
reason, without storing SQL error text or provider payloads. The merchant
report groups terminal failures within the authorized venue and currency.
Native PostgreSQL verified that a lock timeout and successful retry leave
two private attempt records. The local alert contract queries a fixed
sandbox merchant through a manager-scoped connection, emits a redacted
open or clear snapshot, and requires sink acknowledgment. The future sink
must upsert idempotently by incident key and ignore older snapshots.
No alert sink or live worker was configured.

The offline evaluator now adds sample counts, nearest-rank p90 and maximum
absolute error for the served model and weekly baseline. Synthetic
validation verified that an isolated spike appears in the maximum.
The existing public YAZ comparisons and serving policy remain unchanged.

Sandbox merchant reconciliation reports exact captured, refunded and net
minor units by authorized venue, provider, merchant and currency. It
separates due, deferred, rejected and exhausted deliveries and flags
terminal items for review. Pending payments are counted without assuming
a lateness threshold. Native checks use two venues sharing a merchant
and multiple currencies. The explicit recovery runner pins a trusted
sandbox configuration and enforces batch limits. There is no scheduled
worker, notification delivery, or live provider connection.

Offline covers validation can end on an explicit observed date. A
synthetic check changed observations after the cutoff and verified the
metrics stayed identical while the input fingerprint changed. The
serving policy and 588 public YAZ item-day comparisons are unchanged.
Real venue validation still requires authorized, attributable histories.

The sandbox adapter returns a queued acknowledgment only after a
verified delivery is durably recorded in the recovery queue. The queue
stores normalized evidence and a body digest. A bounded, explicitly
invoked recovery batch processes one merchant and commits ledger replay
and queue status together. Database checks cover duplicate delivery,
changed evidence, cross-merchant exclusion, rollback, retry backoff and
preventing late pending events from reversing a paid state. No worker
was scheduled. The hosted payment ledger remains unapplied.

The [post-install catalog test](../tests/hostedCandidateCatalog.sql)
checks the staging identity, migration history, consent and reporting
grants, private table RLS and the NOLOGIN worker roles. It was verified
on the isolated PostgreSQL fixture. Hosted acceptance awaits an approved
staging operator. Reservation amounts and approved refund rules remain
external dependencies. The public YAZ evidence and serving policy are
unchanged.
Loopback Chromium passed ServerAI pre-authentication workspace isolation
and synthetic Portal consent and account recovery.

The [staging installation procedure](staging-candidate-installation.md)
documents operator privileges, project checks, rollback rehearsal,
recovery and synthetic acceptance. The restricted connection and hosted
database were not changed.

The sandbox registrar now locks and validates an unpaid same-venue order
against its exact persisted total in INR minor units. A second provider
payment ID cannot be registered for the same order. Exact replay returns
the established binding, including after a refund. Native PostgreSQL
checks include interrupted registration rollback, cross-venue and amount
denial, currency mismatch, cancelled orders, receipt recovery and
duplicate events. Reservation payment registration still needs a trusted
charge amount and approved deposit rules. No provider was contacted.
Synthetic Chromium verified that reloading a signed-out Portal profile
sends no consent RPC requests.

The actual starting heads matched ServerAI `6569b1a` and Portal
`d11cb34`. The saved TLS connection verified staging
`cpcvfaunevrsmxsdlfqa`. Catalog and history checks found
`haysa_guest_identity_consent` installed, its dependencies present, and
both the manager status and sandbox payment ledger absent. The saved
migrator has schema CREATE privileges but lacks membership in
`postgres` and cannot create roles. The reviewed candidates require
operator execution. The staging connector was unavailable in this
session, so the previous OAuth parsing failure could not be retested.
Neither candidate was applied. Use an approved staging operator to
rehearse each candidate in a rollback transaction before installation.

The sandbox registrar can create the binding through a single function.
It cannot insert rows directly, and webhook workers cannot register a
payment. Identical retries return the existing ID even after a refund.
Changed venue or amount fails without replacing the binding. The
registration timestamp is retained with the original row.

Forecast service logs distinguish fresh model results and authorized
cache hits. Denied requests and CSV downloads have no forecast mode,
and telemetry includes no tenant identifier or input fingerprint.
The 588 public YAZ comparisons remain unchanged.
Synthetic Chromium verified that the Portal removes consent controls and
venue details after sign-out.

The manager sharing status candidate returns the current request code,
state and expiry for a guest at the manager's venue. Reopening the guest
profile recovers pending and approved actions. The manager view fetches
visit dates only when status is approved. PostgreSQL verified pending,
approved, expired and revoked results, with no customer identity returned
and foreign managers and customers denied. The Portal drops an open
unapproved review at its server-reported deadline.
Synthetic Chromium verified an expired review no longer offers approval.

Sandbox payment totals scope collected, refunded and net minor units by
venue and currency. Pending and failed payments are counted separately.
Native PostgreSQL verified tenant and currency separation and consistent
refund states. This is sandbox reporting, not a settlement report. Both
SQL changes are candidates and were not applied to hosted staging.

The saved TLS login confirmed staging `cpcvfaunevrsmxsdlfqa`. The
staging connector returned `OAuth token refresh failed: Failed to parse
server response`. The saved login is intentionally restricted and was
used only for its supported identity check. Hosted mutation and Auth
fixture acceptance remain pending an authorized staging operator path.
The public YAZ results and deployed forecast policy are unchanged.

Continued from ServerAI `a236958` and Portal `dbdcc89`, whose four
Actions jobs were verified through commit check suites. This checkpoint
reduces the 477-hour estimate by two hours for the consent decline and
withdrawal controls and the exact payment receipt lookup.

Native PostgreSQL verified that a customer decline leaves a pending
request unapproved and records the customer actor, a manager withdrawal
records the manager actor, and a foreign manager cannot withdraw it.
Synthetic Chromium checked decline as a separate flow after an approved
grant was revoked. Both interfaces use the existing staging consent RPC.
The hosted fixture check could not run because the staging connector
returned `OAuth token refresh failed: Failed to parse server response`.
The saved TLS PostgreSQL login still confirmed the expected staging project.

The sandbox payment adapter checks for a receipt after connection errors
using provider, merchant, payment, event and the signed body digest.
A matching committed receipt resolves the delivery without writing a
second event. Missing receipts retain the retry response. PostgreSQL
verified merchant, payment and digest mismatch denial and denied receipt
execution to browser users. The payment migration remains a candidate.

Both development workflows are active and match push and pull-request
events. GitHub's workflow-run list returned an empty result for the
exact SHAs, but the commit check-suite and check-run endpoints verified
that all jobs passed on
[ServerAI 9d7e790](https://github.com/HashRkive0705/ServerAI/actions/runs/46923835531)
and [Portal 81a554b](https://github.com/HashRkive0705/customer-portal-/actions/runs/46923765727).
The same verification found passing jobs on
[ServerAI b61b994](https://github.com/HashRkive0705/ServerAI/actions/runs/46925757510)
and [Portal dbdcc89](https://github.com/HashRkive0705/customer-portal-/actions/runs/46925719077).
Use commit check suites as the fallback when the run listing is empty.

The local sandbox payment handler caps request bytes, routes only to an
explicitly configured adapter, and preserves signature-verified raw body
identity. PostgreSQL acceptance simulated a lost acknowledgment after the
ledger committed. Re-delivery returned a duplicate acknowledgment and
kept one event. The handler is not mounted on a public server.

When the manager tab is hidden or loses focus, verified dates are
cleared. The manager view checks consent on return and every 30 seconds
while displaying dates. The Portal also refreshes discovery on focus to
avoid presenting an old consent review. Hosted browser testing still
requires approved isolated Auth accounts. Existing public YAZ results
and the deployed forecasting policy are unchanged.

Migration `haysa_guest_identity_consent` was installed on
`cpcvfaunevrsmxsdlfqa` after checking the project, catalog prerequisites and
migration history. Post-install acceptance verified anonymous denial,
customer-only discovery, pending and approved visit access, foreign-manager
denial and revocation. The synthetic fixture transaction rolled back.
Migration history contains one entry. Hosted browser enablement remains
pending staging Auth Admin access.
Synthetic Chromium verified that refreshing requests clears the old
review and still allows the customer to revoke the active grant.

Sandbox payment ingestion pins the verified adapter to its expected
provider and merchant, validates normalized evidence, and submits one
parameterized ledger statement. Serialization failures and deadlocks
have bounded retries with the same identity and body hash. Native
PostgreSQL confirmed a signed mock delivery obtained acknowledgment
after persistence and a duplicate produced one event row.

The public YAZ report now summarizes MAE and RMSE wins across all 21
item-window pairs. No forecasting behavior changed. The estimated
reduction covers consent installation and post-install SQL acceptance
and the local adapter-to-ledger connection. Venue evaluation remains open.

Consent discovery lists only the authenticated reservation owner's
current requests and approved grants. Expired and revoked requests are
excluded. The hosted staging rehearsal verified project identity,
anonymous denial, pending isolation, owner approval, foreign-manager
denial, and revocation with synthetic fixtures. The transaction rolled
back and a subsequent check confirmed the candidate objects were absent.
Synthetic Chromium verified request discovery, expiry display and removal.
The hosted feature remains gated pending installation and browser Auth.

The sandbox payment candidate separates payment state from the event
record. A row lock and a unique provider/merchant/event key protect
concurrent delivery. Native PostgreSQL verified duplicate and conflicting
events, stale evidence and cumulative refunds. Local mock signature tests
verified raw bytes, key, freshness and sandbox mode. The candidate has no
provider route or hosted credentials, and it records refund evidence
without initiating refunds. Live or sandbox provider acceptance still
requires an approved adapter, credentials and commercial refund policy.

The third public YAZ window brings the total to 588 item-day comparisons.
The full report includes each item and both MAE and RMSE. The serving
policy remains unchanged. Authorized venue history is pending. Dataset
research found conflicting license statements for Indonesian POS data
and a non-commercial license for the pasta dataset. Neither was used.

The preceding 28-day public YAZ window used the same seven item series,
model protocol and baselines. Four-week averaging beat the weekly value
on five items, compared with seven in the later window. The full results
give dates, counts, MAE and RMSE. Neither window validates HAYSA venues.

The guest identity candidate now provides a customer-only consent
preview and reissues expired manager proposals with an audit record.
Managers can create a request and refresh verified visit dates. The
Portal customer reviews the venue and booking date before approving or
revoking. The feature is gated in both apps. Native database tests
verify the authorization and expiry behavior. Synthetic Chromium
verified the Portal workflow against local mocked RPCs. Hosted staging
still needs migration rehearsal and approved Auth access. Spending and
loyalty balances remain pending attributable data.

The [public YAZ benchmark](commercial-validation.md) evaluated all seven
items over the same 28-day period. The four-week weekday mean beat the
weekly value on all seven MAEs, while the served selection policy did so
on five. The published report identifies the steak error by weekday and
selected model. No model was promoted on one public holdout.

The candidate guest identity migration binds a venue directory record
to the Auth owner of a completed reservation only after that owner
approves. Proposal, approval and revocation are recorded. Native
PostgreSQL 17 verified pending and revoked links reveal no visit dates,
foreign managers and staff are denied, and another customer cannot
approve. The candidate has not been applied to hosted staging. Loyalty
and spend remain unavailable in this implementation.

Mock payment tests exercised sandbox binding, duplicate cumulative
refund evidence, amount mismatches and late evidence. The comparison
module has no route or provider connection. Synthetic Chromium passed
mobile profile recovery and post-sign-out denial. Hosted Auth Admin,
approved staging SMS, payment sandbox credentials, refund rules and
authorized venue histories remain dependencies.

The [commercial validation notes](commercial-validation.md) record dataset
licensing and suitability, reproducible public benchmark results, and the
staging SMS, sandbox payment, identity-link and cross-app acceptance
requirements. The YAZ steak benchmark used 28 held-out dates and a trailing
84-day input window per forecast. The weekly baseline beat the served
selection policy on MAE and RMSE in that window. Swapped input files were
rejected by hash. These results apply to the public benchmark only.

Synthetic Chromium verified that a verification 429 explains throttling
and does not allow onboarding until verification succeeds. Hosted Auth
cleanup now checks the run marker and retries unconfirmed deletion.
That hosted path awaits staging-only Auth Admin access. Provider sandbox
credentials, approved refund rules, SMS approval, and authorized venue
history are still required for external acceptance.

Guest Relations now reuses the venue-specific customer cohort report for
owners and managers. The cohorts count completed reservation visit days,
keep small groups private, and explain the limits of reservation data.
Directory tiers are manually assigned. Individual visit history, spend,
and loyalty balances remain pending an audited customer identity link.
The staging catalog check verified the cohort RPC grants, pinned search
path, and manager guard in a read-only transaction.

The forecast service rejects error metrics that contradict each other or
misidentify the weekly baseline. Those failures use the existing
`model_unavailable` monitoring outcome. Local validation passed 68 ServerAI
tests and 58 Portal tests, type checks and builds. The synthetic browser
validated the Portal export scope disclosure alongside download recovery.

The forecast endpoint reports the count of validated recorded days after
venue authorization. The API regression confirms foreign venues receive no
coverage details. The dashboard explains missing-data ambiguity and asks
managers to compare the estimate with today's bookings before changing prep
or staffing. Guest Relations replaces hard-coded retention, signup, spend
and personalized advice with the loaded directory count. New profiles
start without recorded visits or spending.

Local Chromium verified that isolated booking and notification outages
are identified on the Portal and prevent downloading until retry succeeds.
Local validation passed 67 ServerAI tests and 58 Portal tests, type checks
and both builds. The TLS-protected PostgreSQL connection verified staging
project `cpcvfaunevrsmxsdlfqa` in a rolled-back transaction. No migrations
were required. Hosted browser Auth and Phone OTP still need approved
staging credentials. Real-world forecast accuracy and anomaly thresholds
require authorized history, and live integrations require provider approval.

Venue insights now suggest checks against first-visit feedback, repeat
booking availability and changes in service. Groups below the reporting
threshold remain withheld, and the dashboard explains that reservation
history may omit walk-ins. Stock review depends on a recorded variance
and asks managers to recount before changing purchasing quantities.
The offline rolling-origin backtest reports error and sample counts by
weekday, with empty groups reported without an error estimate. A synthetic
series verified weekday assignment and baseline errors.

The cross-app browser runner injected a profile load failure into the
synthetic Portal. Chromium verified that incomplete data could not be
downloaded and that retry restored the customer-owned export. Local
validation passed 67 ServerAI tests and 58 Portal tests, type checks and
both builds. This checkpoint has no database changes. Hosted browser
Auth, Phone OTP and real-world model validation remain pending.

Staging migration `haysa_anomaly_inbox_context` projects investigation status
into the manager inbox. Native PostgreSQL 17 and the
[hosted rollback test](../tests/hostedAnomalyInboxContext.sql) verified
status transitions, independent read state, omission of private resolution
notes and tenant isolation. Manager review prompts explain which source
records to check before changing operations. ServerAI lint, 65 tests and
the configured build passed. A synthetic rolling-origin backtest verified
paired comparisons and signed forecast error. Real-world thresholds and
forecast accuracy still require authorized venue history.

Local Chromium verified the Portal account export against the signed-in
customer profile and checked access after signing out. Hosted browser Auth
and Phone OTP still require approved staging Auth Admin and SMS setup.

`haysa_anomaly_monitoring` records one processing run and at most one
in-app alert per venue and business date. Managers have independent read
state. A scoped worker processes due rows with bounded retries, and
terminal failures enter the attention state. The on-demand and scheduled
paths share the anomaly calculation. Stored notifications can open an
investigation using the evidence captured on the original date.

The [hosted rollback test](../tests/hostedAnomalyMonitor.sql) covers
deduplication, retry backoff, stale-date investigation, unbound tenants,
inbox isolation and read-state retries. No permanent routes were
configured. No live worker or external communication was activated.
Real-world anomaly thresholds remain unvalidated. Local Portal browser
coverage includes a rejected synthetic code followed by a successful retry.

The staging investigation workflow preserves the current covers evidence
on a manager-opened record and records the actor and resolution. An open
retry returns the original record. A resolved record cannot be overwritten.
The [hosted rollback check](../tests/hostedCoverInvestigations.sql) verified
retries, tenant isolation, preserved evidence and distinct visit-day
cohorts. The expanded catalog audit found no covered privilege issues.
No hosted fixtures persisted.

The real local Portal browser confirmed the private profile was
unavailable after synthetic sign-out. Hosted browser Auth requires an
approved staging credential. Anomaly thresholds remain unvalidated on
actual venue history, and the investigation workflow has no scheduled
alerting.

The covers anomaly check uses the daily reservation covers date boundary
and compares the latest complete day with eight recorded prior matching
weekdays. It withholds judgments for missing days and flags deviations
beyond a five-cover minimum or three scaled median absolute deviations,
whichever is larger. Manager access is checked at the active venue.
Menu review suggestions require a prior volume of 20 units, a change of
at least 40%, and zero excluded lines. Both rules are review prompts and
remain uncalibrated on actual venue histories.
The [hosted rollback check](../tests/hostedCoversAnomaly.sql) matched 30
observed covers, a median of 10, and a five-cover threshold. It also
verified missing-history suppression and foreign-venue and anonymous
denial. No fixture data persisted.

The browser runner verified phone onboarding, profile save and reload
against the Portal's disposable loopback backend. No hosted requests,
real SMS, or Auth admin credentials were used. Approved staging Auth
and SMS access are still needed for live workflows.

`haysa_menu_performance` passed native PostgreSQL 17 and a
[hosted rollback test](../tests/hostedMenuPerformance.sql). Managers see
served or completed ticket quantities over two complete venue-local weeks
by ticket creation date. It excludes cancelled tickets and lines without
a valid current venue menu match. The report does not calculate sales,
margin or customer demand. Synthetic quantities of five and two and one
excluded line matched the hosted fixture. Foreign and anonymous access
were denied.

The offline covers backtest reports the exact input hash, declared
source, model library version and lag configuration. It passed a real
Python model run on synthetic data. Authorized venue history is needed
for accuracy validation. The ServerAI loopback browser preflight opened
the staff sign-in form without hosted requests. Live browser acceptance
still requires the approved staging Auth Admin credential.

Staging migration `haysa_loyalty_controls` adds audited manager drafts,
owner approvals and pauses, and an append-only points reversal. Refunds
are disabled by default. An offer's approved terms are copied onto each
voucher. Its holder can request a points refund only for an eligible
unused, unexpired voucher. Refunds cannot reopen the voucher or issue
another for that offer. Used and expired voucher exceptions and cash
refunds require separate commercial rules.

The [hosted rollback check](../tests/hostedLoyaltyControls.sql) verified
owner approval, draft denial, cross-customer denial, retry safety,
50 points returned, and exact reconciliation. No offers or vouchers
persisted. The venue report includes all-time issued, used, refunded,
expired and outstanding totals. It excludes customer identifiers. The
catalog audit now checks direct browser grants on private loyalty and
supplier tables and reported no findings in staging. Browser acceptance
remains blocked on an approved staging Auth Admin credential.

The starting ServerAI and Portal development CI runs passed. Staging
migration `haysa_loyalty_vouchers` adds operator-configured offers, a
spendable balance separate from lifetime earned points, private vouchers,
and a venue manager redemption record. Customers can issue at most one
voucher per offer. Issuance serializes by customer and use locks the
voucher row. Customer and manager interfaces use separate scoped RPCs.
The [hosted rollback check](../tests/hostedLoyaltyVouchers.sql) verified
insufficient points, expired offers, private listings, foreign-venue
denial, issuance retries and one-time use. No active offers were seeded.
Commercial refund rules, offer configuration UI, and real browser
acceptance remain open.

Staging migration `haysa_venue_insights` adds manager-only aggregate
reservation cohorts and physical count discrepancies. Cohorts use the
last 90 complete venue dates, completed reservations and existing Auth
identity links. Cohorts smaller than five are withheld. No customer IDs,
names or phone numbers are returned. It does not cover walk-ins, spend
tiers or customer lifetime value. Discrepancies are audited differences
recorded at a physical count, with no inferred cause. Hosted synthetic
checks verified cohort suppression, exact variance, and tenant denial.
All fixtures rolled back.

Forecast logs now include an allowlisted failure category. Upstream
payloads are excluded. Portal `98bf113` removed unused simulated redemption
and voucher actions and passed 57 local checks. Live redemption and hosted
browser scenarios remain open. The runner still lacks the approved
staging Auth Admin credential and Phone OTP requires approved SMS.

Staging migration `haysa_supplier_dispatch` adds one durable, manager-confirmed
dispatch per purchase. The worker role has no direct table access. Each
database login must be bound to an approved venue and supplier route.
After an ambiguous result or lease expiry, the worker looks up the same
dispatch key before retrying. Acknowledgments, rejections and cases that
need attention stay separate from receipt and inventory state.
The [hosted rollback test](../tests/hostedSupplierDispatch.sql) verified
route scope, tenant denial, fractional quantities, lease fencing and a
mock acknowledgment. No supplier endpoint was called.

The purchase quote displays the portion of available stock with unknown
expiry. This includes untracked stock and lots without an expiry date.
Verified expired lots remain excluded. Reservation forecasting verifies a
private SHA-256 fingerprint of the exact CSV passed to the model worker
before it can cache or serve the result. The public forecast response
keeps the same shape.

Staging migration `haysa_stock_lots` passed disposable PostgreSQL 17 and
[hosted rollback acceptance](../tests/hostedStockLots.sql). Supplier lot
codes and optional expiry dates are recorded at receipt. Recipe use
allocates first-expiring eligible lots first. Reversal restores the
original allocations, and spoilage records a reason, actor and ledger
movement. Managers can review lot balances and the latest 50 lot
movements for an ingredient. Historic stock and receipts without a lot
code remain untracked. A lot is usable through its recorded expiry date.

Purchasing excludes stock that has already expired and separately flags
stock that could expire before delivery. Unknown dates and untracked stock
still count toward availability. The forecast does not predict spoilage
or the timing of individual stock use. The hosted test used disabled
synthetic identities and rolled back all fixture rows.

The runner has no approved supplier integration credentials. Supplier
transmission and supplier-issued delivery acknowledgments remain open.
Browser Auth still needs an approved staging Auth Admin credential.
SMS, payment sandbox access and authorized venue histories remain
separate external dependencies.

Staging migration `haysa_purchase_planning` adds manager-only supplier
terms, expected delivery dates and approved purchase confirmations. One
supplier is configured per ingredient. Lead time uses calendar days.
The calculation forecasts from tomorrow through arrival, counts dated
remaining receipts at day end, and preserves either configured safety
stock or the recorded minimum. Undated or overdue receipts block placement
when more stock is needed. Missing ledger evidence suppresses the
recommendation. A configured maximum stock quantity can block a purchase
for spoilage risk. Delivery-time verification remains open.

The [hosted rollback test](../tests/hostedPurchasePlanning.sql) verified
history and supplier fallbacks, stock caps, delivery dates, 10 kg across
two packs for a synthetic ₹50, confirmation retry safety, stale quote and
unauthorized access denial, and a 4 kg partial receipt. Confirming a
recommendation records an internal purchase order. Supplier transmission
is outside this workflow. No fixtures persisted.

Staging migration `haysa_ingredient_demand` provides eight venue-local
weekday observations from the private order inventory accounting links.
The Intelligence screen forecasts tomorrow from the latest four matching
weekdays and reports average absolute error from four earlier rolling
forecasts. Missing weeks suppress the estimate. The projected stock gap
uses recorded stock and minimum levels. It does not account for delivery
timing, pack sizes, spoilage or purchase approvals.

The [hosted rollback check](../tests/hostedIngredientDemand.sql) verified
eight observations totaling 10 kg, exclusion of a reversed consumption,
and denial for a foreign manager, kitchen and anonymous callers. The
catalog-only staging security report found no issues in its covered
controls. The broader role and endpoint review remains open, along with
browser acceptance. The private runner still lacks the approved staging
Auth Admin secret. Real-world forecast accuracy remains unverified.
The clean Customer Portal regression used synthetic Auth and isolated
database fixtures. It did not exercise hosted SMS or OTP delivery.

GitHub Actions run [46769815076](https://github.com/HashRkive0705/ServerAI/actions/runs/46769815076)
passed both `validate` and `native-postgres` on the regenerated lockfile.
The optional Tailwind WASM peer is resolved by npm. No dependency entries
were edited manually.

The reservation covers forecast now returns the training cutoff, the
evaluation dates, average absolute and root mean square error, and
weekly baseline error. These metrics describe a chronological holdout
and support model selection. They do not establish prospective accuracy.
Structured request logs contain only the API route, HTTP status and
latency. Authorized venue histories remain necessary for prospective model
validation. Expanded ingredient prediction, supplier-aware purchasing recommendations, menu
intelligence, segmentation, anomaly detection and broader assistant
evaluation remain open.

The browser smoke runner requires an approved staging Auth Admin secret
from a private store. Its local preflight rejected the missing credential
before sending any request. Browser scenarios for assigned staff, POS and
KDS workflows still need an isolated venue fixture provisioner. A live SMS
provider remains a separate prerequisite for Phone OTP.

Attendance date ranges are inclusive and report actual elapsed minutes
for completed shifts using stored timestamps. Overnight shifts are tracked
against the recorded start business date. Changing the venue time zone
does not re-date historical attendance. Payroll calculations remain open.
Staging migration `haysa_attendance_timezone` passed disposable PostgreSQL 17
and a hosted rollback check. The hosted check allowed a manager to set an
assigned venue's time zone and denied unknown zones, foreign venue writes
and operational staff writes. No fixtures persisted.

Staging migration `haysa_kitchen_workspace` passed disposable PostgreSQL 17
and rollback-only hosted role checks. Kitchen clients poll a projected queue
every five seconds and refresh on focus and after writes. They cannot
subscribe to raw order records. The hosted test confirmed foreign venue and
suspended membership denial, repeated line completion, and blocked stock
receipts. The catalog privilege scan found only the public restaurant
directory callable by anonymous users among the audited application-owned
public definer and ServerAI RPCs.

Browser acceptance still requires a staging Auth administration credential
available to the local runner through a private store. The saved database
role is limited to staging database operations. SQL tests used disabled
identities and rolled back their fixtures. POS failure and reload,
cross-terminal behavior, and membership changes in real browser sessions
remain open.

Staging migration `haysa_operational_authorization` added an audited
operator-only owner removal function and constrained management writes.
The hosted rollback-only test authenticated database role claims against
synthetic records. It verified menu and payment denial for operational
roles, manager ownership grant denial, and loss of access to orders in
the removed branch while retaining the authorized branch.
The [permission matrix](security-acceptance.md#workspace-permission-matrix)
records remaining access differences.

On staging project `cpcvfaunevrsmxsdlfqa`, rollback-only tests proved owner
access to two authorized branches, refusal of a third branch, manager
role-escalation denial, and staff isolation through activation, suspension
and revocation. Synthetic records were rolled back. These checks used the
authenticated database role with synthetic claims. Browser sessions and
the full resource-level permission matrix remain open.

Finish POS and kitchen recovery through the hosted API and browsers. Use
the membership and ledger contracts for staff reporting and
provider-independent payment and refund states, then extend Portal
workflows, venue analytics and intelligence. Finish with two-venue
browser acceptance, performance and recovery rehearsals, and the release
readiness report. Keep independent work moving when an external gate is
unavailable.

The current ServerAI change clears preset login values from an unused
component, guards workspace admission against profile races, and avoids
general venue data loads in the kitchen UI. The kitchen orders trigger
denies direct ticket creation, pricing and other non-kitchen writes.
Current order read grants and other operational APIs still require a
role-specific review. A preset credential remains in Git history. The
historical account identifier matched zero staging Auth identities. No
password was submitted and production status and reuse are unknown. The
owner must rotate it immediately if it is active or reused. Git history was
left intact.

Open external gates include approved staging SMS, payroll rules and
review, sandbox payment credentials, live venue history, and approved
operating thresholds. Portal browser OTP, complete role/branch hosted
matrix, provider live tests, and final pilot readiness remain pending.

The hosted orders constraint permits Cancelled, and both items and timeline
are JSONB. Kitchen completion uses a JSONB compare and
swap so a stale station cannot overwrite another station's completed lines.
Reservation updates compare the previous status and rely on existing database
triggers for table and guest synchronization. Verify trigger effects in staging.
No hosted write, deployment, provider verification or cross-device acceptance
is recorded by this checkpoint.

## Security verification checkpoint (2026-11-27)

The local ServerAI suite passes 25 checks, including signup
self-promotion denial, cross-tenant access, customer booking through staff
completion and review, inherited TRUNCATE rollback, privileged NOINHERIT
membership rejection, and inherited column REFERENCES rejection. Type checks
and production build pass; npm audit reports zero vulnerabilities. These are
local synthetic checks, not hosted acceptance.

Read-only MCP access is verified for `llavoxzbtriwkecdqpns`. The hosted signup
trigger fingerprint matches the Portal replacement preflight. Its current body
still accepts a role from signup metadata. Public policies still allow broad
access to guest, reservation and customer profile rows. Orders, reservations,
tables and waitlist entries are in the Realtime publication. This confirms
publication membership. Delivery and tenant scoping still need staging tests.

Separate staging project identity, native PostgreSQL concurrency, real
JWT/PostgREST, Auth delivery and Realtime acceptance remain pending. The
production review used catalog reads and Supabase advisors.
The cloud management/forecasting branch is still absent from GitHub; preserve
its original commits if recovered before integration.

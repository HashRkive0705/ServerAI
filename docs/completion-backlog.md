# HAYSA completion backlog

ServerAI development branch: codex/haysa-completion. The cloud branch
dev/haysa-management-persistence and commit 492c42b were absent from the
fetched ServerAI refs. Customer Portal baseline: codex/portal-stabilization
at f78fcb9. Its two SQL candidates match the ServerAI fixture copies and
own the customer RPC and Auth provisioning work. Its 57 checks passed,
including synthetic HTTP and UI flows. It also contains the recovered
Random Forest forecasting pipeline under `ml/`.

| Priority | Work | Owner | State | Remaining hours | Dependency and exit criteria |
| --- | --- | --- | --- | ---: | --- |
| Critical | Recover cloud work and reconcile contract | Shared | Portal source and SQL reconciled; original cloud ref unavailable | 9 | Obtain original Git bundle only if it contains additional unmerged work |
| Critical | Fresh metadata and isolated staging | Shared | Managed prerequisites verified on cpcvfaunevrsmxsdlfqa; preflight detects 17 missing application tables and both Portal candidates match their fixture copies | 11 | Obtain production schema-only export and managed-object metadata, rehearse in disposable PostgreSQL, verify staging recovery, then apply candidates |
| Critical | Signup, role and tenant security | Shared | Signup hardening and audited operator enrollment candidates implemented | 12 | Verify email staff identities and denied role changes using hosted Auth |
| Critical | Shared grants and RLS | Shared | Legacy function privilege changes and direct anonymous grants covered by staging candidate | 12 | Verify hosted recipe RPC, trigger behavior and cross-tenant access with real Auth identities |
| Critical | Type checks, dependencies and CI | Both apps | ServerAI local checks; Portal advisory and CI pending | 10 | Both pinned revisions pass on a clean runner with reviewed advisory results |
| High | POS and KDS persistence | ServerAI | Isolated order and kitchen persistence passed; hosted acceptance pending | 17 | Verify order constraint and Realtime publication; two terminals observe committed changes |
| Critical | Reservations, seating and waitlist | Shared | Native cross-app allocation race passed in both lock orders | 11 | Verify legacy triggers and rerun allocation with hosted Auth identities |
| Critical | OTP and hosted Realtime | Shared | ServerAI tenant-filtered refresh and polling fallback implemented | 37 | Staging provider tests, negative JWT cases, reconnect and scoped payloads |
| High | Menu and stock | ServerAI | Atomic receipts and manager-audited physical counts tested locally | 16 | Verify hosted receipts and counts, reconcile legacy orders against physical counts, and connect consumption |
| Critical | Cross-app acceptance, release and pilot | Shared | Open | 88 | Two tenants, two customers, monitoring, rollback, privacy and pilot checks |
| Medium | Staff lifecycle and payroll | ServerAI | Open | 44 | Approved payroll rules, timesheets, authorization and exports |
| Medium | Procurement and recipe consumption | ServerAI | Full purchase-order receipts and manager audit implemented locally | 16 | Verify hosted receipt flow, reconcile legacy orders and implement partial delivery and recipe consumption |
| Medium | Payments and refunds | Shared | External dependency | 30 | Provider sandbox, business rules and reconciled ledger |
| Medium | Messaging, loyalty and reviews | Portal | Partially synthetic | 66 | Verified delivery, redemption and moderation |
| Low | Directory and gateway | Portal | Partial | 24 | Verified listings, maps and ecosystem URLs |
| Medium | Reporting and machine learning data | ServerAI | Manager-scoped daily reservation covers CSV implemented | 50 | Verify hosted export and reconcile payment-date and consumption reporting |
| Medium | Forecasting and model serving | Shared | Manager-scoped API and dashboard wired to recovered model pipeline | 70 | Exercise hosted serving, reconcile venue data, run rolling-origin acceptance and add monitoring |
| Medium | Recommendations, segmentation and anomalies | ServerAI | Open | 86 | Measured operating thresholds and privacy review |
| Medium | Grounded assistants | Shared | Open | 36 | Role-scoped server access, safe fallback and evaluation |
| Low | Full-product acceptance and documentation | Shared | Open | 20 | Complete performance and recovery acceptance |

Estimated remaining engineering effort is **665 hours** across both apps and
shared work. The three revised staging and authorization items account for
35 hours. These estimates exclude time waiting for staging access and provider
availability.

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

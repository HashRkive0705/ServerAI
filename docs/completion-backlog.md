# HAYSA completion backlog

ServerAI baseline: HashRkive0705/ServerAI at ab02c89. The cloud branch
dev/haysa-management-persistence and commit 492c42b are unavailable through
GitHub. Customer Portal baseline: local codex/portal-stabilization at bea61d9.
Its 57 isolated checks passed in the previous audit. Its two SQL candidates
own the customer RPC and Auth provisioning work. The local test copy tightens
identity FK validation; reconcile this revision with the Portal branch. Reconcile those candidates
before preparing an overlapping ServerAI migration.

| Priority | Work | Owner | State | Remaining hours | Dependency and exit criteria |
| --- | --- | --- | --- | ---: | --- |
| Critical | Recover cloud work and reconcile contract | Shared | Blocked | 12 | Obtain Git bundle or checkout and compare against both baselines |
| Critical | Fresh metadata and isolated staging | Shared | Native test and staging setup documented; hosted project unavailable in current session | 11 | Obtain isolated project access and baseline schema artifacts, verify identity and rehearse recovery |
| Critical | Signup, role and tenant security | Shared | Production trigger fingerprint matched; Portal candidate tested locally | 14 | Reconcile Portal revisions and test trusted staff enrollment and denied self-promotion with Auth JWTs |
| Critical | Shared grants and RLS | Shared | Legacy function privilege changes and direct anonymous grants covered by staging candidate | 12 | Verify hosted recipe RPC, trigger behavior and cross-tenant access with real Auth identities |
| Critical | Type checks, dependencies and CI | Both apps | ServerAI local checks; Portal advisory and CI pending | 10 | Both pinned revisions pass on a clean runner with reviewed advisory results |
| High | POS and KDS persistence | ServerAI | Isolated order and kitchen persistence passed; hosted acceptance pending | 17 | Verify order constraint and Realtime publication; two terminals observe committed changes |
| Critical | Reservations, seating and waitlist | Shared | Native booking and waitlist contention covered; hosted cross-app races pending | 13 | Verify legacy triggers and Portal-versus-waitlist allocation with hosted identities |
| Critical | OTP and hosted Realtime | Shared | Synthetic only | 40 | Staging provider tests, negative JWT cases, reconnect and scoped payloads |
| High | Menu and stock | ServerAI | Menu edits implemented; stock ledger pending | 23 | Verify writes, movement ledger and cross-device reads |
| Critical | Cross-app acceptance, release and pilot | Shared | Open | 88 | Two tenants, two customers, monitoring, rollback, privacy and pilot checks |
| Medium | Staff lifecycle and payroll | ServerAI | Open | 44 | Approved payroll rules, timesheets, authorization and exports |
| Medium | Procurement and recipe consumption | ServerAI | Open | 24 | Verified supplier, receipt and inventory reconciliation |
| Medium | Payments and refunds | Shared | External dependency | 30 | Provider sandbox, business rules and reconciled ledger |
| Medium | Messaging, loyalty and reviews | Portal | Partially synthetic | 66 | Verified delivery, redemption and moderation |
| Low | Directory and gateway | Portal | Partial | 24 | Verified listings, maps and ecosystem URLs |
| Medium | Reporting and machine learning data | ServerAI | Open | 58 | Reconciled reports and reproducible data extracts |
| Medium | Forecasting and model serving | ServerAI | Open | 82 | Time-aware backtests, saved model versions, visualizations and error metrics |
| Medium | Recommendations, segmentation and anomalies | ServerAI | Open | 86 | Measured operating thresholds and privacy review |
| Medium | Grounded assistants | Shared | Open | 36 | Role-scoped server access, safe fallback and evaluation |
| Low | Full-product acceptance and documentation | Shared | Open | 20 | Complete performance and recovery acceptance |

Estimated remaining engineering effort is **710 hours** across both apps and
shared work. The three revised staging and authorization items account for
37 hours. These estimates exclude time waiting for staging access and provider
availability.

The hosted orders constraint permits Cancelled, and both items and timeline
are JSONB. Kitchen completion uses a JSONB compare and
swap so a stale station cannot overwrite another station's completed lines.
Reservation updates compare the previous status and rely on existing database
triggers for table and guest synchronization. Verify trigger effects in staging.
No hosted write, deployment, provider verification or cross-device acceptance
is recorded by this checkpoint.

## Security verification checkpoint (2026-11-27)

The local composed Portal/ServerAI suite passes 22 checks, including signup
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

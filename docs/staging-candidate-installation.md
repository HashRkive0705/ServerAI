# Install the consent, sandbox payment and kitchen revision candidates on staging

Target project `cpcvfaunevrsmxsdlfqa` only. Use an already authorized staging
database operator on a TLS-verified connection. The saved
`haysa_staging_migrator` remains suitable for identity and history checks.

## Required access

| Candidate | Permissions for the existing operator |
| --- | --- |
| `serverai-guest-sharing-status.sql` | The reviewed guard requires effective user `postgres`. The function owner needs access to the private consent table, guests and restaurants, and execution of `haysa_private.is_manager(uuid)`. The installer grants RPC execution to `authenticated` and revokes default access. |
| `serverai-sandbox-payment-ledger.sql` | The reviewed guard requires effective user `postgres`. Installation needs creation of the two NOLOGIN roles, DDL in `public` and `haysa_private`, foreign-key references to restaurants and orders, order access for the locked price read, and authority to grant the role-specific function permissions. |
| `serverai-kitchen-revisions.sql` | The guard requires effective user `postgres`. The operator needs ownership authority on `public.orders` and the existing kitchen RPCs, CREATE on the function schemas, and authority to change RPC execution grants. Verify the existing kitchen workspace first. |

Use the existing operator path. Leave the restricted login's grants
unchanged. The two payment roles receive no login or credential from
the migration. Provider-facing processes require separately approved
bindings to those roles.

## Rehearse and install

1. Pin the reviewed development commit and record the SHA-256 of all three
   SQL files. Verify the staging project, the consent baseline entry
   `haysa_guest_identity_consent`, and the absence of the three candidate
   objects and history entries. Confirm the private consent table,
   manager guard, active venue status, and order ID, venue, total, status
   and payment status columns. Confirm both payment role names are free.
   Confirm the installed kitchen workspace exposes the two original RPCs
   and the orders trigger guard. The three candidates have separate
   prerequisites and no dependency on one another. Install consent status,
   then the sandbox ledger, then the kitchen revision candidate with the
   matching ServerAI build. The kitchen revision backfill takes a table
   lock, so plan that step around an available staging window.
2. Confirm a staging recovery point and preserve its recovery identifier
   privately. Use a short lock timeout. In each rehearsal transaction,
   verify the target before setting the migration flag:

   ```sql
   DO $target$
   BEGIN
     IF current_database() <> 'postgres' OR current_user <> 'postgres'
       OR NOT EXISTS (
         SELECT FROM haysa_staging_ops.identity
         WHERE project_ref = 'cpcvfaunevrsmxsdlfqa'
       ) THEN
       RAISE EXCEPTION 'Unexpected staging target or operator';
     END IF;
   END $target$;
   SET LOCAL haysa.environment = 'isolated-staging';
   SET LOCAL lock_timeout = '3s';
   ```

3. Rehearse one candidate at a time using its SQL body between `BEGIN`
   and `ROLLBACK`, with the target guard immediately after `BEGIN`.
   Run the checks below with synthetic fixtures. Confirm after rollback
   that the candidate objects and synthetic rows are absent. Do not run
   a rehearsal through a migration API that permanently records it.
4. Recheck project identity and history. Apply each successful candidate
   separately using the approved staging migration runner and the same
   guard inside the install transaction. Record stable migration names
   `haysa_guest_sharing_status`, `haysa_sandbox_payment_ledger` and
   `haysa_kitchen_revisions` through
   that runner. Stop on the first error and verify the result before
   proceeding. An aborted SQL transaction needs no object-by-object
   cleanup. Use the recovery point or a reviewed compensating migration
   if an already committed installation needs reversal.

## Acceptance

Run the complete read-only catalog suite after recording all three
migrations. Use the operator's existing TLS-verified staging connection
through their environment or credential store, then run from the repo root:

```powershell
psql -X -v ON_ERROR_STOP=1 -f tests/hostedCandidateCatalog.sql
```

Check for exit code zero and `staged_candidate_catalog = passed` before
browser acceptance. The suite rejects missing or duplicate migration history
and checks the target marker, RPC grants, kitchen trigger, row security and
NOLOGIN payment roles in a read-only transaction.

- A manager can see their venue's pending, approved and expired request
  status. A foreign manager, customer and anonymous caller cannot read
  manager status. Verify customer discovery, decline, approval and
  revocation through the existing scoped RPCs, then check visit access.
- The registrar can bind an unpaid order at its exact persisted total and
  the same request can be retried. Wrong venue, currency, amount,
  cancelled order and duplicate payment bindings must fail. The webhook
  role cannot register payments, and browser users cannot read the ledger.
- Use mock events for duplicate delivery, reconciliation and cumulative
  refund reporting. Verify totals stay within their venue and currency.
  Keep both sandbox roles unattached to any provider account, leave hosted
  feature flags off pending approval, and roll back all acceptance fixtures.
- Run the [kitchen catalog check](../supabase/staging/kitchen-revisions-acceptance.readonly.sql)
  after the kitchen migration and expect zero failed checks. Follow the
  [kitchen rollout and recovery procedure](shared-database-staging.md#kitchen-ticket-revision-rollout)
  for the authorized browser check and coordinated rollback.

The order registrar currently uses INR minor units. Reservation payment
registration remains pending an authoritative charge or deposit amount
and approved commercial rules. The ledger can record sandbox refund
evidence. Refund initiation requires a separate approved workflow.

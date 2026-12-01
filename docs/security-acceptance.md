# Read-only security acceptance

The catalog report in supabase/staging/security-acceptance.readonly.sql returns
findings for missing row security, effective anonymous privileges on private
relations, browser administrative grants, bypass roles and privileged role
memberships. It opens a read-only transaction and rolls back. It reads no
customer records. A clean report covers only its listed checks. Validate the
actual policy predicates, unknown functions/views, object coverage and real
JWT behavior separately.

The regression suite verifies that anonymous column grants and inherited
TRUNCATE are detected and that inspection preserves grants and transaction
state. Run this catalog report before and after an approved staging migration
together with contract-check.readonly.sql and the cross-tenant integration
tests. Retain results privately with the exact project ref and source commit.

This session could not refresh the haysa-supabase MCP client. Both resource
discovery requests failed with OAuth token refresh failed: Failed to parse
server response. Production metadata conclusions in completion-backlog.md
come from the recorded prior session. No fresh execute_sql result is claimed
for this checkpoint. Restore the connection before relying on current live
schema equivalence. No hosted SQL write was executed.
## Workspace permission matrix

Owner and manager access refers to the selected or assigned venue.
Customer access uses Portal RPCs and customer-owned records.

| Resource or action | Owner | Manager | Staff | Kitchen | Customer |
| --- | --- | --- | --- | --- | --- |
| Branch selection and staff membership | Owned branch switch, manager and staff lifecycle | Staff and kitchen lifecycle | Accept own invite | Accept own invite | No staff membership |
| Owner grant and removal | Operator only | Denied | Denied | Denied | Denied |
| Orders and kitchen | Venue order operations | Venue order operations | Unpaid POS tickets at venue menu prices, status changes within existing rules | Venue tickets and kitchen-only updates | Denied |
| Menu, recipes, inventory and purchase edits | Scoped write | Scoped write | Denied | Denied | No direct write |
| Roster and attendance | Scoped read and write | Scoped read and write | Denied | Denied | Denied |
| Restaurant settings update | Selected branch | Assigned branch | Denied | Denied | Denied |
| Tables, reservations, waitlist and guests | Venue floor operations | Venue floor operations | Venue floor operations | Hidden in UI. Database kitchen scoping still open | Public directory and own booking operations via Portal |
| Payment state and payroll | Legacy manager order fields. Payroll workflow open | Legacy manager order fields. Payroll workflow open | Payment fields protected. No payroll access | Payment fields protected. No payroll access | Provider workflow open |
| Reporting and forecasting | Manager-scoped reports | Manager-scoped reports | Dashboard summaries | Kitchen workspace | No operational reports |

The table covers the main workspace actions. Review raw operational reads
for kitchen and staff, order fields returned to kitchen, alternate RPC
paths, and Portal-specific endpoints before treating the matrix as a
release gate. Staging SQL role checks do not establish browser session or
Realtime behavior. The operator removes ownership with
`haysa_private.revoke_venue_owner(user_id, restaurant_id)`. If it was the
selected branch, the profile selects another active grant or loses staff
access. Already-open browsers refresh their displayed profile on focus.

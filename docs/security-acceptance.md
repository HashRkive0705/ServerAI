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

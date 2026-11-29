$ErrorActionPreference = 'Stop'

$client = Join-Path $env:TEMP 'haysa-pg17-17.12/pgsql/bin'
$private = Join-Path $env:LOCALAPPDATA 'HAYSA/postgres'
$ca = Join-Path $private 'production-ca.crt'
$psql = Join-Path $client 'psql.exe'
$dump = Join-Path $client 'pg_dump.exe'
$restore = Join-Path $client 'pg_restore.exe'
foreach ($path in @($psql, $dump, $restore, $ca)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing required file: $path" }
}

$connection = 'host=aws-1-ap-south-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.llavoxzbtriwkecdqpns sslmode=verify-full connect_timeout=10'
$output = Join-Path $private ('production-schema-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $output | Out-Null
$catalog = Join-Path $output 'catalog.txt'
$archive = Join-Path $output 'application-schema.dump'
$report = Join-Path $PSScriptRoot 'contract-check.readonly.sql'

$password = Read-Host 'HAYSA production database password (input hidden)' -AsSecureString
if (-not $password.Length) { throw 'No password entered' }

$originalPassword = $env:PGPASSWORD
$originalRoot = $env:PGSSLROOTCERT
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
try {
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
    $env:PGSSLROOTCERT = $ca
    $validation = @'
BEGIN READ ONLY;
SELECT pg_catalog.json_build_object(
    'database', current_database(),
    'login', session_user,
    'role', current_user,
    'server_version', current_setting('server_version'),
    'read_only', current_setting('transaction_read_only') = 'on',
    'public_usage', pg_catalog.has_schema_privilege(current_user, 'public', 'USAGE'),
    'catalog_read', NOT EXISTS (
        SELECT FROM (VALUES ('pg_class'), ('pg_namespace'), ('pg_proc'), ('pg_constraint'),
                            ('pg_trigger'), ('pg_index'), ('pg_extension'), ('pg_publication')) AS required(name)
        WHERE NOT pg_catalog.has_table_privilege(current_user, 'pg_catalog.' || required.name, 'SELECT')
    ),
    'application_tables_present', (
        SELECT count(*) = 2 FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
          AND c.relname IN ('restaurants', 'reservations')
    )
);
ROLLBACK;
'@
    $statusJson = & $psql -X -w -qAt --dbname $connection --set ON_ERROR_STOP=1 --command $validation
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the production connection status' }
    $status = $statusJson | ConvertFrom-Json
    if ($status.database -ne 'postgres' -or $status.login -ne 'postgres' -or $status.role -ne 'postgres') {
        throw 'Unexpected database or PostgreSQL role for the configured production pooler'
    }
    if ($status.read_only -ne $true) { throw 'Catalog transaction is not read-only' }
    if ($status.catalog_read -ne $true -or $status.public_usage -ne $true) {
        throw 'Export login lacks required catalog SELECT or public schema USAGE'
    }
    if ($status.application_tables_present -ne $true) { throw 'Expected HAYSA application tables are missing' }

    $preflight = @'
BEGIN READ ONLY;
SELECT current_database(), session_user, current_user, current_setting('server_version'),
       current_setting('transaction_read_only');
SELECT nspname FROM pg_catalog.pg_namespace
WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema'
ORDER BY nspname;
SELECT pubname, puballtables, pubinsert, pubupdate, pubdelete, pubtruncate, pubviaroot
FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime';
ROLLBACK;
'@
    & $psql -X -w --dbname $connection --set ON_ERROR_STOP=1 --output $catalog --command $preflight --file $report
    if ($LASTEXITCODE -ne 0) { throw 'Production read-only catalog check failed' }

    # PostgreSQL 17 pg_dump opens its own read-only transaction on this connection.
    & $dump -w --dbname $connection --schema-only --format custom --schema public --strict-names `
        --no-comments --no-security-labels --no-subscriptions --no-publications --file $archive
    if ($LASTEXITCODE -ne 0) { throw 'Production schema-only dump failed' }
} finally {
    $env:PGPASSWORD = $originalPassword
    $env:PGSSLROOTCERT = $originalRoot
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
    $password.Dispose()
}

& $restore --list --file (Join-Path $output 'archive-contents.txt') $archive
if ($LASTEXITCODE -ne 0) { throw 'Could not inspect the schema archive' }
Write-Host "Private export saved to $output"

[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Provision','Configure','Check','History','Rehearse','Apply','Accept')]
    [string] $Action,
    [string] $PoolerHost,
    [ValidateSet('RecipeStock','KitchenOrders')]
    [string] $Migration = 'RecipeStock',
    [string] $PsqlPath = (Join-Path $env:TEMP 'haysa-pg17-17.12/pgsql/bin/psql.exe')
)

$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'This helper requires Windows DPAPI.' }
$project = 'cpcvfaunevrsmxsdlfqa'
$login = 'haysa_staging_migrator'
$private = Join-Path $env:LOCALAPPDATA 'HAYSA/postgres/staging-cpcvfaunevrsmxsdlfqa'
$config = Join-Path $private 'pooler.txt'
$secret = Join-Path $private 'migrator.dpapi'
$ca = Join-Path $private 'ca.crt'
$utf8 = [Text.UTF8Encoding]::new($false)
$password = $null
if (-not (Test-Path -LiteralPath $PsqlPath -PathType Leaf)) { throw 'Supply -PsqlPath to PostgreSQL 17 psql.exe.' }

function Protect-StagingPath([string] $Path, [switch] $VerifyOnly) {
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Refusing a redirected staging credential path: $Path"
    }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $sidType = [Security.Principal.SecurityIdentifier]
    $sections = [Security.AccessControl.AccessControlSections]::Access -bor
        [Security.AccessControl.AccessControlSections]::Owner
    if ($PSVersionTable.PSEdition -eq 'Desktop') {
        $acl = $item.GetAccessControl($sections)
    } else {
        $acl = [IO.FileSystemAclExtensions]::GetAccessControl($item, $sections)
    }
    if ($acl.GetOwner($sidType) -ne $identity) {
        throw "The current Windows account does not own the staging credential path: $Path"
    }
    $inherit = if ($item.PSIsContainer) { 'ContainerInherit,ObjectInherit' } else { 'None' }
    if (-not $VerifyOnly) {
        # Persist only modified DACL entries. Do not set owner or request SACL access.
        $acl.SetAccessRuleProtection($true, $false)
        foreach ($rule in $acl.GetAccessRules($true, $false, $sidType)) {
            $acl.PurgeAccessRules($rule.IdentityReference)
        }
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            $identity, 'FullControl', $inherit, 'None', 'Allow'))
        if ($PSVersionTable.PSEdition -eq 'Desktop') {
            $item.SetAccessControl($acl)
        } else {
            [IO.FileSystemAclExtensions]::SetAccessControl($item, $acl)
        }
        Protect-StagingPath -Path $Path -VerifyOnly
        return
    }
    $rules = @($acl.GetAccessRules($true, $true, $sidType))
    if (-not $acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or
        $rules[0].IdentityReference -ne $identity -or $rules[0].AccessControlType -ne 'Allow' -or
        $rules[0].FileSystemRights -ne 'FullControl' -or
        $rules[0].InheritanceFlags -ne [Security.AccessControl.InheritanceFlags]$inherit) {
        throw "Staging credential ACL is not restricted to the current Windows account: $Path"
    }
}

if ($Action -notin @('Configure','Provision')) {
    $missing = @($config, $secret, $ca) | Where-Object { -not (Test-Path -LiteralPath $_ -PathType Leaf) }
    if ($missing) {
        $names = ($missing | ForEach-Object { Split-Path -Leaf $_ }) -join ', '
        throw "Saved staging connection is missing $names in $private. Run Configure if the database role already exists."
    }
    foreach ($path in @($private, $config, $secret, $ca)) { Protect-StagingPath -Path $path -VerifyOnly }
    $PoolerHost = (Get-Content -LiteralPath $config -Raw).Trim()
}
if ($PoolerHost -cnotmatch '^aws-[0-9]+-[a-z][a-z0-9-]+\.pooler\.supabase\.com$') {
    throw 'Use the hostname from the staging dashboard Session pooler dialog.'
}

# The target and role cannot be overridden via caller-supplied connection strings.
$connection = "host=$PoolerHost port=5432 dbname=postgres user=$login.$project sslmode=verify-full connect_timeout=10"
$guard = @'
DO $identity$
BEGIN
  IF current_database() <> 'postgres' OR session_user <> 'haysa_staging_migrator'
     OR current_user <> 'haysa_staging_migrator'
     OR NOT EXISTS (
       SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref = 'cpcvfaunevrsmxsdlfqa'
     ) OR pg_has_role(session_user, 'postgres', 'MEMBER')
     OR EXISTS (
       SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = session_user
         AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls)
     ) THEN
    RAISE EXCEPTION 'Unexpected staging project or role privileges';
  END IF;
END $identity$;
'@

function Invoke-StagingSql([string] $Sql) {
    # Run SQL from a temporary file so multi-command checks share one session.
    $file = [IO.Path]::GetTempFileName()
    try {
        [IO.File]::WriteAllText($file, $Sql, $utf8)
        & $PsqlPath -X -w --dbname $connection --set ON_ERROR_STOP=1 --file $file
        if ($LASTEXITCODE -ne 0) { throw "Staging PostgreSQL failed with exit code $LASTEXITCODE." }
    } finally {
        Remove-Item -LiteralPath $file -ErrorAction SilentlyContinue
    }
}

function Invoke-StagingMigration([bool] $Rehearsal) {
    $name = if ($Migration -eq 'KitchenOrders') { 'serverai-kitchen-order-access' } else { 'serverai-order-consumption' }
    $catalogMarker = if ($Migration -eq 'KitchenOrders') {
        "to_regprocedure('haysa_private.guard_kitchen_order_write()')"
    } else {
        "to_regclass('haysa_private.order_consumption')"
    }
    $file = Join-Path $PSScriptRoot ($name + '.sql')
    $bytes = [IO.File]::ReadAllBytes($file)
    # Canonical LF hashing agrees across Git checkout line-ending settings.
    $source = $utf8.GetString($bytes).Replace("`r`n", "`n")
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $digest = ([BitConverter]::ToString($hash.ComputeHash($utf8.GetBytes($source)))).Replace('-', '').ToLowerInvariant()
    } finally { $hash.Dispose() }
    $frame = [regex]::Match($source, '(?s)\A(?:--[^\n]*\n)*BEGIN;\s*(.*?)\s*COMMIT;\s*\z')
    if (-not $frame.Success -or $source -cmatch '(?m)^\s*\\') {
        throw 'Unexpected migration framing.'
    }
    $body = $frame.Groups[1].Value
    if ($body -cmatch '(?m)^\s*(BEGIN|COMMIT|ROLLBACK);[ \t]*$') { throw 'Nested transaction wrapper is not supported.' }
    $preflight = @"
    SET LOCAL lock_timeout = '5s';
    SET LOCAL statement_timeout = '60s';
    SELECT pg_advisory_xact_lock(831040951022);
    SET LOCAL haysa.environment = 'isolated-staging';
    DO `$preflight`$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = 'haysa_partial_purchase_receiving') THEN
        RAISE EXCEPTION 'Expected Supabase migration history was not found';
      END IF;
      IF EXISTS (SELECT 1 FROM haysa_staging_ops.migration_history
                 WHERE migration_name = '$name' AND sha256 <> '$digest') THEN
        RAISE EXCEPTION 'Migration checksum differs from the applied version';
      END IF;
      IF $catalogMarker IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM haysa_staging_ops.migration_history WHERE migration_name = '$name'
      ) THEN
        RAISE EXCEPTION 'Migration objects exist without a matching history record';
      END IF;
    END `$preflight`$;
    SELECT NOT EXISTS (SELECT 1 FROM haysa_staging_ops.migration_history WHERE migration_name = '$name') AS apply_recipe \gset
    \if :apply_recipe
"@
    # The rehearsal executes the DDL and postconditions with the same permissions,
    # then rolls them back before the real application is attempted.
    $finish = if ($Rehearsal) { 'ROLLBACK;' } else { 'COMMIT;' }
    Invoke-StagingSql (('BEGIN;', $guard, $preflight, $body,
        "INSERT INTO haysa_staging_ops.migration_history (migration_name,sha256) VALUES ('$name','$digest');",
        "NOTIFY pgrst, 'reload schema';",
        '\endif', $acceptance, $finish) -join "`n")
}

$acceptance = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'staging-direct-acceptance.sql') -Raw
if ($Migration -eq 'KitchenOrders') {
    $acceptance += "`n" + (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'staging-kitchen-acceptance.sql') -Raw)
}
$previousPassword = $env:PGPASSWORD
$previousCa = $env:PGSSLROOTCERT
$previousOptions = $env:PGOPTIONS
$previousHostAddress = $env:PGHOSTADDR
try {
    if ($Action -in @('Configure','Provision')) {
        New-Item -ItemType Directory -Path $private -Force | Out-Null
        Protect-StagingPath -Path $private
        foreach ($path in @($config, $secret, $ca)) {
            if (Test-Path -LiteralPath $path) { Protect-StagingPath -Path $path }
        }
        if (-not (Test-Path -LiteralPath $ca -PathType Leaf)) {
            Invoke-WebRequest -UseBasicParsing -Uri 'https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt' -OutFile $ca
            Protect-StagingPath -Path $ca
        }
        if ($Action -eq 'Provision') {
            Remove-Item Env:PGPASSWORD,Env:PGOPTIONS,Env:PGHOSTADDR -ErrorAction SilentlyContinue
            $env:PGSSLROOTCERT = $ca
            $bootstrap = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'bootstrap-direct-access.sql') -Raw
            $operator = "host=$PoolerHost port=5432 dbname=postgres user=postgres.$project sslmode=verify-full connect_timeout=10"
            $start = @'
SELECT to_regclass('haysa_staging_ops.identity') IS NULL AS setup_needed \gset
\if :setup_needed
'@
            $verify = @'
\endif
DO $verified$
BEGIN
  IF current_database() <> 'postgres' OR session_user <> 'postgres'
     OR NOT EXISTS (SELECT 1 FROM haysa_staging_ops.identity WHERE project_ref = 'cpcvfaunevrsmxsdlfqa')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'haysa_staging_migrator' AND rolcanlogin)
  THEN RAISE EXCEPTION 'Staging operator identity or migrator role could not be verified';
  END IF;
END $verified$;
SET password_encryption = 'scram-sha-256';
\password haysa_staging_migrator
'@
            $file = [IO.Path]::GetTempFileName()
            try {
                [IO.File]::WriteAllText($file, ($start, $bootstrap, $verify -join "`n"), $utf8)
                & $PsqlPath -X -W --dbname $operator --set ON_ERROR_STOP=1 --file $file
                if ($LASTEXITCODE -ne 0) { throw 'Could not provision the staging login.' }
            } finally {
                Remove-Item -LiteralPath $file -ErrorAction SilentlyContinue
            }
        }
        $password = Read-Host 'Staging migrator password (input hidden)' -AsSecureString
    } else {
        $password = ConvertTo-SecureString ((Get-Content -LiteralPath $secret -Raw).Trim())
    }
    if (-not $password.Length) { throw 'No password entered.' }
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
    try { $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $env:PGSSLROOTCERT = $ca
    Remove-Item Env:PGOPTIONS -ErrorAction SilentlyContinue
    Remove-Item Env:PGHOSTADDR -ErrorAction SilentlyContinue

    switch ($Action) {
        'Rehearse' { Invoke-StagingMigration $true }
        'Apply' { Invoke-StagingMigration $true; Invoke-StagingMigration $false }
        'Accept' { Invoke-StagingSql ("BEGIN READ ONLY;`n$guard`n$acceptance`nROLLBACK;") }
        'History' {
            Invoke-StagingSql @"
BEGIN READ ONLY;
$guard
SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;
SELECT migration_name, sha256, applied_at FROM haysa_staging_ops.migration_history ORDER BY applied_at;
ROLLBACK;
"@
        }
        default {
            Invoke-StagingSql ("BEGIN READ ONLY;`n$guard`nSELECT project_ref, current_database(), session_user FROM haysa_staging_ops.identity;`nROLLBACK;")
            if ($Action -in @('Configure','Provision')) {
                [IO.File]::WriteAllText($config, $PoolerHost, $utf8)
                [IO.File]::WriteAllText($secret, (ConvertFrom-SecureString $password), $utf8)
                Protect-StagingPath -Path $config
                Protect-StagingPath -Path $secret
                Write-Host 'Verified staging connection saved for the current Windows account.'
            }
        }
    }
} finally {
    $env:PGPASSWORD = $previousPassword
    $env:PGSSLROOTCERT = $previousCa
    $env:PGOPTIONS = $previousOptions
    $env:PGHOSTADDR = $previousHostAddress
    if ($null -ne $password) { $password.Dispose() }
}

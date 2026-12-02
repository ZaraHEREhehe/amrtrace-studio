# loads a dump of the real AMRTrace database (the one with the published releases) into the replay stack
param([Parameter(Mandatory = $true)][string]$Dump)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$envFile = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path -LiteralPath $envFile)) { throw 'Run start.ps1 before restoring the real data.' }
if (-not (Test-Path -LiteralPath $Dump)) { throw "Dump file not found: $Dump" }
$dumpPath = (Resolve-Path -LiteralPath $Dump).Path
$compose = @('compose', '--project-name', 'amrtrace-live-replay', '--env-file', $envFile, '-f', 'deploy/replay/compose.yml')
Push-Location $repo
try {
  & docker @compose cp $dumpPath db:/tmp/real.dump
  if ($LASTEXITCODE -ne 0) { throw 'Could not copy the dump into the replay database container.' }
  # the application database is replaced, so any earlier restore starts clean
  & docker @compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS amrtrace WITH (FORCE)'
  if ($LASTEXITCODE -ne 0) { throw 'Could not reset the application database.' }
  & docker @compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'CREATE DATABASE amrtrace'
  if ($LASTEXITCODE -ne 0) { throw 'Could not create the application database.' }
  & docker @compose exec -T db pg_restore -U postgres -d amrtrace --no-owner --no-privileges /tmp/real.dump
  if ($LASTEXITCODE -ne 0) { throw 'pg_restore reported errors. Read the messages above.' }
  & docker @compose exec -T db rm -f /tmp/real.dump
  Write-Host 'Releases now in the application database:'
  & docker @compose exec -T db psql -U postgres -d amrtrace -c 'SELECT release_id, status FROM release ORDER BY release_id'
} finally { Pop-Location }
Write-Host 'Done. Reload http://localhost:8080/ and sign in with your normal Admin account.'

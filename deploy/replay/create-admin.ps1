param([Parameter(Mandatory = $true)][string]$Username)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$envFile = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path -LiteralPath $envFile)) { throw 'Run start.ps1 before creating the isolated replay Admin.' }
$settings = Get-Content -LiteralPath $envFile -Raw | ConvertFrom-StringData
Push-Location $repo
try {
  & docker compose --project-name amrtrace-live-replay --env-file $envFile -f deploy/replay/compose.yml run --rm --no-deps `
    -e AMRTRACE_PG_HOST=db -e AMRTRACE_PG_PORT=5432 -e AMRTRACE_PG_USER=postgres `
    -e "AMRTRACE_PG_PASSWORD=$($settings.REPLAY_POSTGRES_PASSWORD)" -e AMRTRACE_PG_DBNAME=amrtrace_replay_control `
    api python -m amrtrace.api.user_admin create --username $Username --role ADMIN
  if ($LASTEXITCODE -ne 0) { throw 'Admin creation failed.' }
} finally { Pop-Location }

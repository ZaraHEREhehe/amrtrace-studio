$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$envFile = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path -LiteralPath $envFile)) { Write-Host 'Replay deployment has no local .env; nothing to stop.'; exit 0 }
Push-Location $repo
try { & docker compose --project-name amrtrace-live-replay --env-file $envFile -f deploy/replay/compose.yml stop; if ($LASTEXITCODE -ne 0) { throw 'Could not stop replay services.' } }
finally { Pop-Location }
Write-Host 'Replay services stopped; the isolated replay volume and session records were preserved.'

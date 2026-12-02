$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$envFile = Join-Path $PSScriptRoot '.env'
# use the data folder inside this clone when it is there, otherwise the path on Zara's laptop
$localData = (Join-Path $repo 'data').Replace('\', '/')
$defaultData = if (Test-Path -LiteralPath (Join-Path $localData 'manifest/sha256.txt')) { $localData } else { 'C:/FYP/amrtrace-studio/data' }

function New-SecretHex([int]$Bytes = 32) {
  # written for Windows PowerShell 5.1, which has no RandomNumberGenerator.Fill or Convert.ToHexString
  $buffer = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
  return (($buffer | ForEach-Object { $_.ToString('x2') }) -join '')
}

if (-not (Test-Path -LiteralPath $envFile)) {
  if (-not (Test-Path -LiteralPath (Join-Path $defaultData 'manifest/sha256.txt'))) {
    throw "Replay data not found at $defaultData. Set AMRTRACE_DATA_DIR in deploy/replay/.env after reviewing the runbook."
  }
  @(
    "REPLAY_POSTGRES_PASSWORD=$(New-SecretHex)"
    "REPLAY_API_PASSWORD=$(New-SecretHex)"
    "REPLAY_PROVISION_PASSWORD=$(New-SecretHex)"
    "AMRTRACE_DATA_DIR=$defaultData"
  ) | Set-Content -LiteralPath $envFile -Encoding ascii
  Write-Host 'Created deploy/replay/.env with local-only random credentials.'
}

$docker = Get-Command docker -ErrorAction SilentlyContinue
if (-not $docker) { throw 'Docker Desktop is required to start the isolated replay deployment.' }
Push-Location $repo
try {
  # the database setup is safe to repeat, and it also creates the application database on older installs
  & docker compose --project-name amrtrace-live-replay --env-file $envFile -f deploy/replay/compose.yml up -d --wait db
  if ($LASTEXITCODE -ne 0) { throw 'The replay database did not become healthy.' }
  & docker compose --project-name amrtrace-live-replay --env-file $envFile -f deploy/replay/compose.yml run --rm migrate
  if ($LASTEXITCODE -ne 0) { throw 'The replay database setup failed. Read the messages above.' }
  & docker compose --project-name amrtrace-live-replay --env-file $envFile -f deploy/replay/compose.yml up -d --build --wait --remove-orphans
  if ($LASTEXITCODE -ne 0) { throw 'The replay deployment did not become healthy. Read the compose logs and fix the reported setup issue.' }
} finally { Pop-Location }
Write-Host 'AMRTrace Studio is ready at http://localhost:8080/ . Live replay is under Administration (Admin sign-in).'
Write-Host 'First time only: load your real data with deploy/replay/restore-real-data.ps1 -Dump <path to the dump file>.'
Write-Host 'Sign in with the same Admin account as your real data once it is restored.'

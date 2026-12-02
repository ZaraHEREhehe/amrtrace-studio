$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$envFile = Join-Path $PSScriptRoot '.env'
$defaultData = 'C:/FYP/amrtrace-studio/data'

function New-SecretHex([int]$Bytes = 32) {
  $buffer = New-Object byte[] $Bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($buffer)
  return [Convert]::ToHexString($buffer).ToLowerInvariant()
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
  & docker compose --project-name amrtrace-live-replay --env-file $envFile -f deploy/replay/compose.yml up -d --build --wait
  if ($LASTEXITCODE -ne 0) { throw 'The replay deployment did not become healthy. Read the compose logs and fix the reported setup issue.' }
} finally { Pop-Location }
Write-Host 'Live replay is ready at http://localhost:18090/'
Write-Host 'Create or confirm an Admin account in the isolated replay database before signing in.'

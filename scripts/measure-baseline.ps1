# Measure the four acceptance baselines (Windows PowerShell 5.1 compatible).
# Usage:
#   powershell -NoProfile -File scripts/measure-baseline.ps1 > before.json
#   powershell -NoProfile -File scripts/measure-baseline.ps1 -SessionDir "<session dir>" > after.json
#   Compare-Object (Get-Content before.json) (Get-Content after.json)
param(
  [string]$DshHome = "$env:USERPROFILE\.dsh",
  [string]$SessionDir = ""
)

$sessions = Join-Path $DshHome 'sessions'
if (-not (Test-Path -Path $sessions)) {
  Write-Error "sessions directory not found: $sessions"
  exit 2
}

$files = @(Get-ChildItem -Path $sessions -Recurse -File -ErrorAction SilentlyContinue)
$dirs = @(Get-ChildItem -Path $sessions -Recurse -Directory -ErrorAction SilentlyContinue)
$bytes = 0
foreach ($f in $files) { $bytes += $f.Length }

# 临时会话留下的任何东西（目录名或文件名里带 tchat_）
$tempArtifacts = 0
foreach ($item in @($files) + @($dirs)) {
  if ($item.FullName -like '*tchat_*') { $tempArtifacts++ }
}

$proj = Join-Path $DshHome 'storages\session_projcache'
$projEntries = 0
if (Test-Path -Path $proj) {
  $projEntries = @(Get-ChildItem -Path $proj -File -ErrorAction SilentlyContinue).Count
}

$ws = Join-Path $DshHome 'storages\workspace.json'
$tempIds = 0
if (Test-Path -Path $ws) {
  $raw = Get-Content -Path $ws -Raw -ErrorAction SilentlyContinue
  if ($raw) { $tempIds = ([regex]::Matches($raw, 'tchat_')).Count }
}

$events = 0
if ($SessionDir -and (Test-Path -Path $SessionDir)) {
  $logs = @(Get-ChildItem -Path $SessionDir -Recurse -File -Filter *.jsonl -ErrorAction SilentlyContinue)
  foreach ($log in $logs) { $events += @(Get-Content -Path $log.FullName -ErrorAction SilentlyContinue).Count }
}

[pscustomobject]@{
  sessionsFiles    = $files.Count
  sessionsDirs     = $dirs.Count
  sessionsBytes    = [int64]$bytes
  tempArtifacts    = $tempArtifacts
  projcacheEntries = $projEntries
  workspaceTempIds = $tempIds
  sessionEvents    = $events
} | ConvertTo-Json

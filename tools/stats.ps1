<#
.SYNOPSIS
Collects this package's npm download and GitHub traffic numbers once, prints
them, and appends one JSON line to a local log.

.DESCRIPTION
Read-only against npm and GitHub. The GitHub credential comes from the OS
credential store through git's credential helper; the token is never printed.
Numbers that a platform does not report yet (npm returns 404 for a package with
no data) are stored as null instead of failing.

.PARAMETER Package
npm package name.

.PARAMETER Repo
GitHub repository as owner/name.

.PARAMETER LogPath
JSONL file the run appends to.
#>
param(
  [string]$Package = '@cui-lab/dsh-notify',
  [string]$Repo = 'cui-lab-cn/dsh-notify',
  [string]$LogPath = (Join-Path $env:USERPROFILE '.dsh\dsh-notify-stats.jsonl')
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$ua = 'Mozilla/5.0 (dsh-notify stats)'

function Get-Json($url, $headers) {
  try {
    if ($headers) { return Invoke-RestMethod -Uri $url -Headers $headers -UserAgent $ua -TimeoutSec 25 }
    return Invoke-RestMethod -Uri $url -UserAgent $ua -TimeoutSec 25
  } catch {
    if ($_.Exception.Response.StatusCode.value__ -eq 404) { return $null }
    Write-Warning "request failed: $url ($($_.Exception.Response.StatusCode.value__))"
    return $null
  }
}

# --- npm downloads -------------------------------------------------------
$encoded = $Package -replace '/', '%2F'
$week = Get-Json "https://api.npmjs.org/downloads/point/last-week/$encoded"
$month = Get-Json "https://api.npmjs.org/downloads/point/last-month/$encoded"

# --- GitHub --------------------------------------------------------------
$env:GCM_INTERACTIVE = 'never'
$env:GIT_TERMINAL_PROMPT = '0'
$fields = @{}
("protocol=https`nhost=github.com`n`n" | & git credential fill 2>&1) |
  ForEach-Object { if ("$_" -match '^([^=]+)=(.*)$') { $fields[$matches[1]] = $matches[2] } }
$headers = if ($fields['password']) {
  @{ Authorization = "Bearer $($fields['password'])"; 'User-Agent' = 'dsh-notify-stats'; Accept = 'application/vnd.github+json' }
} else { $null }

$repoInfo = $null; $views = $null; $clones = $null; $assetDownloads = $null
if ($headers) {
  $repoInfo = Get-Json "https://api.github.com/repos/$Repo" $headers
  $views = Get-Json "https://api.github.com/repos/$Repo/traffic/views" $headers
  $clones = Get-Json "https://api.github.com/repos/$Repo/traffic/clones" $headers
  $releases = Get-Json "https://api.github.com/repos/$Repo/releases" $headers
  if ($releases) {
    $assetDownloads = 0
    foreach ($release in $releases) {
      foreach ($asset in $release.assets) { $assetDownloads += [int]$asset.download_count }
    }
  }
} else {
  Write-Warning 'no GitHub credential available; GitHub columns stay empty'
}

$entry = [ordered]@{
  at            = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
  package       = $Package
  npmWeek       = if ($week) { [int]$week.downloads } else { $null }
  npmMonth      = if ($month) { [int]$month.downloads } else { $null }
  stars         = if ($repoInfo) { [int]$repoInfo.stargazers_count } else { $null }
  forks         = if ($repoInfo) { [int]$repoInfo.forks_count } else { $null }
  watchers      = if ($repoInfo) { [int]$repoInfo.subscribers_count } else { $null }
  openIssues    = if ($repoInfo) { [int]$repoInfo.open_issues_count } else { $null }
  views14d      = if ($views) { [int]$views.count } else { $null }
  viewsUnique   = if ($views) { [int]$views.uniques } else { $null }
  clones14d     = if ($clones) { [int]$clones.count } else { $null }
  clonesUnique  = if ($clones) { [int]$clones.uniques } else { $null }
  assetDownloads = $assetDownloads
}

# --- previous run, for a delta line --------------------------------------
$previous = $null
if (Test-Path -LiteralPath $LogPath) {
  $last = Get-Content -LiteralPath $LogPath -Tail 1 -Encoding UTF8
  if ($last) { try { $previous = $last | ConvertFrom-Json } catch { $previous = $null } }
}

$delta = {
  param($name)
  if ($null -eq $previous -or $null -eq $entry[$name] -or $null -eq $previous.$name) { return '' }
  $value = [int]$entry[$name] - [int]$previous.$name
  if ($value -eq 0) { return ' (=)' }
  return " ($(if ($value -gt 0) { '+' } else { '' })$value)"
}

Write-Host "dsh-notify stats  $($entry.at)"
Write-Host ("  npm downloads   week: {0}{1}   month: {2}" -f $(if ($null -eq $entry.npmWeek) { 'no data yet' } else { $entry.npmWeek }), (& $delta 'npmWeek'), $(if ($null -eq $entry.npmMonth) { 'no data yet' } else { $entry.npmMonth }))
Write-Host ("  GitHub repo     stars: {0}{1}   forks: {2}   watchers: {3}   open issues: {4}" -f $entry.stars, (& $delta 'stars'), $entry.forks, $entry.watchers, $entry.openIssues)
Write-Host ("  traffic (14 d)  views: {0} ({1} unique)   clones: {2} ({3} unique)" -f $entry.views14d, $entry.viewsUnique, $entry.clones14d, $entry.clonesUnique)
Write-Host ("  release assets  downloads: {0}" -f $entry.assetDownloads)
Write-Host "  log: $LogPath"

$dir = Split-Path -Parent $LogPath
if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
($entry | ConvertTo-Json -Compress) | Add-Content -LiteralPath $LogPath -Encoding UTF8

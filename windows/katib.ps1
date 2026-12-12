# Katib on Windows, through Docker: start it (if needed) and open a project.
#
#   windows\katib.cmd                          open Katib (the last project)
#   windows\katib.cmd "C:\path\to\project"     open that project
#   windows\katib.cmd "C:\path\to\file.brhn"   open its project and the file
#   windows\katib.cmd -Build                   rebuild Katib's image first (after an update)
#   windows\katib.cmd -Stop                    stop Katib
#
# Every fixed drive of this computer (C:, D:, ...) is shared with Katib's
# container, so any project on the computer can be opened. In this mode Katib
# answers only this computer (127.0.0.1). windows\install.ps1 adds "Open in
# Katib" to Explorer and opens .brhn files with a double click.

param(
  [Parameter(Position = 0)] [string] $Path = "",
  [switch] $Build,
  [switch] $Stop
)
$ErrorActionPreference = "Stop"
$katib = Split-Path -Parent $PSScriptRoot
$port = if ($env:ALBURHAN_PORT) { $env:ALBURHAN_PORT } else { "8080" }

function Show-Problem([string] $text) {
  Write-Host $text -ForegroundColor Red
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($text, "Katib")
  } catch { Read-Host "Press Enter to close" }
  exit 1
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Show-Problem "Docker is not installed. Install Docker Desktop (https://www.docker.com/products/docker-desktop/) and try again."
}

# Docker Desktop must be running.
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  $desktop = Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"
  if (Test-Path $desktop) {
    Write-Host "Starting Docker Desktop..."
    Start-Process $desktop
    for ($i = 0; $i -lt 90; $i++) {
      Start-Sleep -Seconds 2
      docker info *> $null
      if ($LASTEXITCODE -eq 0) { break }
    }
  }
  docker info *> $null
  if ($LASTEXITCODE -ne 0) { Show-Problem "Docker Desktop is not running. Start it, then try again." }
}

# Share every fixed drive: C: comes from docker-compose.windows.yml, the
# others are written to docker-compose.drives.local.yml.
$drives = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object { $_.DeviceID.Substring(0, 1).ToUpper() })
if (-not ($drives -contains "C")) { $drives = @("C") + $drives }
$mounts = ($drives | ForEach-Object { "/host/$($_.ToLower())=${_}:\" }) -join "|"
$lines = @(
  "# Written by windows\katib.ps1: every fixed drive of this computer. Do not edit.",
  "services:",
  "  alburhan:",
  "    environment:",
  "      KATIB_HOST_MOUNTS: '$mounts'",
  "    volumes:"
)
foreach ($d in $drives) {
  if ($d -eq "C") { continue }
  $lines += "      - type: bind"
  $lines += "        source: '${d}:\'"
  $lines += "        target: /host/$($d.ToLower())"
}
if ($drives.Count -eq 1) { $lines = $lines[0..($lines.Count - 2)] }
Set-Content -Path (Join-Path $katib "docker-compose.drives.local.yml") -Value $lines -Encoding ascii

# The AlBurhan folder next to this one, if there is one, is the AlBurhan built into
# the image (otherwise Docker takes it from GitHub).
$sibling = Join-Path (Split-Path -Parent $katib) "AlBurhan"
if (-not $env:KATIB_ALBURHAN_SRC -and (Test-Path (Join-Path $sibling "AlBurhan.lean"))) { $env:KATIB_ALBURHAN_SRC = "../AlBurhan" }

$files = @("-f", "docker-compose.yml", "-f", "docker-compose.windows.yml", "-f", "docker-compose.drives.local.yml")
Push-Location $katib
try {
  if ($Stop) { docker compose @files down; exit $LASTEXITCODE }
  Write-Host "Starting Katib (the first time, Docker builds it: this takes several minutes)..."
  # --remove-orphans: also stops a container left from an older name of the service.
  $up = @("compose") + $files + @("up", "-d", "--remove-orphans")
  if ($Build) { $up += "--build" }
  docker @up
  if ($LASTEXITCODE -ne 0) { Show-Problem "Katib could not start. Run windows\katib.cmd from a terminal to see Docker's messages." }
} finally { Pop-Location }

# Wait until the page answers.
$base = "http://localhost:$port/"
$ready = $false
for ($i = 0; $i -lt 120; $i++) {
  try { Invoke-WebRequest -Uri $base -UseBasicParsing -TimeoutSec 2 *> $null; $ready = $true; break }
  catch { Start-Sleep -Seconds 1 }
}
if (-not $ready) { Show-Problem "Katib did not answer on $base. See: docker compose logs alburhan" }

$url = $base
if ($Path) {
  $full = (Resolve-Path -LiteralPath $Path -ErrorAction SilentlyContinue)
  if (-not $full) { Show-Problem "Not found: $Path" }
  $url += "?project=" + [uri]::EscapeDataString($full.ProviderPath)
}
Start-Process $url

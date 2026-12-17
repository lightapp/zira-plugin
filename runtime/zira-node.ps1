# Runs Node.js for Zira on Windows without asking the user to install it (see zira-node.sh).
# 1. ZIRA_NODE, or a Node.js 20+ already on PATH (never this plugin's own bin\node.cmd shim);
# 2. else the runtime Zira keeps in %USERPROFILE%\.zira\runtime (ZIRA_HOME\runtime);
# 3. else download the pinned official build from nodejs.org once, check its SHA-256 from
#    node-runtime.json, unpack it there and use it.
# Usage: zira-node.ps1 [-NoDownload] [-Print] SCRIPT [ARGS...]
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
$download = $true; $print = $false
$rest = New-Object System.Collections.Generic.List[string]
foreach ($a in $args) {
  if ($rest.Count -eq 0 -and $a -eq '-NoDownload') { $download = $false; continue }
  if ($rest.Count -eq 0 -and $a -eq '-Print') { $print = $true; continue }
  $rest.Add([string]$a)
}
$manifest = Get-Content -Raw -LiteralPath (Join-Path $here 'node-runtime.json') | ConvertFrom-Json

function Test-Node([string]$path) {
  if (-not $path -or -not (Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
  # No double quotes in the expression: Windows PowerShell 5.1 strips them from native arguments.
  try { $major = & $path -p 'parseInt(process.versions.node)' 2>$null; return ([int]$major -ge [int]$manifest.minimumMajor) } catch { return $false }
}
function Invoke-Node([string]$path) {
  if ($print) { Write-Output $path; exit 0 }
  # Started directly, not with &: PowerShell 5.1 drops quotes and empty arguments. The child keeps stdin and stdout.
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = $path; $info.UseShellExecute = $false; $info.WorkingDirectory = (Get-Location).ProviderPath
  $info.Arguments = (@($rest | ForEach-Object { '"' + (($_ -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1') + '"' }) -join ' ')
  $process = [Diagnostics.Process]::Start($info)
  $process.WaitForExit()
  exit $process.ExitCode
}

if ($env:ZIRA_NODE -and (Test-Node $env:ZIRA_NODE)) { Invoke-Node $env:ZIRA_NODE }
$ownBin = (Join-Path $root 'bin').TrimEnd('\')
foreach ($dir in ($env:PATH -split ';')) {
  if (-not $dir -or $dir.TrimEnd('\') -ieq $ownBin) { continue }
  $candidate = Join-Path $dir 'node.exe'
  if (Test-Node $candidate) { Invoke-Node $candidate }
}

$arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$platform = if ($arch -eq 'ARM64') { 'win-arm64' } else { 'win-x64' }
$entry = $manifest.files.$platform
$base = if ($env:ZIRA_HOME) { $env:ZIRA_HOME } else { Join-Path $env:USERPROFILE '.zira' }
$runtime = Join-Path $base 'runtime'
$target = Join-Path $runtime "node-v$($manifest.version)-$platform"
$nodeExe = Join-Path $target 'node.exe'
if (Test-Node $nodeExe) { Invoke-Node $nodeExe }
if (-not $download) { exit 3 }

New-Item -ItemType Directory -Force -Path $runtime | Out-Null
$lock = Join-Path $runtime ".lock-$platform"
$waited = 0
while ($true) {
  try { New-Item -ItemType Directory -Path $lock -ErrorAction Stop | Out-Null; break } catch {
    if (Test-Node $nodeExe) { Invoke-Node $nodeExe }
    if ((Get-Item -LiteralPath $lock).CreationTime -lt (Get-Date).AddMinutes(-10)) { Remove-Item -Recurse -Force -LiteralPath $lock; continue }
    if ($waited -ge 300) { [Console]::Error.WriteLine('Zira: still waiting for the Node.js download'); exit 2 }
    Start-Sleep -Seconds 1; $waited++
  }
}
try {
  if (-not (Test-Node $nodeExe)) {
    [Console]::Error.WriteLine("Zira: getting Node.js $($manifest.version) for $platform (one time, about 35 MB)...")
    $archive = Join-Path $runtime ".download-$PID.zip"
    $staging = Join-Path $runtime ".staging-$PID"
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri ($manifest.baseUrl + $entry.file) -OutFile $archive
    # .NET, not Get-FileHash or Expand-Archive: those fail to load when PowerShell 7 started this process.
    $sha = [Security.Cryptography.SHA256]::Create(); $stream = [IO.File]::OpenRead($archive)
    try { $got = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() } finally { $stream.Dispose() }
    if ($got -ne $entry.sha256) { Remove-Item -Force -LiteralPath $archive; [Console]::Error.WriteLine('Zira: the Node.js download did not match its checksum; nothing was installed'); exit 2 }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $staging)
    if (Test-Path -LiteralPath $target) { Remove-Item -Recurse -Force -LiteralPath $target }
    Move-Item -LiteralPath (Join-Path $staging ($entry.file -replace '\.zip$', '')) -Destination $target
    Remove-Item -Recurse -Force -LiteralPath $archive, $staging -ErrorAction SilentlyContinue
  }
} finally {
  Remove-Item -Recurse -Force -LiteralPath $lock -ErrorAction SilentlyContinue
}
if (-not (Test-Node $nodeExe)) { [Console]::Error.WriteLine('Zira: the downloaded Node.js does not start'); exit 2 }
Invoke-Node $nodeExe

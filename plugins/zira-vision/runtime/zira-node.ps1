# Runs Node.js for Zira on Windows without asking the user to install it (see zira-node.sh).
# 1. ZIRA_NODE, or a Node.js 20+ already on PATH (never this plugin's own bin\node.cmd shim);
# 2. else the runtime Zira keeps in %USERPROFILE%\.zira\runtime (ZIRA_HOME\runtime);
# 3. else download the pinned official build from nodejs.org once, check its SHA-256 from
#    node-runtime.json, unpack it there and use it.
#    Claude Code gives a server 30 seconds to start, and after one failure skips it for 15 minutes.
#    So for Zira's MCP server this script answers the handshake itself (first-start.json), and the
#    server takes over when Node.js is there (ZIRA_MCP_STARTED). The download is its own process: it
#    finishes even when this one is stopped.
# Usage: zira-node.ps1 [-NoDownload] [-Print] SCRIPT [ARGS...]   (-Fetch: only download; used by the launcher)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
$download = $true; $print = $false; $fetch = $false
$rest = New-Object System.Collections.Generic.List[string]
foreach ($a in $args) {
  if ($rest.Count -eq 0 -and $a -eq '-NoDownload') { $download = $false; continue }
  if ($rest.Count -eq 0 -and $a -eq '-Print') { $print = $true; continue }
  if ($rest.Count -eq 0 -and $a -eq '-Fetch') { $fetch = $true; continue }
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

if (-not $fetch) {
  if ($env:ZIRA_NODE -and (Test-Node $env:ZIRA_NODE)) { Invoke-Node $env:ZIRA_NODE }
  $ownBin = (Join-Path $root 'bin').TrimEnd('\')
  foreach ($dir in ($env:PATH -split ';')) {
    if (-not $dir -or $dir.TrimEnd('\') -ieq $ownBin) { continue }
    $candidate = Join-Path $dir 'node.exe'
    if (Test-Node $candidate) { Invoke-Node $candidate }
  }
}

$arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$platform = if ($arch -eq 'ARM64') { 'win-arm64' } else { 'win-x64' }
$entry = $manifest.files.$platform
$base = if ($env:ZIRA_HOME) { $env:ZIRA_HOME } else { Join-Path $env:USERPROFILE '.zira' }
$runtime = Join-Path $base 'runtime'
$target = Join-Path $runtime "node-v$($manifest.version)-$platform"
$nodeExe = Join-Path $target 'node.exe'
if (-not $fetch) {
  if (Test-Node $nodeExe) { Invoke-Node $nodeExe }
  if (-not $download) { exit 3 }
  New-Item -ItemType Directory -Force -Path $runtime | Out-Null
  [Console]::Error.WriteLine("Zira: getting Node.js $($manifest.version) for $platform (one time, about 35 MB)...")
  # Through the shell, so the download does not hold this process's stdin and stdout and outlives it.
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = 'powershell.exe'; $info.UseShellExecute = $true; $info.WindowStyle = 'Hidden'
  $info.Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $MyInvocation.MyCommand.Path + '" -Fetch'
  $fetching = [Diagnostics.Process]::Start($info)
  if (-not $print -and $rest.Count -and $rest[0] -match '[\\/]mcp-server\.mjs$') {
    # Claude Code may ask another question first (server/discover). Then come `initialize` and
    # `tools/list`; the list is empty until the server takes over and announces the real one. Nothing
    # follows before that answer; read line by line, byte by byte, and no more.
    $in = [Console]::OpenStandardInput(); $out = [Console]::OpenStandardOutput()
    while ($env:ZIRA_MCP_STARTED -ne '1') {
      $bytes = New-Object System.Collections.Generic.List[byte]
      while (($b = $in.ReadByte()) -ge 0 -and $b -ne 10) { $bytes.Add([byte]$b) }
      if ($b -lt 0) { exit 0 }
      $line = [Text.Encoding]::UTF8.GetString($bytes.ToArray())
      if ($line -notmatch '"id"\s*:\s*(\d+|"[^"]*")') { continue }
      $id = $Matches[1]
      if ($line -match '"method"\s*:\s*"initialize"') {
        $body = '"result":' + (Get-Content -Raw -LiteralPath (Join-Path $here 'first-start.json')).Trim()
      } elseif ($line -match '"method"\s*:\s*"tools/list"') {
        $body = '"result":{"tools":[]}'
        $env:ZIRA_MCP_STARTED = '1'
      } else { $body = '"error":{"code":-32601,"message":"Method not found"}' }
      $answer = [Text.Encoding]::UTF8.GetBytes('{"jsonrpc":"2.0","id":' + $id + ',' + $body + "}`n")
      $out.Write($answer, 0, $answer.Length); $out.Flush()
    }
  }
  $fetching.WaitForExit()
  if (Test-Node $nodeExe) { Invoke-Node $nodeExe }
  $log = Join-Path $runtime 'download-error.txt'
  $why = if (Test-Path -LiteralPath $log) { Get-Content -Raw -LiteralPath $log } else { 'the downloaded Node.js does not start' }
  [Console]::Error.WriteLine("Zira: $why"); exit 2
}

$log = Join-Path $runtime 'download-error.txt'
Remove-Item -Force -LiteralPath $log -ErrorAction SilentlyContinue
$lock = Join-Path $runtime ".lock-$platform"
$owner = Join-Path $lock 'pid'
$waited = 0
while ($true) {
  try { New-Item -ItemType Directory -Path $lock -ErrorAction Stop | Out-Null; break } catch {
    # Another Zira process is downloading: use its result, or take over when it is gone or stuck.
    if (Test-Node $nodeExe) { exit 0 }
    $id = Get-Content -LiteralPath $owner -ErrorAction SilentlyContinue | Select-Object -First 1
    $item = Get-Item -LiteralPath $lock -ErrorAction SilentlyContinue
    if (($id -and -not (Get-Process -Id $id -ErrorAction SilentlyContinue)) -or ($item -and $item.CreationTime -lt (Get-Date).AddMinutes(-10))) {
      Remove-Item -Recurse -Force -LiteralPath $lock -ErrorAction SilentlyContinue; continue
    }
    if ($waited -ge 600) { exit 2 }
    Start-Sleep -Seconds 1; $waited++
  }
}
$archive = Join-Path $runtime ".download-$PID.zip"
$staging = Join-Path $runtime ".staging-$PID"
try {
  Set-Content -LiteralPath $owner -Value $PID
  if (Test-Node $nodeExe) { exit 0 }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing -Uri ($manifest.baseUrl + $entry.file) -OutFile $archive
  # .NET, not Get-FileHash or Expand-Archive: those fail to load when PowerShell 7 started this process.
  $sha = [Security.Cryptography.SHA256]::Create(); $stream = [IO.File]::OpenRead($archive)
  try { $got = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() } finally { $stream.Dispose() }
  if ($got -ne $entry.sha256) { throw 'the Node.js download did not match its checksum; nothing was installed' }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($archive, $staging)
  if (Test-Path -LiteralPath $target) { Remove-Item -Recurse -Force -LiteralPath $target }
  Move-Item -LiteralPath (Join-Path $staging ($entry.file -replace '\.zip$', '')) -Destination $target
} catch {
  Set-Content -LiteralPath $log -Value "could not get Node.js: $($_.Exception.Message)"
  exit 2
} finally {
  Remove-Item -Recurse -Force -LiteralPath $archive, $staging, $lock -ErrorAction SilentlyContinue
}

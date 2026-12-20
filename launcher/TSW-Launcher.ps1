# TSW Launcher (gaming PC): brings the controller profiles from GitHub into the TSW Controller App's config
# folder, then starts the TSW Controller App, TSW Route Guides (serve --lan) and Train Sim World.
#
# Start it with TSW-Launcher.cmd (double-click). Settings: launcher-settings.json next to this script, written
# on the first run; edit the paths there. Log of the last run: launcher.log next to this script.
#
# What the sync does (download only, the repo is public, no sign-in):
#   profiles\*.json        an exact copy of the repo's profiles folder; a profile that is not in the repo is moved
#                          to removed-profiles\<date> next to this script (not deleted)
#   sdl_mappings\*.json    added and updated, nothing removed
#   calibration\*.json     placed only when the file does not exist yet
#   program.json           never touched
# When GitHub cannot be reached the sync is skipped and the programs start with what is on the PC.
#
# After the programs are started the window stays open. Closing it (the X, Ctrl+C or Enter) asks the programs
# named by the quit...OnClose settings to quit, with the same close request the X of their own window sends
# (taskkill without /F), never by force. Train Sim World is left alone.
#
# Switches: -SyncOnly  sync, start nothing        -NoSync   start the programs without syncing
#           -DryRun    show what would happen, change and start nothing
#           -NoPause   never wait: the window closes at once and quits nothing
param([switch]$SyncOnly, [switch]$NoSync, [switch]$DryRun, [switch]$NoPause)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$settingsPath = Join-Path $here 'launcher-settings.json'
$logPath = Join-Path $here 'launcher.log'
$script:warnings = 0

function Write-Log([string]$Text, [string]$Color) {
  if ($Color) { Write-Host $Text -ForegroundColor $Color } else { Write-Host $Text }
  try { Add-Content -LiteralPath $logPath -Value $Text -Encoding UTF8 } catch {}
}
function Say([string]$Text) { Write-Log $Text $null }
function Step([string]$Text) { Write-Log '' $null; Write-Log $Text 'Cyan' }
function Warn([string]$Text) { $script:warnings++; Write-Log ('  ! ' + $Text) 'Yellow' }

try { Set-Content -LiteralPath $logPath -Value ("TSW Launcher " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) -Encoding UTF8 } catch {}
Write-Host 'TSW Launcher' -ForegroundColor Green
if ($DryRun) { Say 'Dry run: nothing is changed or started.' }

# ---- settings ----
$defaults = [ordered]@{
  controllerApp     = 'C:\Games\TSW\tswcontrollerapp\tsw-controller-app.exe'
  controllerAppArgs = ''
  routeGuides       = 'C:\Games\TSW\TSWRouteGuides\TSWRouteGuides.exe'
  routeGuidesArgs   = 'serve --lan'
  configDir         = ''
  steamAppId        = 4678800
  tswArgs           = '-HTTPAPI'
  tswProcess        = 'TrainSimWorld'
  quitControllerAppOnClose = $true
  # needs a TSW Route Guides release that quits on a close request: an older one only loses its icon and serves on
  quitRouteGuidesOnClose   = $true
  repo            = 'TheJAG/tsw-controller-profiles'
  branch            = 'main'
}
$s = @{}
foreach ($k in $defaults.Keys) { $s[$k] = $defaults[$k] }
if (Test-Path -LiteralPath $settingsPath) {
  try {
    $json = Get-Content -LiteralPath $settingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($k in $defaults.Keys) { if ($json.PSObject.Properties.Name -contains $k -and $null -ne $json.$k) { $s[$k] = $json.$k } }
  } catch { Warn "launcher-settings.json cannot be read ($($_.Exception.Message)); using the built-in paths." }
} elseif (-not $DryRun) {
  try { $defaults | ConvertTo-Json | Set-Content -LiteralPath $settingsPath -Encoding UTF8; Say "Settings file written: $settingsPath" }
  catch { Warn "Could not write $settingsPath ($($_.Exception.Message))." }
}
$configDir = [string]$s.configDir
if (-not $configDir) { $configDir = Join-Path $env:APPDATA 'tswcontrollerapp\config' }

# ---- sync ----
function Get-GitBlobSha([string]$Path) {
  # the id git gives a file's content: sha1 of "blob <length>\0" + content
  $bytes = [IO.File]::ReadAllBytes($Path)
  $head = [Text.Encoding]::ASCII.GetBytes('blob ' + $bytes.Length + [char]0)
  $sha = [Security.Cryptography.SHA1]::Create()
  try {
    [void]$sha.TransformBlock($head, 0, $head.Length, $null, 0)
    [void]$sha.TransformFinalBlock($bytes, 0, $bytes.Length)
    return (($sha.Hash | ForEach-Object { $_.ToString('x2') }) -join '')
  } finally { $sha.Dispose() }
}
function Get-GitHub([string]$Url, [string]$Accept) {
  if (-not $Accept) { $Accept = 'application/vnd.github+json' }
  return Invoke-RestMethod -Uri $Url -Headers @{ Accept = $Accept } -UserAgent 'tsw-launcher' -UseBasicParsing -TimeoutSec 20
}
function Get-Listing([string]$Repo, [object[]]$RootTree, [string]$Folder) {
  # name -> blob id of the *.json files directly in one folder of the repo
  $entry = $RootTree | Where-Object { $_.path -eq $Folder -and $_.type -eq 'tree' }
  if (-not $entry) { throw "the repo has no folder '$Folder'" }
  $tree = Get-GitHub "https://api.github.com/repos/$Repo/git/trees/$($entry.sha)"
  if ($tree.truncated) { throw "the listing of '$Folder' came back incomplete" }
  $map = @{}
  foreach ($e in $tree.tree) { if ($e.type -eq 'blob' -and $e.path -like '*.json') { $map[$e.path] = $e.sha } }
  return $map
}
function Sync-Folder([string]$Folder, [hashtable]$Remote, [string]$Mode, [string]$RawBase) {
  # Mode: mirror (exact copy), update (add and update), ifmissing (place only when absent)
  $dir = Join-Path $configDir $Folder
  if (-not (Test-Path -LiteralPath $dir)) { if (-not $DryRun) { New-Item -ItemType Directory -Force -Path $dir | Out-Null } }
  $added = 0; $updated = 0; $same = 0; $failed = 0; $removed = 0
  $web = New-Object System.Net.WebClient
  try {
    foreach ($name in ($Remote.Keys | Sort-Object)) {
      $local = Join-Path $dir $name
      $exists = Test-Path -LiteralPath $local
      if ($exists -and $Mode -eq 'ifmissing') { $same++; continue }
      if ($exists -and (Get-GitBlobSha $local) -eq $Remote[$name]) { $same++; continue }
      if ($DryRun) { if ($exists) { $updated++; Say "  would update $Folder\$name" } else { $added++; Say "  would add $Folder\$name" }; continue }
      $tmp = $local + '.download'
      try {
        $web.Headers['User-Agent'] = 'tsw-launcher'
        $web.DownloadFile($RawBase + '/' + $Folder + '/' + [uri]::EscapeDataString($name), $tmp)
        if ((Get-GitBlobSha $tmp) -ne $Remote[$name]) { throw 'the download does not match the repo' }
        Move-Item -LiteralPath $tmp -Destination $local -Force
        if ($exists) { $updated++ } else { $added++ }
      } catch {
        $failed++
        if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
        Warn "$Folder\$name not downloaded: $($_.Exception.Message)"
      }
    }
  } finally { $web.Dispose() }
  if ($Mode -eq 'mirror' -and (Test-Path -LiteralPath $dir)) {
    $extra = @(Get-ChildItem -LiteralPath $dir -Filter '*.json' -File | Where-Object { -not $Remote.ContainsKey($_.Name) })
    if ($extra.Count) {
      $bin = Join-Path (Join-Path $here 'removed-profiles') (Get-Date -Format 'yyyyMMdd-HHmmss')
      foreach ($f in $extra) {
        if ($DryRun) { Say "  would remove $Folder\$($f.Name) (not in the repo)" }
        else {
          if (-not (Test-Path -LiteralPath $bin)) { New-Item -ItemType Directory -Force -Path $bin | Out-Null }
          Move-Item -LiteralPath $f.FullName -Destination (Join-Path $bin $f.Name) -Force
          Say "  removed $Folder\$($f.Name) (not in the repo; kept in $bin)"
        }
        $removed++
      }
    }
  }
  $line = "  $Folder`: $added added, $updated updated, $same unchanged"
  if ($Mode -eq 'mirror') { $line += ", $removed removed" }
  if ($failed) { $line += ", $failed failed" }
  Say $line
}

if (-not $NoSync) {
  Step "Profiles from github.com/$($s.repo) -> $configDir"
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $commit = ([string](Get-GitHub "https://api.github.com/repos/$($s.repo)/commits/$($s.branch)" 'application/vnd.github.sha')).Trim()
    if ($commit -notmatch '^[0-9a-f]{40}$') { throw 'GitHub did not return a commit id' }
    $root = Get-GitHub "https://api.github.com/repos/$($s.repo)/git/trees/$commit"
    $profiles = Get-Listing $s.repo $root.tree 'profiles'
    $mappings = Get-Listing $s.repo $root.tree 'sdl_mappings'
    $calibration = Get-Listing $s.repo $root.tree 'calibration'
    # an empty listing would empty the folder: never mirror from it
    if ($profiles.Count -eq 0) { throw 'the repo lists no profiles' }
    Say "  repo at commit $($commit.Substring(0,7)): $($profiles.Count) profiles"
    $raw = "https://raw.githubusercontent.com/$($s.repo)/$commit"
    Sync-Folder 'profiles' $profiles 'mirror' $raw
    Sync-Folder 'sdl_mappings' $mappings 'update' $raw
    Sync-Folder 'calibration' $calibration 'ifmissing' $raw
  } catch {
    Warn "Sync skipped: $($_.Exception.Message)"
    Say '  The programs start with the profiles already on this PC.'
  }
}

# ---- programs ----
function Start-Program([string]$Label, [string]$Exe, [string]$ExeArgs, [string]$MustHaveArg) {
  if (-not (Test-Path -LiteralPath $Exe)) { Warn "$Label not found at $Exe. Set the path in launcher-settings.json."; return }
  $file = [IO.Path]::GetFileName($Exe)
  $name = [IO.Path]::GetFileNameWithoutExtension($Exe)
  if (Get-Process -Name $name -ErrorAction SilentlyContinue) {
    if ($MustHaveArg) {
      $lines = @(Get-CimInstance Win32_Process -Filter "Name='$file'" -ErrorAction SilentlyContinue | ForEach-Object { $_.CommandLine })
      if ($lines.Count -and -not ($lines | Where-Object { $_ -match [regex]::Escape($MustHaveArg) })) {
        Warn "$Label is running, but not started with '$MustHaveArg'. Close it and start the launcher again."; return
      }
    }
    Say "  $Label is already running."; return
  }
  if ($DryRun) { Say "  would start $Exe $ExeArgs"; return }
  $p = @{ FilePath = $Exe; WorkingDirectory = (Split-Path -Parent $Exe) }
  if ($ExeArgs) { $p.ArgumentList = $ExeArgs }
  try { Start-Process @p; Say "  $Label started." } catch { Warn "$Label did not start: $($_.Exception.Message)" }
}

if (-not $SyncOnly) {
  Step 'Programs'
  Start-Program 'TSW Controller App' ([string]$s.controllerApp) ([string]$s.controllerAppArgs) $null
  $serveArg = ([string]$s.routeGuidesArgs -split '\s+' | Where-Object { $_ })[0]
  Start-Program 'TSW Route Guides' ([string]$s.routeGuides) ([string]$s.routeGuidesArgs) $serveArg

  if (Get-Process -Name ([string]$s.tswProcess) -ErrorAction SilentlyContinue) { Say '  Train Sim World is already running.' }
  else {
    $steam = $null
    try { $steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -ErrorAction Stop).SteamExe } catch {}
    $tswArgs = ("-applaunch $($s.steamAppId) $($s.tswArgs)").Trim()
    if ($steam -and (Test-Path -LiteralPath $steam)) {
      if ($DryRun) { Say "  would start $steam $tswArgs" }
      else { try { Start-Process -FilePath $steam -ArgumentList $tswArgs; Say '  Train Sim World started through Steam.' } catch { Warn "Train Sim World did not start: $($_.Exception.Message)" } }
    } else {
      # Steam's own launch options apply here, so -HTTPAPI must be set in Steam for this game
      if ($DryRun) { Say "  would open steam://rungameid/$($s.steamAppId)" }
      else { try { Start-Process "steam://rungameid/$($s.steamAppId)"; Say '  Train Sim World started through the steam:// link (Steam not found in the registry).' } catch { Warn "Train Sim World did not start: $($_.Exception.Message)" } }
    }
  }
}

# ---- stay open; closing the window quits the helper programs ----
$quitFiles = @()
if ($s.quitControllerAppOnClose -eq $true) { $quitFiles += [IO.Path]::GetFileName([string]$s.controllerApp) }
if ($s.quitRouteGuidesOnClose -eq $true) { $quitFiles += [IO.Path]::GetFileName([string]$s.routeGuides) }
if ($quitFiles.Count -and -not $SyncOnly -and -not $DryRun -and -not $NoPause) {
  $taskkill = Join-Path $env:SystemRoot 'System32\taskkill.exe'
  $killArgs = ($quitFiles | ForEach-Object { '/IM "' + $_ + '"' }) -join ' '
  $names = ($quitFiles | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_) }) -join ' and '
  # Windows gives a console program about five seconds when its window is closed. PowerShell cannot run script
  # code at that moment, so a few lines of C# take the close event and send the close request.
  $armed = $false
  try {
    Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class TswLauncherWindow {
  private delegate bool Handler(int ctrlType);
  [DllImport("kernel32.dll")] private static extern bool SetConsoleCtrlHandler(Handler handler, bool add);
  private static Handler keep; private static string exe; private static string args; private static int done;
  public static bool Watch(string taskkillExe, string taskkillArgs) {
    exe = taskkillExe; args = taskkillArgs; keep = new Handler(OnControl);
    return SetConsoleCtrlHandler(keep, true);
  }
  // any way the console ends: Ctrl+C, Ctrl+Break, the window closed, logoff, shutdown
  private static bool OnControl(int ctrlType) { Quit(); return false; }
  public static void Quit() {
    if (Interlocked.Exchange(ref done, 1) == 1) return;
    try {
      ProcessStartInfo i = new ProcessStartInfo(exe, args);
      i.UseShellExecute = false; i.CreateNoWindow = true;
      using (Process p = Process.Start(i)) { p.WaitForExit(3000); }
    } catch (Exception) { }
  }
}
'@
    $armed = [TswLauncherWindow]::Watch($taskkill, $killArgs)
  } catch { Warn "Closing this window will not quit $names ($($_.Exception.Message)). Press Enter here instead." }
  Write-Log '' $null
  if ($script:warnings) { Write-Log "$($script:warnings) warning(s) above. Log: $logPath" 'Yellow' }
  Write-Log "Leave this window open while you play. Closing it, or pressing Enter here, quits $names." 'Green'
  try { [void](Read-Host) } catch {}
  if ($armed) { [TswLauncherWindow]::Quit() }
  else { try { Start-Process -FilePath $taskkill -ArgumentList $killArgs -WindowStyle Hidden -Wait } catch {} }
  Write-Log "Asked $names to quit." $null
  if ($script:warnings) { exit 1 }
  exit 0
}

Write-Log '' $null
if ($script:warnings) {
  Write-Log "Finished with $($script:warnings) warning(s). Log: $logPath" 'Yellow'
  if (-not $NoPause) { try { [void](Read-Host 'Press Enter to close') } catch {} }
  exit 1
}
Write-Log 'Done.' 'Green'
if (-not $NoPause) { Start-Sleep -Seconds 3 }
exit 0

# Faulkob 0.5.2 - Windows-Setup
#
# Aufruf:  Setup-Faulkob.bat per Doppelklick, oder .\Setup-Faulkob.ps1 (Standardmodell qwen3:14b, ca. 16 GB VRAM empfohlen)
#          .\Setup-Faulkob.ps1 -Model qwen3:8b   (für Grafikkarten mit weniger VRAM)
#
# Das Skript kann gefahrlos erneut ausgeführt werden (Update/Reparatur).

[CmdletBinding()]
param(
  [string]$Model = "qwen3:14b"
)

$ErrorActionPreference = "Stop"
$Version = "0.5.2"
$Port = 8787
$OllamaUrl = "http://127.0.0.1:11434"
$InstallDir = Join-Path $env:LOCALAPPDATA "Faulkob"
$ServerDir = Join-Path $InstallDir "local-server"
$ServerPath = Join-Path $ServerDir "server.js"
$ExtensionDir = Join-Path $InstallDir "extension"
$ConfigPath = Join-Path $InstallDir "config.json"
$LogPath = Join-Path $InstallDir "server.log"
$VbsPath = Join-Path $InstallDir "start-hidden.vbs"
$StartupDir = [Environment]::GetFolderPath("Startup")
$Source = $PSScriptRoot

function Write-Step([string]$Text) {
  Write-Host "`n$Text" -ForegroundColor Yellow
}

function Write-Utf8NoBom([string]$Path, [string]$Text) {
  # Node.js kann JSON mit BOM nicht lesen; Set-Content -Encoding UTF8 schreibt in PowerShell 5.1 aber eine BOM.
  [IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding $false))
}

function Update-SessionPath {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}

function Assert-Winget {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw "winget wurde nicht gefunden. Bitte zuerst 'App-Installer' aus dem Microsoft Store installieren und Setup erneut starten."
  }
}

function Get-NodeExe {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) { return $null }
  $versionText = & $cmd.Source --version
  if ($versionText -match '^v(\d+)\.' -and [int]$Matches[1] -ge 18) { return $cmd.Source }
  Write-Warning "Gefundene Node.js-Version $versionText ist zu alt (mindestens 18 nötig)."
  return $null
}

function Get-OllamaExe {
  $cmd = Get-Command ollama -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $candidates = @("$env:LOCALAPPDATA\Programs\Ollama\ollama.exe", "$env:ProgramFiles\Ollama\ollama.exe")
  return $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}

function Test-Ollama {
  try {
    Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 3 | Out-Null
    return $true
  } catch {
    return $false
  }
}

function Stop-FaulkobService {
  # Ein noch laufender alter Dienst würde den Port blockieren, der neue Code liefe dann erst nach einem Neustart.
  $procs = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($ServerPath, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
  foreach ($p in $procs) {
    Write-Host "Beende laufenden Faulkob-Dienst (PID $($p.ProcessId)) ..."
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
  }
  if ($procs.Count -gt 0) { Start-Sleep -Seconds 1 }
}

function New-Token {
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  return -join ($bytes | ForEach-Object { $_.ToString("x2") })
}

$Failed = $false
try {
  Write-Host "=== Faulkob $Version Setup ===" -ForegroundColor Cyan
  Write-Host "Installationsordner: $InstallDir"
  Write-Host "Modell: $Model"

  foreach ($dir in "extension", "local-server") {
    if (-not (Test-Path (Join-Path $Source $dir))) {
      throw "Ordner '$dir' fehlt neben dem Setup-Skript. Bitte die ZIP vollständig entpacken."
    }
  }
  if ((Resolve-Path $Source).Path.TrimEnd("\") -ieq $InstallDir.TrimEnd("\")) {
    throw "Bitte das Setup aus dem entpackten ZIP-Ordner starten, nicht aus $InstallDir."
  }

  Write-Step "[1/6] Kopiere Programmdateien ..."
  Stop-FaulkobService
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  foreach ($dir in "extension", "local-server") {
    # Alte Version vollständig ersetzen, damit keine veralteten Dateien liegen bleiben.
    $target = Join-Path $InstallDir $dir
    if (Test-Path $target) { Remove-Item -Recurse -Force $target }
    Copy-Item -Path (Join-Path $Source $dir) -Destination $target -Recurse -Force
  }

  Write-Step "[2/6] Prüfe Node.js ..."
  $NodeExe = Get-NodeExe
  if (-not $NodeExe) {
    Assert-Winget
    Write-Host "Installiere Node.js LTS ..."
    winget install --id OpenJS.NodeJS.LTS --exact --silent --accept-package-agreements --accept-source-agreements
    Update-SessionPath
    $NodeExe = Get-NodeExe
    if (-not $NodeExe) { throw "Node.js wurde nicht gefunden. Starte Windows neu und führe das Setup erneut aus." }
  }
  Write-Host "Node.js: $NodeExe"

  Write-Step "[3/6] Prüfe Ollama ..."
  $OllamaExe = Get-OllamaExe
  if (-not $OllamaExe) {
    Assert-Winget
    Write-Host "Installiere Ollama ..."
    winget install --id Ollama.Ollama --exact --silent --accept-package-agreements --accept-source-agreements
    Update-SessionPath
    $OllamaExe = Get-OllamaExe
    if (-not $OllamaExe) { throw "Ollama wurde nicht gefunden. Starte Windows neu und führe das Setup erneut aus." }
  }
  Write-Host "Ollama: $OllamaExe"

  Write-Step "[4/6] Schreibe Konfiguration ..."
  $Token = $null
  if (Test-Path $ConfigPath) {
    try { $Token = [string](Get-Content $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json).token } catch { $Token = $null }
  }
  if (-not $Token -or $Token.Length -lt 32) { $Token = New-Token }
  $ServerConfig = [ordered]@{
    version    = $Version
    port       = $Port
    model      = $Model
    token      = $Token
    ollamaPath = $OllamaExe
    ollamaUrl  = $OllamaUrl
  }
  Write-Utf8NoBom $ConfigPath ($ServerConfig | ConvertTo-Json)
  Write-Utf8NoBom (Join-Path $ExtensionDir "config.json") ([ordered]@{ port = $Port; token = $Token } | ConvertTo-Json)
  Write-Host "Konfiguration: $ConfigPath"

  Write-Step "[5/6] Lade KI-Modell $Model herunter (mehrere GB, das kann dauern) ..."
  $TempOllama = $null
  if (-not (Test-Ollama)) {
    # 'ollama pull' braucht einen laufenden Ollama-Server.
    Write-Host "Starte Ollama vorübergehend für den Download ..."
    $TempOllama = Start-Process -FilePath $OllamaExe -ArgumentList "serve" -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 30 -and -not (Test-Ollama); $i++) { Start-Sleep -Seconds 1 }
    if (-not (Test-Ollama)) { throw "Ollama startet nicht. Bitte die Ollama-Installation prüfen." }
  }
  try {
    & $OllamaExe pull $Model
    if ($LASTEXITCODE -ne 0) { throw "Modell-Download fehlgeschlagen. Prüfe deine Internetverbindung und führe das Setup erneut aus." }
  } finally {
    if ($TempOllama) { Stop-Process -Id $TempOllama.Id -Force -ErrorAction SilentlyContinue }
  }

  Write-Step "[6/6] Richte Faulkob-Hintergrunddienst ein ..."
  $Vbs = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "$ServerDir"
WshShell.Run """$NodeExe"" ""$ServerPath""", 0, False
"@
  # UTF-16 statt ASCII, damit Pfade mit Umlauten (z. B. C:\Users\Jürgen) funktionieren.
  Set-Content -Path $VbsPath -Value $Vbs -Encoding Unicode

  $ShortcutPath = Join-Path $StartupDir "Faulkob Control Service.lnk"
  $Wsh = New-Object -ComObject WScript.Shell
  $Shortcut = $Wsh.CreateShortcut($ShortcutPath)
  $Shortcut.TargetPath = "$env:WINDIR\System32\wscript.exe"
  $Shortcut.Arguments = "`"$VbsPath`""
  $Shortcut.WorkingDirectory = $InstallDir
  $Shortcut.Description = "Startet den lokalen Faulkob-Steuerdienst bei der Anmeldung."
  $Shortcut.Save()

  Start-Process -FilePath "$env:WINDIR\System32\wscript.exe" -ArgumentList "`"$VbsPath`""
  $ServiceOk = $false
  for ($i = 0; $i -lt 15 -and -not $ServiceOk; $i++) {
    Start-Sleep -Seconds 1
    try {
      $Status = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/status" -Headers @{ "X-Faulkob-Token" = $Token } -TimeoutSec 3
      $ServiceOk = [bool]$Status.controller
    } catch {
      $ServiceOk = $false
    }
  }
  if ($ServiceOk) {
    Write-Host "Hintergrunddienst läuft." -ForegroundColor Green
  } else {
    Write-Warning "Der Hintergrunddienst antwortet nicht. Details stehen in $LogPath"
  }

  Write-Host "`nFertig! Faulkob wurde eingerichtet." -ForegroundColor Green
  Write-Host "Chrome-Erweiterung: $ExtensionDir"
  Write-Host "Erstinstallation: chrome://extensions > Entwicklermodus > Entpackte Erweiterung laden > obigen Ordner wählen."
  Write-Host "Update: In chrome://extensions bei Faulkob auf 'Neu laden' klicken."
} catch {
  $Failed = $true
  Write-Host "`nFEHLER: $($_.Exception.Message)" -ForegroundColor Red
} finally {
  Read-Host "`nEnter zum Schließen"
}
if ($Failed) { exit 1 }

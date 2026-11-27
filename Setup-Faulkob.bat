@echo off
rem Faulkob - Setup per Doppelklick.
rem Startet Setup-Faulkob.ps1 mit PowerShell, ohne dass die Ausfuehrungsrichtlinie
rem geaendert werden muss. Parameter werden durchgereicht, z. B.:
rem   Setup-Faulkob.bat -Model qwen3:8b
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if not exist "%~dp0Setup-Faulkob.ps1" (
  echo FEHLER: Setup-Faulkob.ps1 fehlt neben dieser Datei. Bitte die ZIP vollstaendig entpacken.
  pause
  exit /b 1
)
where powershell.exe >nul 2>nul
if errorlevel 1 (
  echo FEHLER: Windows PowerShell wurde nicht gefunden.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-Faulkob.ps1" %*
set "FAULKOB_EXIT=%ERRORLEVEL%"
endlocal & exit /b %FAULKOB_EXIT%

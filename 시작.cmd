@echo off
setlocal
cd /d "%~dp0app"
chcp 65001 >nul
title ADK Kiosk
powershell.exe -NoProfile -Command "$n=(Get-Command node.exe -ErrorAction SilentlyContinue).Source; if($n -and [int](& $n -p 'process.versions.node.split(String.fromCharCode(46))[0]') -lt 20){$n=$null}; if(!$n){$pkg=Get-AppxPackage *CodexPrimaryRuntime* | Select-Object -First 1; if($pkg){$n=Join-Path $pkg.InstallLocation 'dependencies\node\bin\node.exe'}}; if(!$n -or !(Test-Path -LiteralPath $n)){Write-Host 'Node.js 20+ required. https://nodejs.org';exit 1}; & $n server.cjs --open; exit $LASTEXITCODE"
if errorlevel 1 pause

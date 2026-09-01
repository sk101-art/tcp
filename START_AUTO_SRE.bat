@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-auto-sre.ps1"
set "AUTO_SRE_EXIT=%ERRORLEVEL%"
if not "%AUTO_SRE_EXIT%"=="0" pause
exit /b %AUTO_SRE_EXIT%

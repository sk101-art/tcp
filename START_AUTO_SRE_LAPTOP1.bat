@echo off
setlocal enabledelayedexpansion
title Auto-SRE Laptop 1 Autonomous Runtime Supervisor

:: Detect current script directory (works in any deployment path)
for %%i in ("%~dp0.") do set "LAPTOP1_ROOT=%%~fi"
cd /d "!LAPTOP1_ROOT!"

:: Auto-detect venv (works in submodule or standalone)
if exist "laptop1-codex-validation\.venv-phase1\Scripts\python.exe" (
    set "PYTHON=!LAPTOP1_ROOT!\laptop1-codex-validation\.venv-phase1\Scripts\python.exe"
) else if exist ".venv-phase1\Scripts\python.exe" (
    set "PYTHON=!LAPTOP1_ROOT!\.venv-phase1\Scripts\python.exe"
) else (
    for /f "delims=" %%i in ('where python') do set "PYTHON=%%i"
)

if not exist "!PYTHON!" (
    echo [ERROR] Python interpreter not found at !PYTHON!
    echo [HINT] Create venv: python -m venv laptop1-codex-validation\.venv-phase1
    pause
    exit /b 1
)

set PID_FILE=runtime\engine\laptop1_engine.pid

echo ============================================================
echo        AUTO-SRE LAPTOP 1 - AUTONOMOUS CONTROL PLANE
echo ============================================================
echo.

rem 1. Singleton Check
if exist "%PID_FILE%" (
    for /f "tokens=*" %%i in (%PID_FILE%) do set ENGINE_PID=%%i
    powershell -NoProfile -Command ^
      "$p=Get-CimInstance Win32_Process -Filter \"ProcessId=%ENGINE_PID%\" -ErrorAction SilentlyContinue; if($p -and $p.CommandLine -match 'laptop1_engine_service.py'){exit 0} else {exit 1}"
    if not errorlevel 1 (
        echo [INFO] Laptop1 engine already running ^(PID %ENGINE_PID%^).
        exit /b 0
    )
)

:: Load config\demo.env if present (without overwriting existing env vars)
if exist "config\demo.env" (
    for /f "usebackq tokens=1,* delims==" %%A in ("config\demo.env") do (
        set "LINE_KEY=%%A"
        if not "!LINE_KEY!"=="" if not "!LINE_KEY:~0,1!"=="#" (
            if not defined %%A set "%%A=%%B"
        )
    )
)
if not defined PORT (
    if defined UI_PORT (set "PORT=%UI_PORT%") else (set "PORT=3001")
)

echo [1/2] Starting infrastructure stack (Docker, collectors, integration service)...
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "scripts\start-auto-sre.ps1" -SkipPhase1Run
if errorlevel 1 (
    echo [ERROR] Infrastructure stack startup failed.
    pause
    exit /b 1
)

echo.
echo [2/2] Starting singleton Laptop 1 Engine Service...
"%PYTHON%" scripts\laptop1_engine_service.py %*

endlocal

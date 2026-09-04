@echo off
setlocal
title Auto-SRE Laptop 1 Autonomous Runtime Supervisor

cd /d "C:\Users\sujay\Downloads\tcp_aum"

set PYTHON=c:\Users\sujay\Downloads\tcp_aum\laptop1-codex-validation\.venv-phase1\Scripts\python.exe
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

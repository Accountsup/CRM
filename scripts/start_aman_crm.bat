@echo off
title AMAN CRM - Local Server Launcher
echo ============================================
echo           AMAN CRM - STARTING...
echo ============================================

for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4 Address"') do (
    set LAN_IP=%%a
    goto :found_ip
)
:found_ip
set LAN_IP=%LAN_IP: =%
if "%LAN_IP%"=="" set LAN_IP=127.0.0.1

echo.
echo Detected Laptop LAN IP : %LAN_IP%
echo Web CRM URL            : http://%LAN_IP%:5173
echo Backend API URL        : http://%LAN_IP%:8000
echo Android Server Address : http://%LAN_IP%:8000
echo.
echo Starting FastAPI Backend...
start "AMAN CRM Backend" cmd /k "cd /d %~dp0..\backend && python -m uvicorn app.main:app --host 0.0.0.0 --port 8000"

echo Starting React Web Frontend...
start "AMAN CRM Frontend" cmd /k "cd /d %~dp0..\frontend && npm run dev"

echo.
echo AMAN CRM is starting in two new windows.
echo Open http://%LAN_IP%:5173 in your browser.
pause

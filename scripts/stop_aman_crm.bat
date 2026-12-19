@echo off
title AMAN CRM - Stop Server
echo Stopping AMAN CRM Backend and Frontend...
taskkill /FI "WINDOWTITLE eq AMAN CRM Backend*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq AMAN CRM Frontend*" /T /F >nul 2>&1
echo AMAN CRM stopped.
pause

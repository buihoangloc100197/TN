@echo off
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
echo Stopping ZOREN AI Localization Servers...
if not exist "%ROOT_DIR%\backend\storage" mkdir "%ROOT_DIR%\backend\storage"
type nul > "%ROOT_DIR%\backend\storage\STOP_SERVERS"
timeout /t 3 /nobreak >nul
taskkill /F /IM node.exe /FI "WINDOWTITLE eq ZOREN*" >nul 2>&1
echo Servers stopped.

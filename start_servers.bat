@echo off
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
echo Starting ZOREN AI Localization Servers (Port 3000 & Port 4000)...
start "" pythonw "%ROOT_DIR%\tools\daemon_supervisor.pyw"
echo Done! Servers are running in background.
timeout /t 2 /nobreak >nul

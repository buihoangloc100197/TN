@echo off
chcp 65001 >nul
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
title ZOREN AI - KHOI CHAY HE THONG
echo =====================================================================
echo       ZOREN AI VIDEO LOCALIZATION - BAT TOAN BO MAY CHU HE THONG
echo =====================================================================
echo.
echo [1/3] Dang don dep cac tien trinh cu tren cong 3000 va 4000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000.*LISTENING"') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":4000.*LISTENING"') do taskkill /f /pid %%a >nul 2>&1

echo.
echo [2/3] Dang khoi chay May chu Backend API (Port 4000)...
start "ZOREN Backend API (Port 4000)" cmd /k "cd /d "%ROOT_DIR%\backend" && node dist/main.js"

echo.
echo [3/3] Dang khoi chay May chu Frontend UI (Port 3000)...
start "ZOREN Frontend UI (Port 3000)" cmd /k "cd /d "%ROOT_DIR%\frontend" && npm run start"

echo.
echo [OK] Dang khoi dong... Cho 5 giay de he thong san sang...
timeout /t 5 >nul

echo [OK] Dang mo trinh duyet web...
start http://localhost:3000
pause

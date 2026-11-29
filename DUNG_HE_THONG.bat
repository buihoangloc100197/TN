@echo off
chcp 65001 >nul
title ZOREN AI - DỪNG TOÀN BỘ HỆ THỐNG
echo =====================================================================
echo       ZOREN AI VIDEO LOCALIZATION - DỪNG VÀ GIẢI PHÓNG HỆ THỐNG
echo =====================================================================
echo.
echo Đang quét và tắt các tiến trình máy chủ trên Port 3000 và Port 4000...

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000.*LISTENING"') do (
    echo [OK] Đang dừng Frontend Web UI (PID: %%a)...
    taskkill /f /pid %%a >nul 2>&1
)

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":4000.*LISTENING"') do (
    echo [OK] Đang dừng Backend API (PID: %%a)...
    taskkill /f /pid %%a >nul 2>&1
)

echo.
echo =====================================================================
echo  ĐÃ GIẢI PHÓNG TOÀN BỘ CỔNG MẠNG VÀ TẮT MÁY CHỦ THÀNH CÔNG!
echo =====================================================================
echo.
pause

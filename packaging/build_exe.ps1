<#
.SYNOPSIS
  Build full Windows desktop executable (ZOREN_Studio.exe) and optional Inno Setup installer (ZOREN_AI_Studio_Setup.exe).
#>
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "=== [1/4] Building Backend (NestJS dist/) ===" -ForegroundColor Cyan
npm --prefix backend run build

Write-Host "=== [2/4] Building Frontend (Next.js .next/) ===" -ForegroundColor Cyan
npm --prefix frontend run build

Write-Host "=== [3/4] Compiling Desktop Launcher (dist_exe\ZOREN_Studio.exe) ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "$Root\dist_exe" | Out-Null
python -m PyInstaller `
  --noconfirm `
  --clean `
  --onefile `
  --windowed `
  --name "ZOREN_Studio" `
  --distpath "$Root\dist_exe" `
  --workpath "$Root\packaging\build" `
  --specpath "$Root\packaging" `
  "$Root\packaging\zoren_launcher.py"

Write-Host "=== [4/4] Checking Inno Setup Compiler (ISCC.exe) ===" -ForegroundColor Cyan
$iscc = Get-Command iscc -ErrorAction SilentlyContinue
if (-not $iscc) {
  $defaultIscc = "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
  if (Test-Path $defaultIscc) { $iscc = $defaultIscc }
}

if ($iscc) {
  Write-Host "Compiling full Windows Installer: dist_exe\ZOREN_AI_Studio_Setup.exe ..." -ForegroundColor Green
  & $iscc "$Root\packaging\ZOREN_Setup.iss"
} else {
  Write-Host "Inno Setup 6 (ISCC.exe) chua cai tren may. Da xuat thanh cong: dist_exe\ZOREN_Studio.exe" -ForegroundColor Yellow
  Write-Host "De tao them file cai dat 1-click ZOREN_AI_Studio_Setup.exe, cai Inno Setup 6 roi chay lai script nay." -ForegroundColor Yellow
}

Write-Host "DONE! Output folder: $Root\dist_exe" -ForegroundColor Green

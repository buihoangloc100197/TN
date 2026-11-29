# Watchdog tự động phục hồi máy chủ ZOREN SaaS (Port 3000 & Port 4000) dùng đường dẫn tương đối
$rootDir = Split-Path -Parent $PSScriptRoot
$backendDir = Join-Path $rootDir "backend"
$frontendDir = Join-Path $rootDir "frontend"
$nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $nodeExe) { $nodeExe = "node" }
$npmCmd = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $npmCmd) { $npmCmd = "npm" }

while ($true) {
    $conn4000 = Get-NetTCPConnection -LocalPort 4000 -ErrorAction SilentlyContinue
    if (-not $conn4000) {
        Start-Process -FilePath $nodeExe -ArgumentList "dist/main.js" -WorkingDirectory $backendDir -WindowStyle Hidden
    }

    $conn3000 = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue
    if (-not $conn3000) {
        Start-Process -FilePath $npmCmd -ArgumentList "run start" -WorkingDirectory $frontendDir -WindowStyle Hidden
    }

    Start-Sleep -Seconds 6
}

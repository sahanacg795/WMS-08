# ==============================================================================
# WMS MVP Launcher (Windows PowerShell)
# ==============================================================================
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " [WMS MVP] Hubballi Central Logistics & Warehousing Hub" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

Set-Location $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[Error] Node.js 18+ is required but was not found in PATH." -ForegroundColor Red
    Write-Host "Install it from https://nodejs.org/ and reopen your terminal." -ForegroundColor Yellow
    exit 1
}

& node -v *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[Error] Node.js failed to start. Reinstall Node.js 18+." -ForegroundColor Red
    exit 1
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "[Error] npm is required but was not found in PATH. Reinstall Node.js 18+." -ForegroundColor Red
    exit 1
}

& npm -v *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[Error] npm failed to start. Reinstall Node.js 18+." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path "node_modules") -or -not (Test-Path "backend/node_modules") -or -not (Test-Path "frontend/node_modules")) {
    Write-Host "[Setup] Installing dependencies..." -ForegroundColor Yellow
    & npm run install:all
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[Error] Dependency installation failed." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

if (-not (Test-Path "backend/.env")) {
    Copy-Item "backend/.env.example" "backend/.env" -ErrorAction Stop
    Write-Host "`nCreated backend/.env from backend/.env.example." -ForegroundColor Yellow
    Write-Host "Set your MySQL user/password in backend/.env, then run .\run.ps1 again." -ForegroundColor Yellow
    exit 1
}

Write-Host "`n[Launch] Starting Backend (port 4000) and Frontend (port 3000)..." -ForegroundColor Green
& npm start
exit $LASTEXITCODE

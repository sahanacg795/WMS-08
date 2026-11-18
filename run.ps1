# ==============================================================================
# WMS MVP Launcher (Windows PowerShell)
# ==============================================================================
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " 🏭 WMS MVP — Hubballi Central Logistics & Warehousing Hub" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

Set-Location $PSScriptRoot

if (-not (Test-Path "node_modules") -or -not (Test-Path "backend/node_modules") -or -not (Test-Path "frontend/node_modules")) {
    Write-Host "📦 First-time setup: Installing dependencies..." -ForegroundColor Yellow
    npm run install:all
}

if (-not (Test-Path "backend/.env")) {
    Copy-Item "backend/.env.example" "backend/.env"
    Write-Host "`nCreated backend/.env from backend/.env.example." -ForegroundColor Yellow
    Write-Host "Set your MySQL user/password in backend/.env, then run .\run.ps1 again." -ForegroundColor Yellow
    exit 1
}

Write-Host "`n🚀 Starting Backend (port 4000) and Frontend (port 3000)..." -ForegroundColor Green
npm start

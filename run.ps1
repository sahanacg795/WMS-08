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

Write-Host "`n🚀 Starting Backend (port 4000) and Frontend (port 3000)..." -ForegroundColor Green
npm start

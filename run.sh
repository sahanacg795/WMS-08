#!/usr/bin/env bash
# ==============================================================================
# WMS MVP Launcher (macOS / Linux)
# ==============================================================================
set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"
cd "$DIR"

echo "=========================================================="
echo " 🏭 WMS MVP — Hubballi Central Logistics & Warehousing Hub"
echo "=========================================================="

if [ ! -d "node_modules" ] || [ ! -d "backend/node_modules" ] || [ ! -d "frontend/node_modules" ]; then
    echo "📦 First-time setup: Installing dependencies..."
    npm run install:all
fi

if [ ! -f "backend/.env" ]; then
    cp backend/.env.example backend/.env
    echo ""
    echo "Created backend/.env from backend/.env.example."
    echo "Set your MySQL user/password in backend/.env, then run ./run.sh again."
    exit 1
fi

echo "🚀 Starting Backend (port 4000) & Frontend (port 3000)..."
npm start

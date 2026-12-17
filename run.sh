#!/usr/bin/env bash
# ==============================================================================
# WMS MVP Launcher (macOS / Linux)
# ==============================================================================
set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"
cd "$DIR"

echo "=========================================================="
echo " [WMS MVP] Hubballi Central Logistics & Warehousing Hub"
echo "=========================================================="

# Ensure Homebrew / standard Node paths are available in non-login shells
if [ "$(uname -s)" = "Darwin" ]; then
    for p in /opt/homebrew/bin /usr/local/bin; do
        if [ -d "$p" ] && [[ ":$PATH:" != *":$p:"* ]]; then
            PATH="$p:$PATH"
        fi
    done
    export PATH
fi

if ! command -v node >/dev/null 2>&1; then
    echo "[Error] Node.js 18+ is required but was not found in PATH."
    echo "Install it from https://nodejs.org/ or via your package manager."
    exit 1
fi

if ! node -v >/dev/null 2>&1; then
    echo "[Error] Node.js is installed at $(command -v node) but failed to start."
    if [ "$(uname -s)" = "Darwin" ] && command -v brew >/dev/null 2>&1; then
        echo "If you installed Node with Homebrew, run: brew upgrade node"
    fi
    exit 1
fi

if ! command -v npm >/dev/null 2>&1 || ! npm -v >/dev/null 2>&1; then
    echo "[Error] npm is missing or failed to start. Reinstall Node.js 18+."
    exit 1
fi

if [ ! -d "node_modules" ] || [ ! -d "backend/node_modules" ] || [ ! -d "frontend/node_modules" ]; then
    echo "[Setup] Installing dependencies..."
    npm run install:all
fi

if [ ! -f "backend/.env" ]; then
    cp backend/.env.example backend/.env
    echo ""
    echo "Created backend/.env from backend/.env.example."
    echo "Set your MySQL user/password in backend/.env, then run ./run.sh again."
    exit 1
fi

echo "[Launch] Starting Backend (port 4000) & Frontend (port 3000)..."
npm start

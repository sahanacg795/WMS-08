@echo off
REM ==============================================================================
REM WMS MVP Launcher (Windows Command Prompt)
REM ==============================================================================
echo ==========================================================
echo  [WMS MVP] Hubballi Central Logistics ^& Warehousing Hub
echo ==========================================================

cd /d "%~dp0"

IF NOT EXIST "node_modules" (
    echo [Setup] Installing root dependencies...
    call npm install
)
IF NOT EXIST "backend\node_modules" (
    echo [Setup] Installing backend dependencies...
    cd backend && call npm install && cd ..
)
IF NOT EXIST "frontend\node_modules" (
    echo [Setup] Installing frontend dependencies...
    cd frontend && call npm install && cd ..
)

IF NOT EXIST "backend\.env" (
    copy "backend\.env.example" "backend\.env" >nul
    echo.
    echo [Setup] Created backend\.env from backend\.env.example.
    echo [Setup] Set your MySQL user/password in backend\.env, then run run.bat again.
    pause
    exit /b 1
)

echo.
echo [Launch] Starting Backend on http://localhost:4000 and Frontend on http://localhost:3000...
echo.
call npm start
pause

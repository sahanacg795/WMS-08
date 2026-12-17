@echo off
REM ==============================================================================
REM WMS MVP Launcher (Windows Command Prompt)
REM ==============================================================================
echo ==========================================================
echo  [WMS MVP] Hubballi Central Logistics ^& Warehousing Hub
echo ==========================================================

pushd "%~dp0"

where node >nul 2>&1
IF ERRORLEVEL 1 (
    echo [Error] Node.js 18+ is required but was not found in PATH.
    echo Install it from https://nodejs.org/ and reopen Command Prompt.
    popd
    pause
    exit /b 1
)

call node -v >nul 2>&1
IF ERRORLEVEL 1 (
    echo [Error] Node.js failed to start. Reinstall Node.js 18+.
    popd
    pause
    exit /b 1
)

where npm >nul 2>&1
IF ERRORLEVEL 1 (
    echo [Error] npm was not found in PATH. Reinstall Node.js 18+.
    popd
    pause
    exit /b 1
)

call npm -v >nul 2>&1
IF ERRORLEVEL 1 (
    echo [Error] npm failed to start. Reinstall Node.js 18+.
    popd
    pause
    exit /b 1
)

IF NOT EXIST "node_modules\" (
    echo [Setup] Installing root dependencies...
    call npm install
    IF ERRORLEVEL 1 (
        echo [Error] Root npm install failed.
        popd
        pause
        exit /b 1
    )
)
IF NOT EXIST "backend\node_modules\" (
    echo [Setup] Installing backend dependencies...
    call npm install --prefix backend
    IF ERRORLEVEL 1 (
        echo [Error] Backend npm install failed.
        popd
        pause
        exit /b 1
    )
)
IF NOT EXIST "frontend\node_modules\" (
    echo [Setup] Installing frontend dependencies...
    call npm install --prefix frontend
    IF ERRORLEVEL 1 (
        echo [Error] Frontend npm install failed.
        popd
        pause
        exit /b 1
    )
)

IF NOT EXIST "backend\.env" (
    copy "backend\.env.example" "backend\.env" >nul
    echo.
    echo [Setup] Created backend\.env from backend\.env.example.
    echo [Setup] Set your MySQL user/password in backend\.env, then run run.bat again.
    popd
    pause
    exit /b 1
)

echo.
echo [Launch] Starting Backend on http://localhost:4000 and Frontend on http://localhost:3000...
echo.
call npm start
set "EXIT_CODE=%ERRORLEVEL%"
popd
pause
exit /b %EXIT_CODE%

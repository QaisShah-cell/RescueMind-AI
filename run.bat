@echo off
setlocal
title RescueMind AI Platform v2.0
cd /d "%~dp0"

echo.
echo  ╔════════════════════════════════════════════════════╗
echo  ║          RescueMind AI — Platform v2.0             ║
echo  ║   Intelligent Disaster Response Decision Support   ║
echo  ╚════════════════════════════════════════════════════╝
echo.

REM ---- 1. find Python
set PY=
python --version >nul 2>nul && set PY=python
if "%PY%"=="" py --version >nul 2>nul && set PY=py
if "%PY%"=="" goto nopython

REM ---- 2. create a private environment (first time or if copied from another PC)
if not exist venv\Scripts\python.exe goto makeenv
venv\Scripts\python.exe --version >nul 2>nul && goto haveenv
echo Existing virtual environment is from another Python install. Rebuilding...
rmdir /s /q venv
:makeenv
echo Creating virtual environment (first time only)...
%PY% -m venv venv
if errorlevel 1 goto failed
:haveenv

REM ---- 3. install packages (first time only, needs internet)
if exist venv\installed.flag goto installed
echo Installing required packages (first time only, needs internet)...
venv\Scripts\python.exe -m pip install --upgrade pip -q
venv\Scripts\python.exe -m pip install -r requirements.txt -q
if errorlevel 1 goto failed
echo done> venv\installed.flag
:installed

REM ---- 4. ensure React frontend bundle exists
if exist frontend\dist\index.html goto havefrontend
where npm >nul 2>nul && (
  echo Building React frontend...
  pushd frontend
  if not exist node_modules call npm install
  call npm run build
  popd
)
:havefrontend

REM ---- 5. start platform
echo.
echo  ✅ RescueMind AI Platform is starting...
echo.
echo  🌐 Portal (all dashboards):  http://127.0.0.1:8000
echo  🧭 Command Center:           http://127.0.0.1:8000/coordinator
echo  🏥 Hospital Dashboard:       http://127.0.0.1:8000/hospital
echo  📊 Management Overview:      http://127.0.0.1:8000/management
echo  📱 Public SOS:               http://127.0.0.1:8000/public
echo  ⚙️  Infrastructure Admin:     http://127.0.0.1:8000/admin
echo  📖 API Docs:                 http://127.0.0.1:8000/docs
echo.
echo  Keep this window open. Press Ctrl+C to stop.
echo.

start "" cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:8000"
venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
goto end

:nopython
echo.
echo  ❌ Python not found!
echo.
echo  1. Download Python 3.9+ from https://www.python.org/downloads/
echo  2. During install, TICK "Add Python to PATH"
echo  3. Run this file again.
goto end

:failed
echo.
echo  ❌ Setup failed. Check internet connection and try again.
echo     If it keeps failing, delete the "venv" folder and retry.

:end
echo.
pause

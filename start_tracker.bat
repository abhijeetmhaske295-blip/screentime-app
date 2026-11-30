@echo off
cd /d "C:\study all language\screentime"
if not exist "logs" mkdir "logs"
echo. >> "logs\startup.log"
echo ===== Tracker launch: %date% %time% ===== >> "logs\startup.log"
".venv\Scripts\python.exe" -m backend.main >> "logs\startup.log" 2>&1
echo Tracker exited with code %errorlevel% at %date% %time% >> "logs\startup.log"

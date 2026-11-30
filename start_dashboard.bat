@echo off
cd /d "C:\study all language\screentime\frontend"
echo. >> "..\logs\frontend.log"
echo ===== Dashboard launch: %date% %time% ===== >> "..\logs\frontend.log"
call npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort >> "..\logs\frontend.log" 2>&1
echo Dashboard exited with code %errorlevel% at %date% %time% >> "..\logs\frontend.log"

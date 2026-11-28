Screen Time Tracker

A privacy-first, local-only desktop screen time tracker and analytics dashboard for Windows and macOS. It tracks active application usage (including movie and media playback) in the background, stores all history locally in SQLite, and presents daily goals, weekly trends, Focus Score categories, and per-app breakdowns in a single-instance Electron tray app.

Download

Pre-built installers for Windows (.exe) and macOS (.dmg / .zip) are available on the Releases page.

Windows: Download and run Screen Time Tracker Setup 0.0.0.exe. If Windows SmartScreen appears, click More info → Run anyway.

macOS (Apple Silicon): Open Screen Time Tracker-0.0.0-arm64.dmg and drag Screen Time Tracker to Applications. On first launch, right-click → Open to bypass Gatekeeper, and grant Accessibility permission in System Settings if prompted so the tracker can read the frontmost app.

Features

100% Local & Private: Usage data is stored locally in SQLite (screentime.db) with no cloud sync or external telemetry.

Smart Idle & Movie/Media Tracking: Polls the active foreground app every 2 seconds and pauses after 60+ seconds of inactivity—while continuing to count time when you're watching movies or shows (detecting active audio via pycaw or fullscreen media/browsers on Windows, and PreventUserIdleDisplaySleep on macOS).

System Tray & Auto-Start at Login: Starts quietly in the system tray (with a single-instance lock) and includes an Auto-Start at Login toggle in Settings (app.setLoginItemSettings).

Focus Score & App Categories: Tag apps as Focus, Browsing, Entertainment, or Other in Insights to track your Focus Score and time split.

Analytics Dashboard: Built with React, TypeScript, Recharts, and Lucide—featuring daily goal progress, weekly usage charts, and per-app rankings.

Bundled Standalone Backend: Packages the Python FastAPI server with PyInstaller so end users can run the app without installing Python.

Architecture

Backend (backend/)

FastAPI + Uvicorn (127.0.0.1:8000) serving /health, /stats, /stats/daily, and /limits.

SQLite (backend/database.py) storing per-app daily usage (configurable via SCREENTIME_DB_PATH, defaulting to the user-data directory in packaged builds).

Cross-Platform Tracker (backend/tracker.py) running in a daemon thread:

Windows: win32gui, win32process, psutil, GetLastInputInfo, and pycaw audio/fullscreen media detection.

macOS: osascript (System Events), ioreg (HIDIdleTime), and pmset -g assertions media detection.

Frontend (frontend/src/)

React 19 + TypeScript + Vite dashboard (Overview, Applications, Insights, Settings).

Desktop Shell (frontend/electron/)

Electron (main.cjs, preload.cjs) managing the system tray, single-instance lock, login auto-start IPC, and dashboard window.

Checks http://127.0.0.1:8000/health on startup and launches the bundled screentime-backend executable if no backend is already running.

Local Development

Prerequisites

Python 3.11+

Node.js 22+

1. Start the Python Backend

python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS:
# source .venv/bin/activate

pip install -r requirements.txt
python -m backend.main


The API will be available at http://127.0.0.1:8000.

2. Start the Frontend & Electron App

cd frontend
npm install

# Run Vite dev server (http://127.0.0.1:5173)
npm run dev

# In a second terminal, launch Electron in dev mode
npm run electron:show


3. Build Desktop Installer Locally

cd frontend
npm run build:desktop


Outputs are written to frontend/release/ (keeping Vite's frontend/dist/ separate).

Automated Releases (CI/CD)

Pushing a version tag (e.g., v1.0.9) triggers .github/workflows/release.yml on both windows-latest and macos-latest:

Freezes backend/main.py into a standalone screentime-backend binary via PyInstaller (--noconsole on Windows).

Builds the React frontend with Vite and packages the app + bundled backend with electron-builder.

Attaches the Windows .exe and macOS .dmg / .zip installers to the GitHub Release.

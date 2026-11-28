\# Screen Time Tracker



A Windows desktop screen-time tracker with an interactive web dashboard.



\## Features

\- Track foreground application usage on Windows.

\- View screen-time statistics and application breakdowns.

\- Explore usage charts.

\- Automatically refresh dashboard statistics.

\- Access backend API documentation.



\## Technology Stack

\- Backend: Python, FastAPI, Uvicorn, SQLite

\- Frontend: React, TypeScript, Vite, Recharts, Lucide React



\## Run Locally



\### 1. Start the Backend



From the project root, run:



```powershell

.\\.venv\\Scripts\\python.exe -m backend.main

```



Backend API: http://127.0.0.1:8000



API documentation: http://127.0.0.1:8000/docs



\### 2. Start the Frontend



Open a second PowerShell terminal and run:



```powershell

cd "C:\\study all language\\screentime\\frontend"

npm run dev

```



Open the URL shown by Vite, usually http://localhost:5173.



\## Requirements

\- Windows

\- Python

\- Node.js and npm



Install Python dependencies with:



```powershell

python -m pip install -r requirements.txt

```



\## Privacy

Usage data is intended to be stored locally. Review the source code and configuration before using the application on a shared computer.


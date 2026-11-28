from datetime import datetime
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware

from .database import (
    get_usage_for_date,
    get_daily_totals,
)

app = FastAPI(title="ScreenTime API", version="1.0.0")

# Local development only. Restrict origins before exposing this API elsewhere.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)

@app.get("/health")
def health():
    return {"status": "ok", "service": "ScreenTime API"}


@app.get("/stats")
def today_stats():
    today = datetime.now().astimezone().date().isoformat()
    apps = get_usage_for_date(today)
    total_seconds = sum(app["seconds"] for app in apps)

    return {
        "date": today,
        "total_seconds": total_seconds,
        "total_minutes": round(total_seconds / 60, 1),
        "applications": apps,
    }


@app.get("/stats/daily")
def daily_stats(days: int = Query(default=7, ge=1, le=90)):
    return {"days": get_daily_totals(days)}


@app.get("/limits")
def get_limits():
    # Placeholder until persistent user-configurable limits are implemented.
    return {
        "daily_limit_minutes": 240,
        "configured": False,
        "message": "Custom limits are not implemented yet.",
    }
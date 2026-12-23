from datetime import datetime
from fastapi import FastAPI, Query
from pydantic import BaseModel, Field
from fastapi.middleware.cors import CORSMiddleware

from .database import (
    get_usage_for_date,
    get_hourly_usage_for_date,
    get_daily_totals,
    get_daily_limit,
    set_daily_limit,
)

app = FastAPI(title="ScreenTime API", version="1.0.0")

# Allow both local dashboard addresses.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "null",
        "file://",
    ],
    allow_credentials=False,
    allow_methods=["GET", "PUT"],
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


@app.get("/stats/hourly")
def hourly_stats(date: str | None = Query(default=None)):
    target_date = date or datetime.now().astimezone().date().isoformat()
    return {
        "date": target_date,
        "hours": get_hourly_usage_for_date(target_date),
    }


class LimitUpdate(BaseModel):
    daily_limit_minutes: int = Field(ge=15, le=1440)


@app.get("/limits")
def get_limits():
    return {
        "daily_limit_minutes": get_daily_limit(240),
        "configured": True,
    }


@app.put("/limits")
def update_limits(payload: LimitUpdate):
    saved = set_daily_limit(payload.daily_limit_minutes)
    return {
        "daily_limit_minutes": saved,
        "configured": True,
    }
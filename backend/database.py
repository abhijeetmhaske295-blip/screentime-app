import os
import sqlite3
from datetime import datetime
from pathlib import Path
from contextlib import contextmanager

DB_PATH = Path(os.environ.get("SCREENTIME_DB_PATH") or (Path(__file__).resolve().parent / "screentime.db"))


@contextmanager
def get_connection():
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def initialize_database():
    with get_connection() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS app_usage (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                app_name TEXT NOT NULL,
                usage_date TEXT NOT NULL,
                seconds INTEGER NOT NULL DEFAULT 0,
                UNIQUE(app_name, usage_date)
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS hourly_usage (
                app_name TEXT NOT NULL,
                usage_date TEXT NOT NULL,
                hour INTEGER NOT NULL,
                seconds INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (app_name, usage_date, hour)
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_usage_date
            ON app_usage(usage_date)
        """)
        conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_hourly_date
            ON hourly_usage(usage_date)
        """)


def add_usage(app_name: str, seconds: int, usage_date: str, hour: int | None = None):
    if seconds <= 0:
        return

    target_hour = (
        datetime.now().astimezone().hour
        if hour is None
        else max(0, min(23, int(hour)))
    )

    with get_connection() as conn:
        conn.execute("""
            INSERT INTO app_usage (app_name, usage_date, seconds)
            VALUES (?, ?, ?)
            ON CONFLICT(app_name, usage_date)
            DO UPDATE SET seconds = seconds + excluded.seconds
        """, (app_name, usage_date, seconds))
        conn.execute("""
            INSERT INTO hourly_usage (app_name, usage_date, hour, seconds)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(app_name, usage_date, hour)
            DO UPDATE SET seconds = seconds + excluded.seconds
        """, (app_name, usage_date, target_hour, seconds))


def get_usage_for_date(usage_date: str):
    with get_connection() as conn:
        rows = conn.execute("""
            SELECT app_name, seconds
            FROM app_usage
            WHERE usage_date = ?
            ORDER BY seconds DESC
        """, (usage_date,)).fetchall()

        return [dict(row) for row in rows]


def get_hourly_usage_for_date(usage_date: str):
    with get_connection() as conn:
        rows = conn.execute("""
            SELECT hour, app_name, seconds
            FROM hourly_usage
            WHERE usage_date = ? AND seconds > 0
            ORDER BY hour, seconds DESC
        """, (usage_date,)).fetchall()

    buckets = {h: [] for h in range(24)}
    for row in rows:
        h = int(row["hour"])
        if 0 <= h <= 23:
            buckets[h].append({
                "app_name": row["app_name"],
                "seconds": int(row["seconds"]),
            })

    return [{"hour": h, "entries": buckets[h]} for h in range(24)]


def get_daily_totals(days: int = 7):
    days = max(1, min(days, 90))

    with get_connection() as conn:
        rows = conn.execute("""
            WITH daily AS (
                SELECT usage_date, SUM(seconds) AS total_seconds
                FROM app_usage
                WHERE usage_date >= date('now', ?)
                GROUP BY usage_date
            ),
            ranked AS (
                SELECT
                    usage_date,
                    app_name,
                    ROW_NUMBER() OVER (
                        PARTITION BY usage_date
                        ORDER BY seconds DESC, app_name ASC
                    ) AS rn
                FROM app_usage
                WHERE usage_date >= date('now', ?)
            )
            SELECT
                d.usage_date,
                d.total_seconds,
                r.app_name AS top_app
            FROM daily d
            LEFT JOIN ranked r
                ON r.usage_date = d.usage_date AND r.rn = 1
            ORDER BY d.usage_date
        """, (f"-{days - 1} days", f"-{days - 1} days")).fetchall()

        return [dict(row) for row in rows]


def get_daily_limit(default_minutes: int = 240) -> int:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT value FROM settings WHERE key = 'daily_limit_minutes'"
        ).fetchone()
        if row:
            try:
                val = int(row["value"])
                if 15 <= val <= 1440:
                    return val
            except ValueError:
                pass
    return default_minutes


def set_daily_limit(minutes: int) -> int:
    clamped = max(15, min(int(minutes), 1440))
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO settings (key, value)
            VALUES ('daily_limit_minutes', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            """,
            (str(clamped),),
        )
    return clamped
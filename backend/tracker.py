import ctypes
import time
from datetime import datetime
from threading import Event

import win32gui
import win32process
import psutil

from .database import add_usage

POLL_INTERVAL = 2
IDLE_THRESHOLD_SECONDS = 60


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint),
        ("dwTime", ctypes.c_uint),
    ]


def get_idle_seconds() -> float:
    info = LASTINPUTINFO()
    info.cbSize = ctypes.sizeof(LASTINPUTINFO)

    if not ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info)):
        return 0

    tick = ctypes.windll.kernel32.GetTickCount()
    return ((tick - info.dwTime) & 0xFFFFFFFF) / 1000.0


def get_active_app() -> str | None:
    try:
        hwnd = win32gui.GetForegroundWindow()
        if not hwnd:
            return None

        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        if not pid:
            return None

        process = psutil.Process(pid)
        name = process.name().strip()

        # Avoid counting the tracker itself as user activity.
        if name.lower() in {"python.exe", "pythonw.exe"}:
            return None

        return name or None
    except (psutil.Error, OSError):
        return None


def tracking_loop(stop_event: Event):
    while not stop_event.is_set():
        started = time.monotonic()

        try:
            idle_seconds = get_idle_seconds()

            if idle_seconds < IDLE_THRESHOLD_SECONDS:
                app_name = get_active_app()

                if app_name:
                    seconds = max(
                        1, round(time.monotonic() - started + POLL_INTERVAL)
                    )
                    usage_date = datetime.now().astimezone().date().isoformat()
                    add_usage(app_name, seconds, usage_date)

        except Exception as exc:
            print(f"Tracking error: {exc}")

        stop_event.wait(POLL_INTERVAL)
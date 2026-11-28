import ctypes
import re
import subprocess
import sys
import time
from datetime import datetime
from threading import Event

import psutil

if sys.platform == "win32":
    import win32gui
    import win32process

from .database import add_usage

POLL_INTERVAL = 2
IDLE_THRESHOLD_SECONDS = 60


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint),
        ("dwTime", ctypes.c_uint),
    ]


def get_idle_seconds() -> float:
    if sys.platform == "win32":
        info = LASTINPUTINFO()
        info.cbSize = ctypes.sizeof(LASTINPUTINFO)

        if not ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info)):
            return 0

        tick = ctypes.windll.kernel32.GetTickCount()
        return ((tick - info.dwTime) & 0xFFFFFFFF) / 1000.0

    if sys.platform == "darwin":
        try:
            out = subprocess.check_output(
                ["ioreg", "-c", "IOHIDSystem"],
                text=True,
                timeout=2,
            )
            match = re.search(r'"HIDIdleTime"\s*=\s*(\d+)', out)
            if match:
                return int(match.group(1)) / 1_000_000_000.0
        except (subprocess.SubprocessError, ValueError, OSError):
            return 0.0

    return 0.0


def get_active_app() -> str | None:
    if sys.platform == "win32":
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

    if sys.platform == "darwin":
        try:
            name = subprocess.check_output(
                [
                    "osascript",
                    "-e",
                    'tell application "System Events" to get name of first application process whose frontmost is true',
                ],
                text=True,
                timeout=2,
            ).strip()
            if name.lower() in {"python", "python3", "screentime-backend"}:
                return None
            return name or None
        except (subprocess.SubprocessError, OSError):
            return None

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
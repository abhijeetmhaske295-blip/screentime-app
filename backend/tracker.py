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

MEDIA_OR_BROWSER_APPS = {
    "brave.exe",
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "opera.exe",
    "vivaldi.exe",
    "vlc.exe",
    "mpv.exe",
    "wmplayer.exe",
    "mpc-hc64.exe",
    "potplayermini64.exe",
    "netflix.exe",
    "primevideo.exe",
}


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


def _is_windows_audio_playing() -> bool:
    try:
        from ctypes import POINTER, cast
        from comtypes import CLSCTX_ALL
        from pycaw.pycaw import AudioUtilities, IAudioMeterInformation

        device = AudioUtilities.GetSpeakers()
        raw_dev = getattr(device, "_dev", device)
        interface = raw_dev.Activate(IAudioMeterInformation._iid_, CLSCTX_ALL, None)
        meter = cast(interface, POINTER(IAudioMeterInformation))
        return meter.GetPeakValue() > 0.001
    except Exception:
        return False


def _is_windows_fullscreen_media(app_name: str | None) -> bool:
    if not app_name or app_name.lower() not in MEDIA_OR_BROWSER_APPS:
        return False
    try:
        hwnd = win32gui.GetForegroundWindow()
        if not hwnd:
            return False
        left, top, right, bottom = win32gui.GetWindowRect(hwnd)
        screen_w = ctypes.windll.user32.GetSystemMetrics(0)
        screen_h = ctypes.windll.user32.GetSystemMetrics(1)
        return (right - left) >= screen_w and (bottom - top) >= screen_h
    except Exception:
        return False


def is_watching_media(app_name: str | None) -> bool:
    if sys.platform == "win32":
        if app_name and app_name.lower() == "lockapp.exe":
            return False
        return _is_windows_audio_playing() or _is_windows_fullscreen_media(app_name)

    if sys.platform == "darwin":
        try:
            out = subprocess.check_output(
                ["pmset", "-g", "assertions"],
                text=True,
                timeout=2,
            )
            return bool(re.search(r"PreventUserIdleDisplaySleep\s+1", out))
        except (subprocess.SubprocessError, OSError):
            return False

    return False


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
            if name.lower() in {"python.exe", "pythonw.exe", "lockapp.exe"}:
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
    if sys.platform == "win32":
        try:
            import comtypes
            comtypes.CoInitialize()
        except Exception:
            pass

    while not stop_event.is_set():
        started = time.monotonic()

        try:
            idle_seconds = get_idle_seconds()
            app_name = get_active_app()

            if app_name and (
                idle_seconds < IDLE_THRESHOLD_SECONDS or is_watching_media(app_name)
            ):
                seconds = max(
                    1, round(time.monotonic() - started + POLL_INTERVAL)
                )
                usage_date = datetime.now().astimezone().date().isoformat()
                add_usage(app_name, seconds, usage_date)

        except Exception as exc:
            print(f"Tracking error: {exc}")

        stop_event.wait(POLL_INTERVAL)
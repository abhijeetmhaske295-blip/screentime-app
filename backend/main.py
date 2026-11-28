import threading
import uvicorn

from .api import app as fastapi_app
from .database import initialize_database
from .tracker import tracking_loop


def main():
    initialize_database()

    stop_event = threading.Event()
    tracker_thread = threading.Thread(
        target=tracking_loop,
        args=(stop_event,),
        name="ScreenTimeTracker",
        daemon=True,
    )
    tracker_thread.start()

    print("ScreenTime tracker started.")
    print("Dashboard API: http://127.0.0.1:8000")
    print("API documentation: http://127.0.0.1:8000/docs")

    try:
        uvicorn.run(
            fastapi_app,
            host="127.0.0.1",
            port=8000,
            reload=False,
        )
    finally:
        stop_event.set()
        tracker_thread.join(timeout=5)


if __name__ == "__main__":
    main()
import argparse
import json
import threading
import webbrowser
from urllib.error import URLError
from urllib.request import urlopen

import uvicorn
from database import boot, stop
from worker import start_worker


def running(url):
    try:
        with urlopen(url + "/openapi.json", timeout=1) as response:
            return json.load(response)["info"]["title"] == "Сборка Цен"
    except (OSError, URLError, ValueError, KeyError):
        return False


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8790)
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--stop-db", action="store_true")
    args = parser.parse_args()
    url = f"http://127.0.0.1:{args.port}/"
    if args.stop_db:
        stop()
    elif args.open and running(url.rstrip("/")):
        webbrowser.open(url)
    else:
        boot()
        done = start_worker()
        if args.open:
            threading.Timer(1, lambda: webbrowser.open(url)).start()
        try:
            uvicorn.run("app:app", host="127.0.0.1", port=args.port)
        finally:
            done.set()

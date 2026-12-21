"""Optional loopback preview. No public listener, no outside requests unless --live."""

from __future__ import annotations
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import sys
from threading import Event, Thread
import webbrowser

from .dispatch import ROOT


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        if self.path.split("?", 1)[0].endswith(".json"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000, help="0 requests an available loopback port")
    parser.add_argument("--open", action="store_true", help="open the preview in the default browser")
    parser.add_argument("--live", action="store_true", help="poll sources.json and create site/data/live.json")
    parser.add_argument("--minutes", type=int, default=15, help="refresh period with --live, at least 10 minutes")
    settings = parser.parse_args()
    if not 0 <= settings.port <= 65535:
        parser.error("port must be 0–65535")
    if not 10 <= settings.minutes <= 1440:
        parser.error("refresh period must be 10–1440 minutes")
    if not settings.live:
        print("Offline preview: demo and saved source sample. No sources are contacted.", flush=True)
    stop = Event()
    def loop():
        while not stop.is_set():
            process = subprocess.run([sys.executable, "-m", "tooling.collect", "--strict"], cwd=ROOT, check=False)
            if process.returncode:
                print("One or more feeds failed. Read source status on the map.", flush=True)
            if stop.wait(settings.minutes * 60):
                break
    with ThreadingHTTPServer(("127.0.0.1", settings.port), partial(Handler, directory=str(ROOT / "site"))) as http:
        url = f"http://127.0.0.1:{http.server_port}/"
        print("Earth Dispatch: " + url + "   (Ctrl+C to stop)", flush=True)
        if settings.live:
            Thread(target=loop, daemon=True).start()
        if settings.open:
            webbrowser.open(url)
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            stop.set()


if __name__ == "__main__":
    main()

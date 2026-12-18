#!/usr/bin/env python3
"""Serve the UI review board for one review folder.

Usage: python3 server.py <review-dir> [port] [--title "App name"]

<review-dir> holds shots/*.png and gets review.json, written atomically on
every change. When the reviewer presses "Finish review", the server saves the
review with a "submitted" time, prints "REVIEW SUBMITTED: <path>" and exits.
Run it in the background: its exit is the signal that the review is done. The board itself is board.html next to this script. The server
listens on 127.0.0.1 only. When the port is taken it tries the next ten, so
two reviews can run side by side. Standard library only.
"""
import http.server
import json
import os
import pathlib
import shutil
import socketserver
import subprocess
import sys
import threading
import time
import urllib.parse

HERE = pathlib.Path(__file__).resolve().parent
ARGS = sys.argv[1:]
TITLE = None
if "--title" in ARGS:
    i = ARGS.index("--title")
    TITLE = ARGS[i + 1]
    del ARGS[i:i + 2]
DIR = pathlib.Path(ARGS[0]).expanduser().resolve() if ARGS else pathlib.Path.cwd()
PORT = int(ARGS[1]) if len(ARGS) > 1 else 8797
TITLE = TITLE or DIR.name
SHOTS = DIR / "shots"
DATA = DIR / "review.json"


THUMBS = DIR / "thumbs"
THUMB_LOCK = threading.Lock()


def thumbnail(source):
    """The top of the shot at 160px wide, for the sidebar. Made once with macOS sips."""
    target = THUMBS / source.name
    with THUMB_LOCK:
        if target.exists() and target.stat().st_mtime >= source.stat().st_mtime:
            return target
        if not shutil.which("sips"):
            return source
        THUMBS.mkdir(exist_ok=True)
        run = lambda *args: subprocess.run(["sips", *args], capture_output=True).returncode == 0
        if not run("--resampleWidth", "160", str(source), "--out", str(target)):
            return source
        size = subprocess.run(["sips", "-g", "pixelHeight", str(target)], capture_output=True, text=True).stdout
        if int(size.split()[-1]) > 300:
            run("--cropToHeightWidth", "300", "160", "--cropOffset", "0", "0", str(target))
        return target


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
        if path in ("/", "/index.html"):
            return self._file(HERE / "board.html", "text/html; charset=utf-8")
        if path == "/api/shots":
            names = sorted(p.name for p in SHOTS.glob("*.png"))
            vp = DIR / "viewports.json"
            viewports = json.loads(vp.read_text()) if vp.exists() else {}
            return self._json({"shots": names, "title": TITLE, "viewports": viewports})
        if path == "/api/review":
            return self._json(json.loads(DATA.read_text()) if DATA.exists() else {})
        if path.startswith("/thumbs/"):
            source = (SHOTS / path[len("/thumbs/"):]).resolve()
            if source.parent == SHOTS and source.suffix == ".png" and source.is_file():
                return self._file(thumbnail(source), "image/png")
        if path.startswith("/shots/"):
            target = (SHOTS / path[len("/shots/"):]).resolve()
            # Never serve anything outside the shots folder.
            if target.parent == SHOTS and target.suffix == ".png" and target.is_file():
                return self._file(target, "image/png")
        self.send_error(404)

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if path not in ("/api/review", "/api/done"):
            return self.send_error(404)
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        data = json.loads(body)
        if path == "/api/done":
            data["submitted"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        tmp = DATA.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2))
        os.replace(tmp, DATA)
        self._json({"ok": True})
        if path == "/api/done":
            print(f"REVIEW SUBMITTED: {DATA}", flush=True)
            threading.Thread(target=httpd.shutdown, daemon=True).start()

    def _file(self, path, kind):
        self._send(path.read_bytes(), kind)

    def _json(self, obj):
        self._send(json.dumps(obj).encode(), "application/json")

    def _send(self, raw, kind):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    SHOTS.mkdir(parents=True, exist_ok=True)
    for port in range(PORT, PORT + 11):
        try:
            httpd = socketserver.TCPServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            continue
    else:
        sys.exit(f"Ports {PORT} to {PORT + 10} are all taken.")
    with httpd:
        print(f"Review board for {DIR} on http://localhost:{port}", flush=True)
        httpd.serve_forever()

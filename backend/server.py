"""Loopback-only development server. Run with python -m backend.server."""

import json
import socket
from functools import lru_cache
from pathlib import Path
from time import monotonic
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .api import dispatch, request_limit
from .session_store import SQLite
from .shared import BASE, handle


@lru_cache
def sessions():
    folder = Path(__file__).resolve().parents[1] / ".simulation"
    folder.mkdir(exist_ok=True)
    return SQLite(folder / "local.sqlite3")


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def reply(self, status: int, result: dict) -> None:
        message = json.dumps(result).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(message)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(message)

    def reject_body(self, status: int, error: str, length: int) -> None:
        self.reply(status, {"error": error})
        # Closing with unread data can reset the response on Windows. Send EOF
        # first, then discard a bounded amount without parsing or storing it.
        deadline = monotonic() + 0.25
        remaining = min(length, 64 * 1024)
        try:
            self.connection.shutdown(socket.SHUT_WR)
            while remaining and (budget := deadline - monotonic()) > 0:
                self.connection.settimeout(budget)
                chunk = self.rfile.read1(min(remaining, 4096))
                if not chunk:
                    break
                remaining -= len(chunk)
        except OSError:
            pass  # The client may already have closed after reading the error.

    def handle_api(self) -> None:
        lengths = self.headers.get_all("Content-Length", ["0"])
        if ("Transfer-Encoding" in self.headers or len(lengths) != 1
                or not lengths[0].isascii() or not lengths[0].isdigit() or len(lengths[0]) > 10):
            return self.reply(400, {"error": "Invalid request length"})
        length = int(lengths[0])
        if length > request_limit(self.path):
            return self.reject_body(413, "Request too large", length)
        if self.command == "POST" and self.headers.get_content_type() != "application/json":
            return self.reject_body(415, "Expected application/json", length)
        try:
            body = self.rfile.read(length)
            if len(body) != length:
                return self.reply(400, {"error": "Incomplete request"})
            if self.command == "POST" and self.path in (BASE, BASE + "/read", BASE + "/command"):
                status, data = handle(sessions(), self.path, body, self.headers.get("Authorization", ""))
            else:
                status, data = dispatch(self.command, self.path, body)
        except TimeoutError:
            return self.reply(408, {"error": "Request timed out"})
        except Exception:
            return self.reply(500, {"error": "Calculation failed. Retry the request."})
        self.reply(status, data)

    do_GET = do_POST = handle_api


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8000), Handler).serve_forever()

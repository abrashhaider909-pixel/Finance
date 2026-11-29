"""Retired (Phase 124 stage B): /api/license/activate.

Licence keys are no longer used: a person's plan now comes from the database
(public.my_plan). Every request, any method, gets the same 410 Gone answer.
The request is never read, nothing is logged, no setting or secret is needed,
and no CORS header is sent. The file is kept so old links get 410, not 404.
"""
import json
from http.server import BaseHTTPRequestHandler

BODY = json.dumps({
    "error": "licence_keys_retired",
    "message": "Licence keys are no longer used. Sign in to your account to see your plan.",
}).encode("utf-8")


class handler(BaseHTTPRequestHandler):
    def _gone(self):
        self.close_connection = True
        self.send_response(410)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(BODY)))
        self.send_header("Connection", "close")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(BODY)

    # Every method (GET, POST, OPTIONS, PUT, anything) gets the same answer.
    def __getattr__(self, name):
        if name.startswith("do_"):
            return self._gone
        raise AttributeError(name)

    # Never log the request line: an old client may still put a key in the query string.
    def log_message(self, format, *args):
        pass

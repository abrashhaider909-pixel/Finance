"""Activate a license: valid only if the key is active in the licenses table."""
import os
import sys
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _license_check import INVALID, check_license, key_from_request, send  # noqa: E402


class handler(BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def do_GET(self):
        self.do_POST()

    def do_POST(self):
        try:
            body = check_license(key_from_request(self))
        except Exception:
            body = dict(INVALID)
        send(self, body)

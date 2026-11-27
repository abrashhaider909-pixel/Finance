"""Strict, fail-closed license check shared by /api/license/activate and /api/license/verify.

A license is valid ONLY when its key exists in the `licenses` table with status
"active". The tier always comes from the database row, never from the key text
or the request. Any error, bad input or unexpected data means "not valid".
"""

from __future__ import annotations

import json
import os
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen

PAID_TIERS = ("basic", "pro", "enterprise")
GENERIC_ERROR = "Invalid or inactive license."
# Keys issued by the webhook look like NF-PRO-<24 hex>. This only rejects junk early;
# the database is the real authority.
KEY_PATTERN = re.compile(r"^NF-[A-Z0-9][A-Z0-9-]{3,79}$")
MAX_BODY_BYTES = 4096

INVALID = {"ok": False, "success": False, "valid": False, "hasLicense": False,
           "plan": "free", "tier": "free", "error": GENERIC_ERROR}


def normalize_key(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    key = value.strip().upper()
    return key if KEY_PATTERN.fullmatch(key) else None


def _fetch_rows(key: str) -> object:
    """Look the key up with the service-role key. Raises on any problem."""
    base = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
    if not base.startswith("https://") or not service_key:
        raise RuntimeError("license lookup not configured")
    query = urlencode({
        "license_key": f"eq.{key}",
        "status": "eq.active",
        "select": "status,plan,tier",
        "limit": "2",
    })
    request = Request(
        f"{base}/rest/v1/licenses?{query}",
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Accept": "application/json",
        },
    )
    with urlopen(request, timeout=8) as response:
        if response.status != 200:
            raise RuntimeError("license lookup failed")
        return json.loads(response.read())


def check_license(raw_key: object, fetch_rows=_fetch_rows) -> dict:
    """Return the public response body. Never raises; fails closed."""
    try:
        key = normalize_key(raw_key)
        if key is None:
            return dict(INVALID)
        rows = fetch_rows(key)
        if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
            return dict(INVALID)
        row = rows[0]
        if row.get("status") != "active":
            return dict(INVALID)
        tier = row.get("tier") or row.get("plan")
        tier = tier.strip().lower() if isinstance(tier, str) else ""
        if tier not in PAID_TIERS:
            return dict(INVALID)
        return {"ok": True, "success": True, "valid": True, "hasLicense": True,
                "plan": tier, "tier": tier}
    except Exception:
        return dict(INVALID)


def key_from_request(handler) -> object:
    """Read the key from a JSON body (POST) or the query string (GET). Never raises."""
    try:
        from urllib.parse import parse_qs, urlsplit

        data: dict = {}
        length = int(handler.headers.get("Content-Length", 0) or 0)
        if 0 < length <= MAX_BODY_BYTES:
            parsed = json.loads(handler.rfile.read(length).decode("utf-8"))
            if isinstance(parsed, dict):
                data = parsed
        if not data:
            params = parse_qs(urlsplit(handler.path).query)
            data = {k: v[0] for k, v in params.items() if v}
        return data.get("licenseKey") or data.get("license_key") or data.get("key")
    except Exception:
        return None


def send(handler, body: dict) -> None:
    payload = json.dumps(body).encode("utf-8")
    handler.send_response(200 if body.get("valid") is True else 403)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.send_header("Content-Length", str(len(payload)))
    handler.end_headers()
    handler.wfile.write(payload)

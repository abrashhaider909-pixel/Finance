"""Phase 123: personal API keys (header ``X-API-Key: nfk_...``), checked on every request.

The backend hashes the key itself (sha256, lower-case hex) and sends ONLY the hash to the
database function ``public.check_api_key`` (service_role only). The plain key never leaves
this process, is never logged and is never put in an error message.

Nothing is cached: every request asks the database, so a revoke, an expiry, a ban or a
lost plan takes effect on the very next request. ``last_used_at`` (at most once a minute
per key) is written by the database function, so it holds for any number of processes.

Settings (names only; the values live in the hosting platform, never in the repo):
  BACKEND_SUPABASE_URL          https://<project>.supabase.co
  BACKEND_SUPABASE_SECRET_KEY   the backend's OWN Supabase secret key (not the Vercel one)
  API_KEY_CHECK_TIMEOUT_SECONDS optional, default 2 (0.5 to 10)
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import re
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Awaitable, Callable, Optional

import httpx

security_log = logging.getLogger("noorfinance.security")

HEADER = b"x-api-key"
KEY_RE = re.compile(r"^nfk_[0-9a-f]{64}$")
HASH_RE = re.compile(r"^[0-9a-f]{64}$")
STATUSES = ("ok", "invalid", "no_plan")
URL_ENV = "BACKEND_SUPABASE_URL"
SECRET_ENV = "BACKEND_SUPABASE_SECRET_KEY"
TIMEOUT_ENV = "API_KEY_CHECK_TIMEOUT_SECONDS"


class CheckUnavailable(Exception):
    """The database could not give a trustworthy answer (slow, down, bad reply). Fail closed."""


class NotConfigured(Exception):
    """BACKEND_SUPABASE_URL / BACKEND_SUPABASE_SECRET_KEY are missing or malformed."""


@dataclass(frozen=True)
class KeyResult:
    status: str  # 'ok' | 'invalid' | 'no_plan'
    key_id: Optional[str] = None
    user_id: Optional[str] = None
    plan_id: Optional[str] = None
    expires_at: Optional[datetime] = None


Checker = Callable[[str], Awaitable[KeyResult]]


def well_formed(raw: str) -> Optional[str]:
    """The key with surrounding spaces removed, or None if it is not exactly nfk_ + 64 lower-case hex."""
    key = raw.strip()
    return key if KEY_RE.fullmatch(key) else None


def hash_key(key: str) -> str:
    """sha256 of the whole key as 64 lower-case hex: the same bytes as private.hash_token(key)."""
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def parse_reply(payload: Any) -> KeyResult:
    """Read the PostgREST reply of public.check_api_key. Anything unexpected -> CheckUnavailable."""
    if not isinstance(payload, list) or len(payload) != 1 or not isinstance(payload[0], dict):
        raise CheckUnavailable("unexpected reply shape")
    row = payload[0]
    status = row.get("status")
    if status not in STATUSES:
        raise CheckUnavailable("unexpected status")
    if status != "ok":
        return KeyResult(status)
    try:
        key_id = str(uuid.UUID(str(row["key_id"])))
        user_id = str(uuid.UUID(str(row["user_id"])))
        plan_id = row["plan_id"]
        expires_raw = row["key_expires_at"]
        if not isinstance(plan_id, str) or not plan_id or not isinstance(expires_raw, str):
            raise ValueError("bad ok row")
        expires_at = datetime.fromisoformat(expires_raw.replace("Z", "+00:00"))
    except (KeyError, TypeError, ValueError) as exc:
        raise CheckUnavailable("unexpected ok row") from exc
    return KeyResult("ok", key_id, user_id, plan_id, expires_at)


def check_timeout() -> float:
    """Seconds one database check may take (API_KEY_CHECK_TIMEOUT_SECONDS, default 2, 0.5 to 10)."""
    try:
        return min(max(float(os.environ.get(TIMEOUT_ENV, "2").strip() or "2"), 0.5), 10.0)
    except ValueError:
        return 2.0


def _settings() -> tuple[str, str, float]:
    url = os.environ.get(URL_ENV, "").strip().rstrip("/")
    secret = os.environ.get(SECRET_ENV, "").strip()
    local = re.match(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$", url) is not None
    if not secret or not (url.startswith("https://") or local) or any(c.isspace() for c in secret):
        raise NotConfigured()
    return url, secret, check_timeout()


class SupabaseChecker:
    """Calls POST {url}/rest/v1/rpc/check_api_key with {"p_key_hash": <hash>} in the BODY
    (never in the URL, so the hash does not even reach request-line logs)."""

    def __init__(self, transport: Optional[httpx.AsyncBaseTransport] = None) -> None:
        self._transport = transport  # tests only (httpx.MockTransport); None = the network
        self._client: Optional[httpx.AsyncClient] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None

    def _http(self, timeout: float) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        if self._client is None or self._loop is not loop or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=httpx.Timeout(timeout), follow_redirects=False,
                                             transport=self._transport)
            self._loop = loop
        return self._client

    async def __call__(self, key_hash: str) -> KeyResult:
        if not HASH_RE.fullmatch(key_hash):
            raise ValueError("check_api_key takes a sha256 hex hash")
        url, secret, timeout = _settings()
        headers = {"apikey": secret, "Content-Type": "application/json", "Accept": "application/json"}
        if secret.startswith("eyJ"):  # a legacy JWT-style key also goes in Authorization
            headers["Authorization"] = f"Bearer {secret}"
        try:
            resp = await self._http(timeout).post(f"{url}/rest/v1/rpc/check_api_key",
                                                  json={"p_key_hash": key_hash}, headers=headers)
        except httpx.HTTPError as exc:
            raise CheckUnavailable(type(exc).__name__) from None
        if resp.status_code != 200:
            raise CheckUnavailable(f"http {resp.status_code}")
        try:
            payload = resp.json()
        except ValueError:
            raise CheckUnavailable("reply is not JSON") from None
        return parse_reply(payload)


_default_checker = SupabaseChecker()
_override: Optional[Checker] = None


def get_checker() -> Checker:
    return _override or _default_checker


def set_checker(checker: Optional[Checker]) -> None:
    """Tests only: replace the database call (None restores the real one)."""
    global _override
    _override = checker

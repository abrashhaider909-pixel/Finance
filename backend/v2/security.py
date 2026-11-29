"""Security layer: slowapi in-memory rate limiting, request IDs, access logging, JWT (admin/analyst),
and (Phase 123) personal API keys in the X-API-Key header."""
from __future__ import annotations

import asyncio
import contextvars
import hmac
import ipaddress
import logging
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import jwt
from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse
from limits import parse as parse_limit
from pydantic import BaseModel, ConfigDict, Field
from slowapi import Limiter
from starlette.middleware import Middleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import api_keys
from .common import error

access_log = logging.getLogger("noorfinance.http")
security_log = logging.getLogger("noorfinance.security")

ROLES = ("admin", "analyst")
ALGORITHM = "HS256"
MIN_SECRET_LENGTH = 32
PLACEHOLDER_SECRETS = {"change_me", "changeme", "secret", "password"}
HEALTH_PATHS = {"/", "/health", "/api/health", "/api/v2/health"}
AUTH_PATHS = {"/api/v2/auth/token"}
REQUEST_ID_RE = re.compile(r"^[0-9a-fA-F-]{36}$")

_request_id: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")


def current_request_id() -> str:
    return _request_id.get()


def env_limit(name: str, default: str) -> str:
    """Read a '<count>/<period>' limit from the environment, falling back when malformed."""
    raw = os.environ.get(name, "").strip() or default
    try:
        parse_limit(raw)
        return raw
    except ValueError:
        security_log.warning("Ignoring invalid %s=%r; using %s", name, raw, default)
        return default


def extra_cors_origins() -> list[str]:
    """Origins from CORS_ORIGINS. A wildcard is never accepted."""
    items = [o.strip().rstrip("/") for o in os.environ.get("CORS_ORIGINS", "").split(",")]
    return [o for o in items if o and re.match(r"^https?://[^\s*]+$", o)]


def _proxy_hops() -> int:
    """How many trusted proxies sit in front of the app (TRUST_PROXY_HOPS, default 1, 1 to 5)."""
    try:
        return max(1, min(int(os.environ.get("TRUST_PROXY_HOPS", "1").strip() or "1"), 5))
    except ValueError:
        return 1


def _client_ip(scope: Scope) -> str:
    """The caller's address for per-IP limits.

    TRUST_PROXY off (default): the TCP peer. Behind a hosting proxy that is the proxy's own
    address, so every caller shares one bucket.
    TRUST_PROXY on: the X-Forwarded-For entry written by OUR proxy, counted from the RIGHT
    (TRUST_PROXY_HOPS proxies, default 1). Everything to the left of it was written by the
    caller and is ignored, so a forged X-Forwarded-For cannot pick the address. If the header
    is missing, too short or not an IP address, the TCP peer is used.
    """
    client = scope.get("client")
    peer = client[0] if client else "unknown"
    if os.environ.get("TRUST_PROXY", "").strip().lower() not in ("1", "true", "yes"):
        return peer
    entries: list[str] = []
    for name, value in scope.get("headers", []):
        if name == b"x-forwarded-for":
            entries.extend(part.strip() for part in value.decode("latin-1").split(","))
    hops = _proxy_hops()
    if len(entries) < hops:
        return peer
    try:
        return str(ipaddress.ip_address(entries[-hops]))
    except ValueError:
        return peer


def _key_path(path: str) -> bool:
    """Paths where an X-API-Key header is checked. Health and the demo token route ignore it."""
    return path.startswith("/api/") and path not in HEALTH_PATHS and path not in AUTH_PATHS


INVALID_KEY = "The API key is not valid."
BOTH_CREDENTIALS = "Send either 'Authorization: Bearer <token>' or 'X-API-Key', not both."
KEY_NOT_ON_PLAN = "API access is not included in your current plan."
KEY_CHECK_UNAVAILABLE = "The API key could not be checked right now. Please retry shortly."
KEYS_NOT_CONFIGURED = "API keys are not configured on this server."


def _invalid_key() -> JSONResponse:
    """One identical answer for a malformed, unknown, revoked or expired key, or a banned owner."""
    resp = error(401, [INVALID_KEY], "invalid_api_key")
    resp.headers["WWW-Authenticate"] = "ApiKey"
    return resp


class SecurityMiddleware:
    """Request ID + slowapi rate limiting + access log + friendly 500s, as one pure-ASGI layer."""

    def __init__(self, app: ASGIApp, v2_limit: Optional[str] = None, health_limit: Optional[str] = None,
                 auth_limit: Optional[str] = None, api_key_limit: Optional[str] = None,
                 api_key_fail_limit: Optional[str] = None) -> None:
        self.app = app
        self.limiter = Limiter(key_func=lambda request: "", storage_uri="memory://", strategy="fixed-window")
        self.limits = {
            "v2": parse_limit(v2_limit or env_limit("RATE_LIMIT", "60/minute")),
            "health": parse_limit(health_limit or env_limit("RATE_LIMIT_HEALTH", "200/minute")),
            "auth": parse_limit(auth_limit or env_limit("RATE_LIMIT_AUTH", "10/minute")),
            # Per key (counted by key id, only after the key was accepted).
            "api_key": parse_limit(api_key_limit or env_limit("RATE_LIMIT_API_KEY", "60/minute")),
            # Refused keys per client IP: counted and logged ONLY, never blocks (see _refused).
            "api_key_fail": parse_limit(api_key_fail_limit or env_limit("RATE_LIMIT_API_KEY_FAIL", "10/minute")),
        }

    @staticmethod
    def _bucket(path: str) -> Optional[str]:
        if path in AUTH_PATHS:
            return "auth"
        if path in HEALTH_PATHS:
            return "health"
        if path.startswith("/api/v2/"):
            return "v2"
        return None

    def _hit(self, bucket: str, ip: str) -> tuple[bool, list[tuple[bytes, bytes]], int]:
        item = self.limits[bucket]
        allowed = self.limiter._limiter.hit(item, bucket, ip)
        stats = self.limiter._limiter.get_window_stats(item, bucket, ip)
        retry = max(1, int(stats.reset_time - time.time()) + 1)
        headers = [
            (b"x-ratelimit-limit", str(item.amount).encode()),
            (b"x-ratelimit-remaining", str(max(0, stats.remaining)).encode()),
            (b"x-ratelimit-reset", str(int(stats.reset_time)).encode()),
        ]
        return allowed, headers, retry

    def _refused(self, scope: Scope, reason: str, path: str) -> None:
        """A refused key. Counted per client IP and logged; this NEVER blocks a request.

        The client IP is not trustworthy enough to block on: behind the hosting proxy it can
        be the proxy's own address (all callers share it), and people behind one NAT share
        one address. Blocking would let anyone lock other people's valid keys out. Valid
        keys are limited only by their own per-key bucket, which only the key's holder can
        fill. The key and its hash are never logged.
        """
        rid = current_request_id()
        security_log.info("rid=%s api key refused (%s) on %s", rid, reason, path)
        ip = _client_ip(scope)
        item = self.limits["api_key_fail"]
        counted = self.limiter._limiter.hit(item, "api_key_fail", ip)
        remaining = self.limiter._limiter.get_window_stats(item, "api_key_fail", ip).remaining
        if counted and remaining == 0:  # once per window and IP, when the threshold is reached
            security_log.warning("rid=%s many refused API keys from ip=%s (limit %s reached); "
                                 "counted and logged only, nothing is blocked", rid, ip, item)

    async def _check_key(self, scope: Scope, raw_keys: list[bytes],
                         path: str) -> tuple[Optional[JSONResponse], list[tuple[bytes, bytes]]]:
        """Checks X-API-Key. Returns (error response or None, rate-limit headers).
        On success the identity is put in scope["state"]["api_key"]. Fails closed."""
        rid = current_request_id()
        if any(name == b"authorization" for name, _ in scope.get("headers", [])):
            security_log.info("rid=%s api key refused (both Authorization and X-API-Key) on %s", rid, path)
            return error(400, [BOTH_CREDENTIALS], "conflicting_credentials"), []
        key = api_keys.well_formed(raw_keys[0].decode("latin-1")) if len(raw_keys) == 1 else None
        if key is None:
            self._refused(scope, "malformed", path)
            return _invalid_key(), []
        key_hash = api_keys.hash_key(key)
        del key  # only the hash is used from here on
        try:
            result = await asyncio.wait_for(api_keys.get_checker()(key_hash),
                                            timeout=api_keys.check_timeout() + 0.5)
        except api_keys.NotConfigured:
            security_log.error("rid=%s API keys are not configured (%s / %s)", rid,
                               api_keys.URL_ENV, api_keys.SECRET_ENV)
            return error(500, [KEYS_NOT_CONFIGURED], "api_keys_not_configured"), []
        except Exception as exc:  # slow, down or a bad reply: never fall back to anonymous
            security_log.warning("rid=%s api key check unavailable (%s) on %s", rid, type(exc).__name__, path)
            resp = error(503, [KEY_CHECK_UNAVAILABLE], "auth_unavailable")
            resp.headers["Retry-After"] = "5"
            return resp, []
        if result.status == "no_plan":
            security_log.info("rid=%s api key refused (plan has no api.access) on %s", rid, path)
            return error(403, [KEY_NOT_ON_PLAN], "api_not_on_plan"), []
        if result.status != "ok" or not result.key_id:
            self._refused(scope, "invalid", path)
            return _invalid_key(), []
        allowed, rate_headers, retry = self._hit("api_key", result.key_id)
        if not allowed:
            security_log.info("rid=%s api key %s rate limited on %s", rid, result.key_id, path)
            resp = error(429, [f"Too many requests. Please retry in {retry} seconds."], "rate_limited")
            resp.headers["Retry-After"] = str(retry)
            for name, value in rate_headers:
                resp.headers[name.decode()] = value.decode()
            return resp, []
        scope["state"] = {**(scope.get("state") or {}), "api_key": {
            "key_id": result.key_id, "user_id": result.user_id, "plan": result.plan_id,
            "expires_at": result.expires_at}}
        security_log.info("rid=%s api key accepted key_id=%s plan=%s on %s", rid, result.key_id, result.plan_id, path)
        return None, rate_headers

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        incoming = next((v.decode("latin-1") for k, v in scope.get("headers", []) if k == b"x-request-id"), "")
        rid = incoming if REQUEST_ID_RE.match(incoming) else str(uuid.uuid4())
        token = _request_id.set(rid)
        started = time.perf_counter()
        method, path = scope["method"], scope["path"]
        state = {"status": 500, "started": False}
        extra: list[tuple[bytes, bytes]] = [(b"x-request-id", rid.encode())]

        def plain() -> dict[str, str]:
            return {k.decode(): v.decode() for k, v in extra}

        try:
            # Phase 123: the X-API-Key header never travels further than this layer.
            raw_keys = [v for k, v in scope.get("headers", []) if k == api_keys.HEADER]
            if raw_keys:
                scope = dict(scope)
                scope["headers"] = [(k, v) for k, v in scope.get("headers", []) if k != api_keys.HEADER]
            if raw_keys and method != "OPTIONS" and _key_path(path):
                # A request WITH a key is limited by its own key bucket only, never by the
                # shared per-IP bucket, so nobody else's traffic can lock a valid key out.
                key_error, key_headers = await self._check_key(scope, raw_keys, path)
                extra += key_headers
                if key_error is not None:
                    state["status"] = key_error.status_code
                    for name, value in extra:
                        key_error.headers[name.decode()] = value.decode()
                    await key_error(scope, receive, send)
                    return
                bucket = None
            else:
                bucket = self._bucket(path) if method != "OPTIONS" else None
            if bucket:
                allowed, rate_headers, retry = self._hit(bucket, _client_ip(scope))
                extra += rate_headers
                if not allowed:
                    state["status"] = 429
                    body = {"error": "rate_limited",
                            "message": f"Too many requests. Please retry in {retry} seconds.",
                            "details": [f"Limit: {self.limits[bucket]}"]}
                    resp = JSONResponse(body, status_code=429, headers={**plain(), "Retry-After": str(retry)})
                    await resp(scope, receive, send)
                    return

            async def send_wrapper(message: Message) -> None:
                if message["type"] == "http.response.start":
                    state["status"] = message["status"]
                    state["started"] = True
                    message["headers"] = list(message.get("headers", [])) + extra
                await send(message)

            try:
                await self.app(scope, receive, send_wrapper)
            except Exception:
                access_log.exception("rid=%s unhandled error on %s %s", rid, method, path)
                if not state["started"]:
                    state["status"] = 500
                    resp = JSONResponse(
                        {"error": "internal_error",
                         "message": "The service could not complete the request. Please try again shortly.",
                         "request_id": rid}, status_code=500, headers=plain())
                    await resp(scope, receive, send)
        finally:
            access_log.info("rid=%s %s %s -> %s in %.1fms", rid, method, path, state["status"],
                            (time.perf_counter() - started) * 1000.0)
            _request_id.reset(token)


def install(app: FastAPI, **limits: str) -> None:
    """Install the middleware innermost (inside CORS) so preflights are never rate limited
    and 429 responses still carry CORS headers."""
    app.user_middleware.append(Middleware(SecurityMiddleware, **limits))
    app.middleware_stack = None  # force a rebuild on the next request


# --------------------------------------------------------------------------
# JWT auth (demo tokens, roles: admin / analyst)
# --------------------------------------------------------------------------
NOT_CONFIGURED = ("Authentication is not configured on this server. "
                  "Set a strong JWT_SECRET (32+ characters) and restart the service.")
ENGINE_SPEEDUP = "64x"  # measured: 30y monthly instrument, V1 vs V2 (python -m backend.v2.profile_report)
API_VERSION = "2.0.0"

router = APIRouter()


def jwt_secret() -> Optional[str]:
    secret = os.environ.get("JWT_SECRET", "").strip()
    if len(secret) < MIN_SECRET_LENGTH or secret.lower() in PLACEHOLDER_SECRETS:
        return None
    return secret


def _unauthorized(message: str) -> JSONResponse:
    resp = error(401, [message], "unauthorized")
    resp.headers["WWW-Authenticate"] = "Bearer"
    return resp


def issue_token(subject: str, role: str, secret: str) -> tuple[str, int]:
    ttl = 60
    try:
        ttl = max(1, min(int(os.environ.get("JWT_TTL_MINUTES", "60")), 24 * 60))
    except ValueError:
        security_log.warning("Ignoring invalid JWT_TTL_MINUTES; using 60")
    now = datetime.now(timezone.utc)
    claims = {"sub": subject, "role": role, "iat": now, "exp": now + timedelta(minutes=ttl),
              "jti": str(uuid.uuid4())}
    return jwt.encode(claims, secret, algorithm=ALGORITHM), ttl * 60


def api_key_identity(request: Request) -> Optional[dict]:
    """The identity of an accepted X-API-Key (set by SecurityMiddleware), or None."""
    identity = request.scope.get("state", {}).get("api_key")
    return identity if isinstance(identity, dict) else None


def authenticate(request: Request) -> tuple[Optional[dict], Optional[JSONResponse]]:
    """Optional auth: no header -> (None, None) and a log line; bad header/token -> 401.
    An X-API-Key accepted by the middleware counts as signed in (role analyst, never admin);
    a refused key never gets this far."""
    identity = api_key_identity(request)
    if identity is not None:
        exp = identity.get("expires_at")
        return {"sub": identity["user_id"], "role": "analyst", "auth": "api_key",
                "key_id": identity["key_id"], "plan": identity["plan"],
                "exp": int(exp.timestamp()) if exp else None}, None
    header = request.headers.get("authorization")
    if not header:
        security_log.info("rid=%s unauthenticated access to %s", current_request_id(), request.url.path)
        return None, None
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None, _unauthorized("Authorization header must be 'Bearer <token>'")
    secret = jwt_secret()
    if secret is None:
        return None, error(500, [NOT_CONFIGURED], "auth_not_configured")
    try:
        claims = jwt.decode(token.strip(), secret, algorithms=[ALGORITHM],
                            options={"require": ["exp", "sub", "role"]})
    except jwt.ExpiredSignatureError:
        return None, _unauthorized("Your access token has expired; request a new one")
    except jwt.PyJWTError:
        return None, _unauthorized("The access token is invalid")
    if claims.get("role") not in ROLES:
        return None, _unauthorized("The access token carries an unknown role")
    security_log.info("rid=%s authenticated %s (%s) on %s", current_request_id(), claims["sub"],
                      claims["role"], request.url.path)
    return claims, None


class TokenRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(..., strict=True, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_.@-]+$")
    role: str = Field("analyst", strict=True)
    password: Optional[str] = Field(None, strict=True, max_length=128)


@router.post("/auth/token")
async def create_token(request: Request) -> Any:
    from .common import read_json, validate

    secret = jwt_secret()
    if secret is None:
        security_log.error("JWT_SECRET is missing, too short or a placeholder")
        return error(500, [NOT_CONFIGURED], "auth_not_configured")
    body, err = await read_json(request)
    if err:
        return err
    req, err = validate(TokenRequest, body)
    if err:
        return err
    if req.role not in ROLES:
        return error(400, ["Role must be one of: admin, analyst"])
    if req.role == "admin":
        expected = os.environ.get("DEMO_ADMIN_PASSWORD", "")
        if not expected:
            return error(403, ["Admin tokens are disabled on this server"], "forbidden")
        if not hmac.compare_digest((req.password or "").encode(), expected.encode()):
            security_log.warning("rid=%s failed admin token request for %s", current_request_id(), req.username)
            return error(403, ["Invalid admin credentials"], "forbidden")
    token, expires_in = issue_token(req.username, req.role, secret)
    return {"access_token": token, "token_type": "bearer", "expires_in": expires_in, "role": req.role,
            "note": "Demo token for evaluation; not a substitute for production identity management."}


@router.get("/auth/me")
async def whoami(request: Request) -> Any:
    claims, err = authenticate(request)
    if err:
        return err
    if claims is None:
        return _unauthorized("Sign in required: send 'Authorization: Bearer <token>'")
    out = {"username": claims["sub"], "role": claims["role"],
           "expires_at": datetime.fromtimestamp(claims["exp"], timezone.utc).isoformat(timespec="seconds")
           if claims.get("exp") is not None else None}
    if claims.get("auth") == "api_key":
        out["auth"] = "api_key"
    return out


@router.get("/auth/key")
async def key_whoami(request: Request) -> Any:
    """Who an API key belongs to. Requires X-API-Key; a Bearer token is not enough."""
    identity = api_key_identity(request)
    if identity is None:
        resp = error(401, ["API key required: send your key in the X-API-Key header"], "unauthorized")
        resp.headers["WWW-Authenticate"] = "ApiKey"
        return resp
    exp = identity.get("expires_at")
    return {"auth": "api_key", "key_id": identity["key_id"], "user_id": identity["user_id"],
            "plan": identity["plan"],
            "expires_at": exp.astimezone(timezone.utc).isoformat(timespec="seconds") if exp else None}


def health_payload() -> dict:
    """Superset of the V1 health payload (``status`` stays ``ok`` for compatibility)."""
    from . import engine
    from .common import pricing_cache
    from .router import cache as advanced_cache

    started = time.perf_counter()
    try:
        probe = engine.value_instrument_v2(1000.0, 0.06, 0.05, 10.0, 2)
        v2_ok = abs(probe["price"] - 1077.94554) < 1e-3
    except Exception:
        security_log.exception("V2 health probe failed")
        v2_ok = False
    return {
        "status": "ok",
        "v2_status": "ok" if v2_ok else "degraded",
        "cache_size": len(advanced_cache) + len(pricing_cache),
        "version": API_VERSION,
        "engine_speedup": ENGINE_SPEEDUP,
        "calc_time_ms": round((time.perf_counter() - started) * 1000.0, 4),
    }


@router.get("/health")
async def v2_health() -> dict:
    return health_payload()

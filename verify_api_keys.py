"""Phase 123 tests: the backend checks API keys (X-API-Key). No network, no database.

The database call is replaced by a fake checker (backend.v2.api_keys.set_checker), and the
real Supabase client is driven through httpx.MockTransport. Every log record and every
response of the whole run is kept, and the last test checks that none of them contains
"nfk_" or the hash of any key used here.

Run with:
    python verify_api_keys.py
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import time
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

os.environ.setdefault("RATE_LIMIT", "5000/minute")
os.environ.setdefault("RATE_LIMIT_HEALTH", "5000/minute")
os.environ.setdefault("RATE_LIMIT_AUTH", "5000/minute")
os.environ.setdefault("RATE_LIMIT_API_KEY", "5000/minute")
os.environ.setdefault("JWT_SECRET", "demo-test-secret-key-32-chars-long-123456")
# Never a real project: the real checker is only ever used with a mock transport here.
for _name in ("BACKEND_SUPABASE_URL", "BACKEND_SUPABASE_SECRET_KEY", "API_KEY_CHECK_TIMEOUT_SECONDS",
              "TRUST_PROXY", "TRUST_PROXY_HOPS"):
    os.environ.pop(_name, None)

import httpx  # noqa: E402
from fastapi import FastAPI, Request  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from backend import main as v1  # noqa: E402
from backend.v2 import api_keys, security  # noqa: E402

# ----------------------------------------------------------------------------------------
# Capture every log record (all loggers, all levels) for the final leak check.
# ----------------------------------------------------------------------------------------
_RECORDS: list[str] = []


class _Keep(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        text = record.getMessage()
        if record.exc_info:
            text += "\n" + logging.Formatter().formatException(record.exc_info)
        _RECORDS.append(text)


logging.getLogger().addHandler(_Keep(level=logging.DEBUG))
logging.getLogger().setLevel(logging.DEBUG)

# ----------------------------------------------------------------------------------------
# Keys used in the tests. GOOD is the fixed vector shared with supabase/phase123/verify.sql.
# ----------------------------------------------------------------------------------------
GOOD = "nfk_" + "0123456789abcdef" * 4
GOOD_HASH = "a890998c584386dd16baaf0a8ee54f7f86395a4e1dbaea3a9756e4d7833c3805"
OTHER = "nfk_" + "fedcba9876543210" * 4           # a second valid key (own bucket)
NO_PLAN = "nfk_" + "1" * 64                        # live key, owner lost the plan
UNKNOWN = "nfk_" + "2" * 64
REVOKED = "nfk_" + "3" * 64
EXPIRED = "nfk_" + "4" * 64
BANNED = "nfk_" + "5" * 64
ALL_KEYS = [GOOD, OTHER, NO_PLAN, UNKNOWN, REVOKED, EXPIRED, BANNED]
EXPIRES = datetime(2027, 2, 27, 10, 0, tzinfo=timezone.utc)
KEY_ID = "11111111-1111-4111-8111-111111111111"
OTHER_ID = "22222222-2222-4222-8222-222222222222"
USER_ID = "33333333-3333-4333-8333-333333333333"

_BASE = {"face": 1000, "coupon": 0.06, "yield": 0.05, "years": 10, "freq": 2}
_RESPONSES: list[str] = []


class FakeChecker:
    """Stands in for public.check_api_key. Records every hash it is asked about."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.answers = {
            api_keys.hash_key(GOOD): api_keys.KeyResult("ok", KEY_ID, USER_ID, "pro", EXPIRES),
            api_keys.hash_key(OTHER): api_keys.KeyResult("ok", OTHER_ID, USER_ID, "enterprise", EXPIRES),
            api_keys.hash_key(NO_PLAN): api_keys.KeyResult("no_plan"),
            # What the database answers for these (see the Phase 123 proof).
            api_keys.hash_key(REVOKED): api_keys.KeyResult("invalid"),
            api_keys.hash_key(EXPIRED): api_keys.KeyResult("invalid"),
            api_keys.hash_key(BANNED): api_keys.KeyResult("invalid"),
        }
        self.fail_with: Exception | None = None
        self.sleep = 0.0

    async def __call__(self, key_hash: str) -> api_keys.KeyResult:
        assert api_keys.HASH_RE.fullmatch(key_hash), "the checker must only ever get a sha256 hex hash"
        assert not key_hash.startswith("nfk_")
        self.calls.append(key_hash)
        if self.sleep:
            await asyncio.sleep(self.sleep)
        if self.fail_with is not None:
            raise self.fail_with
        return self.answers.get(key_hash, api_keys.KeyResult("invalid"))


def _fake() -> FakeChecker:
    fake = FakeChecker()
    api_keys.set_checker(fake)
    return fake


def _keep(res: httpx.Response) -> httpx.Response:
    _RESPONSES.append(res.text + "\n" + "\n".join(f"{k}: {v}" for k, v in res.headers.items()))
    return res


def _client(app: FastAPI | None = None) -> TestClient:
    return TestClient(app or v1.app)


def _call(method: str, path: str, key: str | None = None, app: FastAPI | None = None, **kw) -> httpx.Response:
    headers = dict(kw.pop("headers", {}) or {})
    if key is not None:
        headers["X-API-Key"] = key
    return _keep(_client(app).request(method, path, headers=headers, **kw))


def _dedicated_app(**limits: str) -> FastAPI:
    """A fresh app with the same routes and its own SecurityMiddleware (own limits)."""
    app = FastAPI()
    app.router.routes.extend(v1.app.router.routes)

    @app.get("/api/v2/_test/headers")
    async def echo_headers(request: Request) -> dict:
        return {"headers": sorted(request.headers.keys())}

    security.install(app, **limits)
    return app


# ----------------------------------------------------------------------------------------
# The hash rule
# ----------------------------------------------------------------------------------------
def test_hash_rule_matches_the_database_vector():
    assert api_keys.hash_key(GOOD) == GOOD_HASH  # same as verify.sql section 3
    assert api_keys.well_formed(GOOD) == GOOD
    assert api_keys.well_formed("  " + GOOD + "\t") == GOOD  # surrounding spaces are removed
    for bad in ("", "nfk_", GOOD.upper(), "NFK_" + GOOD[4:], GOOD[:-1], GOOD + "0", "nfk_" + "g" * 64,
                "Bearer " + GOOD, GOOD[4:], "nfk_" + "0" * 32 + " " + "0" * 31):
        assert api_keys.well_formed(bad) is None, bad


# ----------------------------------------------------------------------------------------
# Today's behaviour must not change
# ----------------------------------------------------------------------------------------
def test_no_header_is_unchanged_and_never_calls_the_database():
    fake = _fake()
    try:
        assert _call("POST", "/api/price/bond", json=_BASE).status_code == 200
        assert _call("POST", "/api/v2/sensitivity", json=_BASE).status_code == 200
        res = _call("POST", "/api/v2/batch", json=[{**_BASE, "kind": "bond"}])
        assert res.status_code == 200 and res.json()["summary"]["priced"] == 1
        assert _call("POST", "/api/v2/audit/export").status_code == 200
        assert _call("GET", "/api/v2/auth/me").status_code == 401  # no identity, as before
        assert _call("GET", "/api/health").status_code == 200
        assert fake.calls == []
    finally:
        api_keys.set_checker(None)


def test_bad_bearer_is_unchanged():
    fake = _fake()
    try:
        bad = {"Authorization": "Bearer not-a-real-token"}
        assert _call("POST", "/api/v2/batch", json=[{**_BASE, "kind": "bond"}], headers=bad).status_code == 401
        assert _call("POST", "/api/v2/audit/export", headers=bad).status_code == 401
        assert _call("GET", "/api/v2/auth/me", headers=bad).status_code == 401
        # Everywhere else a bad Bearer is still ignored.
        assert _call("POST", "/api/v2/sensitivity", json=_BASE, headers=bad).status_code == 200
        assert _call("POST", "/api/price/bond", json=_BASE, headers=bad).status_code == 200
        # A key sent as a Bearer token is still just an invalid JWT.
        assert _call("GET", "/api/v2/auth/me", headers={"Authorization": f"Bearer {GOOD}"}).status_code == 401
        assert fake.calls == []
    finally:
        api_keys.set_checker(None)


# ----------------------------------------------------------------------------------------
# Refusals
# ----------------------------------------------------------------------------------------
def test_wrong_format_gives_401_without_a_database_call():
    fake = _fake()
    try:
        for bad in ("", "nfk_short", GOOD.upper(), GOOD[:-1], "Bearer " + GOOD, GOOD[4:]):
            res = _call("POST", "/api/v2/sensitivity", key=bad, json=_BASE)
            assert res.status_code == 401, (bad, res.status_code)
            assert res.json()["error"] == "invalid_api_key"
        # Two X-API-Key headers are refused the same way.
        res = _keep(_client().post("/api/v2/sensitivity", json=_BASE,
                                   headers=[("X-API-Key", GOOD), ("X-API-Key", GOOD)]))
        assert res.status_code == 401 and res.json()["error"] == "invalid_api_key"
        assert fake.calls == []
    finally:
        api_keys.set_checker(None)


def test_unknown_revoked_expired_banned_and_malformed_look_identical():
    fake = _fake()
    try:
        answers = []
        for key in (UNKNOWN, REVOKED, EXPIRED, BANNED, "nfk_bad"):
            res = _call("POST", "/api/price/bond", key=key, json=_BASE)
            assert res.status_code == 401
            answers.append((res.status_code, res.text, res.headers.get("www-authenticate")))
        assert len(set(answers)) == 1, answers  # byte-for-byte the same body and header
        assert answers[0][2] == "ApiKey"
        assert json.loads(answers[0][1]) == {"error": "invalid_api_key", "message": "The API key is not valid.",
                                              "details": ["The API key is not valid."]}
        assert len(fake.calls) == 4  # the malformed one never reached the database
    finally:
        api_keys.set_checker(None)


def test_lost_plan_gives_403():
    fake = _fake()
    try:
        res = _call("POST", "/api/v2/sensitivity", key=NO_PLAN, json=_BASE)
        assert res.status_code == 403 and res.json()["error"] == "api_not_on_plan"
        assert _call("GET", "/api/v2/auth/key", key=NO_PLAN).status_code == 403
        assert len(fake.calls) == 2
    finally:
        api_keys.set_checker(None)


def test_both_headers_give_400_without_a_database_call():
    fake = _fake()
    try:
        token = _client().post("/api/v2/auth/token", json={"username": "demo.user"}).json()["access_token"]
        res = _call("POST", "/api/v2/sensitivity", key=GOOD, json=_BASE,
                    headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 400 and res.json()["error"] == "conflicting_credentials"
        assert fake.calls == []
    finally:
        api_keys.set_checker(None)


def test_database_error_or_timeout_gives_503_never_200():
    fake = _fake()
    try:
        for exc in (api_keys.CheckUnavailable("down"), RuntimeError("boom"), httpx.ConnectError("no route"),
                    ValueError("odd"), KeyError("x")):
            fake.fail_with = exc
            for path, body in (("/api/v2/sensitivity", _BASE), ("/api/price/bond", _BASE)):
                res = _call("POST", path, key=GOOD, json=body)
                assert res.status_code == 503, (exc, res.status_code)
                assert res.json()["error"] == "auth_unavailable" and res.headers["retry-after"] == "5"
        fake.fail_with = api_keys.NotConfigured()
        res = _call("POST", "/api/v2/sensitivity", key=GOOD, json=_BASE)
        assert res.status_code == 500 and res.json()["error"] == "api_keys_not_configured"
        # Slow database: the wait is capped and the answer is 503.
        fake.fail_with = None
        fake.sleep = 5.0
        os.environ["API_KEY_CHECK_TIMEOUT_SECONDS"] = "0.5"
        started = time.perf_counter()
        res = _call("POST", "/api/v2/sensitivity", key=GOOD, json=_BASE)
        assert res.status_code == 503 and time.perf_counter() - started < 3.0
    finally:
        os.environ.pop("API_KEY_CHECK_TIMEOUT_SECONDS", None)
        api_keys.set_checker(None)


def test_real_checker_fails_closed_on_bad_replies():
    """The real Supabase client, through a mock transport: only the hash is sent, and every
    odd reply becomes 503 (never 200)."""
    seen: list[httpx.Request] = []
    replies = {"mode": "ok"}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        mode = replies["mode"]
        ok_row = {"status": "ok", "key_id": KEY_ID, "user_id": USER_ID, "plan_id": "pro",
                  "key_expires_at": "2027-02-27T10:00:00+00:00"}
        if mode == "ok":
            return httpx.Response(200, json=[ok_row])
        if mode == "invalid":
            return httpx.Response(200, json=[{"status": "invalid", "key_id": None, "user_id": None,
                                              "plan_id": None, "key_expires_at": None}])
        if mode == "http500":
            return httpx.Response(500, json={"message": "db down"})
        if mode == "http401":
            return httpx.Response(401, json={"message": "Invalid API key"})
        if mode == "two_rows":
            return httpx.Response(200, json=[ok_row, ok_row])
        if mode == "no_rows":
            return httpx.Response(200, json=[])
        if mode == "odd_status":
            return httpx.Response(200, json=[{**ok_row, "status": "maybe"}])
        if mode == "ok_without_user":
            return httpx.Response(200, json=[{**ok_row, "user_id": None}])
        if mode == "not_json":
            return httpx.Response(200, content=b"<html>")
        raise httpx.ReadTimeout("slow")

    checker = api_keys.SupabaseChecker(transport=httpx.MockTransport(handler))
    api_keys.set_checker(checker)
    os.environ["BACKEND_SUPABASE_URL"] = "https://example.invalid"
    os.environ["BACKEND_SUPABASE_SECRET_KEY"] = "sb_secret_test_only_not_real"
    try:
        res = _call("GET", "/api/v2/auth/key", key=GOOD)
        assert res.status_code == 200 and res.json()["plan"] == "pro"
        req = seen[-1]
        assert req.method == "POST" and str(req.url) == "https://example.invalid/rest/v1/rpc/check_api_key"
        assert json.loads(req.content) == {"p_key_hash": GOOD_HASH}  # the hash, in the body
        assert GOOD not in str(req.url) and GOOD.encode() not in req.content
        assert GOOD_HASH not in str(req.url)
        assert req.headers["apikey"] == "sb_secret_test_only_not_real"
        assert "authorization" not in req.headers  # a new-style secret key is not a JWT
        replies["mode"] = "invalid"
        assert _call("GET", "/api/v2/auth/key", key=GOOD).status_code == 401
        for mode in ("http500", "http401", "two_rows", "no_rows", "odd_status", "ok_without_user",
                     "not_json", "timeout"):
            replies["mode"] = mode
            res = _call("GET", "/api/v2/auth/key", key=GOOD)
            assert res.status_code == 503, (mode, res.status_code)
        # Missing settings: 500, and the network is never touched.
        os.environ.pop("BACKEND_SUPABASE_SECRET_KEY")
        before = len(seen)
        res = _call("GET", "/api/v2/auth/key", key=GOOD)
        assert res.status_code == 500 and res.json()["error"] == "api_keys_not_configured"
        os.environ["BACKEND_SUPABASE_SECRET_KEY"] = "sb_secret_test_only_not_real"
        os.environ["BACKEND_SUPABASE_URL"] = "http://evil.example"  # plain http is refused
        assert _call("GET", "/api/v2/auth/key", key=GOOD).status_code == 500
        assert len(seen) == before
    finally:
        os.environ.pop("BACKEND_SUPABASE_URL", None)
        os.environ.pop("BACKEND_SUPABASE_SECRET_KEY", None)
        api_keys.set_checker(None)


# ----------------------------------------------------------------------------------------
# A good key
# ----------------------------------------------------------------------------------------
def test_good_key_becomes_an_identity():
    fake = _fake()
    try:
        res = _call("GET", "/api/v2/auth/key", key=GOOD)
        assert res.status_code == 200
        assert res.json() == {"auth": "api_key", "key_id": KEY_ID, "user_id": USER_ID, "plan": "pro",
                              "expires_at": "2027-02-27T10:00:00+00:00"}
        me = _call("GET", "/api/v2/auth/me", key=GOOD).json()
        assert me["username"] == USER_ID and me["role"] == "analyst" and me["auth"] == "api_key"
        assert _call("POST", "/api/v2/batch", key=GOOD, json=[{**_BASE, "kind": "bond"}]).status_code == 200
        assert _call("POST", "/api/v2/audit/export", key=GOOD).status_code == 200
        assert _call("POST", "/api/price/bond", key=GOOD, json=_BASE).json()["price"] > 0
        # Without a key, /auth/key refuses (a Bearer token is not enough).
        assert _call("GET", "/api/v2/auth/key").status_code == 401
        token = _client().post("/api/v2/auth/token", json={"username": "demo.user"}).json()["access_token"]
        assert _call("GET", "/api/v2/auth/key", headers={"Authorization": f"Bearer {token}"}).status_code == 401
        assert fake.calls and all(h == GOOD_HASH for h in fake.calls)
    finally:
        api_keys.set_checker(None)


def test_every_request_is_checked_no_caching():
    fake = _fake()
    try:
        assert _call("GET", "/api/v2/auth/key", key=GOOD).status_code == 200
        assert _call("GET", "/api/v2/auth/key", key=GOOD).status_code == 200
        assert fake.calls == [GOOD_HASH, GOOD_HASH]
        # Revoked (or plan lost) in the database: the very next request is refused.
        fake.answers[GOOD_HASH] = api_keys.KeyResult("invalid")
        assert _call("GET", "/api/v2/auth/key", key=GOOD).status_code == 401
        fake.answers[GOOD_HASH] = api_keys.KeyResult("no_plan")
        assert _call("GET", "/api/v2/auth/key", key=GOOD).status_code == 403
        assert len(fake.calls) == 4
    finally:
        api_keys.set_checker(None)


def test_the_key_header_never_reaches_the_endpoints():
    fake = _fake()
    try:
        app = _dedicated_app()
        res = _call("GET", "/api/v2/_test/headers", key=GOOD, app=app)
        assert res.status_code == 200 and "x-api-key" not in res.json()["headers"]
        # Also on a path where the key is ignored (health), it is removed.
        assert len(fake.calls) == 1
    finally:
        api_keys.set_checker(None)


# ----------------------------------------------------------------------------------------
# Limits
# ----------------------------------------------------------------------------------------
def test_per_key_limit_gives_429_and_each_key_has_its_own_bucket():
    fake = _fake()
    try:
        app = _dedicated_app(api_key_limit="3/minute")
        codes = [_call("GET", "/api/v2/auth/key", key=GOOD, app=app).status_code for _ in range(4)]
        assert codes == [200, 200, 200, 429], codes
        res = _call("GET", "/api/v2/auth/key", key=GOOD, app=app)
        assert res.status_code == 429 and res.json()["error"] == "rate_limited" and int(res.headers["retry-after"]) > 0
        assert res.headers["x-ratelimit-limit"] == "3" and res.headers["x-ratelimit-remaining"] == "0"
        # Another key of the same person is not affected.
        assert _call("GET", "/api/v2/auth/key", key=OTHER, app=app).status_code == 200
        # A good response carries the key bucket's headers.
        ok = _call("GET", "/api/v2/auth/key", key=OTHER, app=app)
        assert ok.headers["x-ratelimit-limit"] == "3" and ok.headers["x-ratelimit-remaining"] == "1"
        assert len(fake.calls) == 7
    finally:
        api_keys.set_checker(None)


def test_failed_keys_can_never_lock_out_a_valid_key():
    fake = _fake()
    try:
        app = _dedicated_app(v2_limit="2/minute", api_key_fail_limit="3/minute")
        start = len(_RECORDS)
        # An attacker on the same address floods bad keys: every one is a plain 401, never 429.
        for i in range(25):
            res = _call("POST", "/api/v2/sensitivity", key=UNKNOWN if i % 2 else "nfk_junk", app=app, json=_BASE)
            assert res.status_code == 401, (i, res.status_code)
        warnings = [r for r in _RECORDS[start:] if "many refused API keys" in r]
        assert len(warnings) == 1, warnings  # logged once per window, nothing blocked
        # ...and fills the shared per-IP bucket with anonymous calls.
        anon = [_call("POST", "/api/v2/sensitivity", app=app, json=_BASE).status_code for _ in range(3)]
        assert anon == [200, 200, 429], anon  # anonymous behaviour unchanged
        # The valid key on the very same address still works.
        for _ in range(5):
            assert _call("POST", "/api/v2/sensitivity", key=GOOD, app=app, json=_BASE).status_code == 200
        assert _call("GET", "/api/v2/auth/key", key=GOOD, app=app).status_code == 200
    finally:
        api_keys.set_checker(None)


# ----------------------------------------------------------------------------------------
# Paths that ignore the key
# ----------------------------------------------------------------------------------------
def test_health_options_and_token_never_call_the_database():
    fake = _fake()
    try:
        for path in ("/api/health", "/health", "/", "/api/v2/health"):
            assert _call("GET", path, key=GOOD).status_code == 200, path
            assert _call("GET", path, key="garbage").status_code == 200, path
        pre = _call("OPTIONS", "/api/v2/sensitivity", key=GOOD,
                    headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
                             "Access-Control-Request-Headers": "x-api-key,content-type"})
        assert pre.status_code == 200 and pre.headers["access-control-allow-origin"] == "http://localhost:5173"
        assert _call("OPTIONS", "/api/v2/sensitivity", key="garbage",
                     headers={"Origin": "http://localhost:5173",
                              "Access-Control-Request-Method": "POST"}).status_code == 200
        assert _call("POST", "/api/v2/auth/token", key=GOOD, json={"username": "demo.user"}).status_code == 200
        assert fake.calls == []
    finally:
        api_keys.set_checker(None)


# ----------------------------------------------------------------------------------------
# TRUST_PROXY: the client IP cannot be forged through X-Forwarded-For
# ----------------------------------------------------------------------------------------
def test_client_ip_uses_only_the_proxys_own_hop():
    def scope(*xff: str, peer: str = "10.0.0.1") -> dict:
        return {"client": (peer, 1234), "headers": [(b"x-forwarded-for", v.encode()) for v in xff]}

    try:
        assert security._client_ip(scope("6.6.6.6")) == "10.0.0.1"  # off: the TCP peer, header ignored
        os.environ["TRUST_PROXY"] = "true"
        assert security._client_ip(scope("203.0.113.7")) == "203.0.113.7"
        # The caller wrote 6.6.6.6; our proxy appended the real address on the right.
        assert security._client_ip(scope("6.6.6.6, 203.0.113.7")) == "203.0.113.7"
        assert security._client_ip(scope("6.6.6.6", "203.0.113.7")) == "203.0.113.7"  # two headers
        assert security._client_ip(scope("1.1.1.1, 2.2.2.2, 6.6.6.6, 203.0.113.7")) == "203.0.113.7"
        assert security._client_ip(scope()) == "10.0.0.1"  # no header: the peer
        assert security._client_ip(scope("6.6.6.6, not-an-ip")) == "10.0.0.1"
        assert security._client_ip(scope("2001:db8::1")) == "2001:db8::1"
        os.environ["TRUST_PROXY_HOPS"] = "2"  # two proxies in front (e.g. a CDN and a load balancer)
        assert security._client_ip(scope("6.6.6.6, 203.0.113.7, 198.51.100.2")) == "203.0.113.7"
        assert security._client_ip(scope("203.0.113.7")) == "10.0.0.1"  # too short: the peer
        os.environ["TRUST_PROXY_HOPS"] = "junk"
        assert security._client_ip(scope("6.6.6.6, 203.0.113.7")) == "203.0.113.7"  # falls back to 1
    finally:
        os.environ.pop("TRUST_PROXY", None)
        os.environ.pop("TRUST_PROXY_HOPS", None)


# ----------------------------------------------------------------------------------------
# Runs last (sorted by name): nothing of any key ever reached a log or a response.
# ----------------------------------------------------------------------------------------
def test_zz_no_key_or_hash_in_logs_or_responses():
    assert _RECORDS and _RESPONSES, "the earlier tests must have run"
    secrets = ["nfk_"] + [api_keys.hash_key(k) for k in ALL_KEYS] + [k[4:] for k in ALL_KEYS]
    for text in _RECORDS + _RESPONSES:
        low = text.lower()
        for s in secrets:
            assert s not in low, f"found {s[:8]}... in: {text[:200]}"
    assert any("api key accepted key_id=" in r for r in _RECORDS)
    assert any("api key refused (invalid)" in r for r in _RECORDS)
    assert any("api key refused (malformed)" in r for r in _RECORDS)


def _run() -> int:
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f"PASS  {name}")
        except Exception as exc:  # report every failure, never crash the runner
            failed += 1
            print(f"FAIL  {name}: {exc!r}")
    print(f"\n{len(tests) - failed}/{len(tests)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(_run())

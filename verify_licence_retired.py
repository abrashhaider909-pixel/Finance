"""Phase 124 stage B tests: the old licence endpoints are retired. No network, no database.

Each handler (frontend/api/license/activate.py and verify.py) is served by a real
http.server on 127.0.0.1 (a free port, this machine only) and called with http.client,
the same way the Vercel Python runtime drives a BaseHTTPRequestHandler.

Run with:
    python verify_licence_retired.py
"""
from __future__ import annotations

import http.client
import importlib.util
import json
import os
import sys
import threading
from contextlib import contextmanager
from http.server import HTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
LICENSE_DIR = os.path.join(ROOT, "frontend", "api", "license")
ENDPOINTS = ("activate", "verify")

EXPECTED_BODY = {
    "error": "licence_keys_retired",
    "message": "Licence keys are no longer used. Sign in to your account to see your plan.",
}
FAKE_KEY = "NF-PRO-0123456789ABCDEF01234567"


def _load(name: str):
    path = os.path.join(LICENSE_DIR, name + ".py")
    spec = importlib.util.spec_from_file_location(f"retired_{name}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@contextmanager
def _serve(name: str):
    server = HTTPServer(("127.0.0.1", 0), _load(name).handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()


@contextmanager
def _no_environment():
    saved = dict(os.environ)
    os.environ.clear()
    try:
        yield
    finally:
        os.environ.clear()
        os.environ.update(saved)


def _call(port: int, method: str, path: str = "/", body: bytes | None = None, headers: dict | None = None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request(method, path, body=body, headers=headers or {})
        res = conn.getresponse()
        return res.status, res.getheaders(), res.read()
    finally:
        conn.close()


def _check_gone(status, headers, raw, where: str):
    assert status == 410, f"{where}: status {status}, expected 410"
    assert json.loads(raw.decode("utf-8")) == EXPECTED_BODY, f"{where}: body {raw[:200]!r}"
    cors = [k for k, _ in headers if k.lower().startswith("access-control-")]
    assert not cors, f"{where}: CORS headers present: {cors}"


# ----------------------------------------------------------------------------------------
def test_get_post_and_options_all_give_410():
    for name in ENDPOINTS:
        with _serve(name) as port:
            for method in ("GET", "POST", "OPTIONS"):
                status, headers, raw = _call(port, method, f"/api/license/{name}")
                _check_gone(status, headers, raw, f"{name} {method}")


def test_any_other_method_also_gives_410():
    for name in ENDPOINTS:
        with _serve(name) as port:
            for method in ("PUT", "PATCH", "DELETE", "BREW"):
                status, headers, raw = _call(port, method, f"/api/license/{name}")
                _check_gone(status, headers, raw, f"{name} {method}")
            status, headers, raw = _call(port, "HEAD", f"/api/license/{name}")
            assert status == 410 and raw == b"", f"{name} HEAD: {status} {raw!r}"


def test_body_error_is_licence_keys_retired():
    for name in ENDPOINTS:
        with _serve(name) as port:
            _, _, raw = _call(port, "GET", f"/api/license/{name}")
            assert json.loads(raw)["error"] == "licence_keys_retired", name


def test_no_access_control_header_in_any_letter_case():
    for name in ENDPOINTS:
        with _serve(name) as port:
            for method in ("GET", "POST", "OPTIONS"):
                _, headers, _ = _call(port, method, f"/api/license/{name}",
                                      headers={"Origin": "https://example.invalid",
                                               "Access-Control-Request-Method": "POST"})
                names = [k.lower() for k, _ in headers]
                assert not [n for n in names if n.startswith("access-control-")], f"{name} {method}: {names}"


def test_same_answer_with_no_environment_variables():
    for name in ENDPOINTS:
        with _serve(name) as port:
            normal = _call(port, "GET", f"/api/license/{name}")
            with _no_environment():
                assert not os.environ
                empty = _call(port, "GET", f"/api/license/{name}")
            assert normal[0] == empty[0] == 410, name
            assert normal[2] == empty[2], name
        # Loading and serving the module with no environment at all also works.
        with _no_environment():
            with _serve(name) as port:
                _check_gone(*_call(port, "POST", f"/api/license/{name}"), f"{name} (no env)")


def test_fake_key_in_query_and_body_is_ignored_and_never_echoed():
    for name in ENDPOINTS:
        with _serve(name) as port:
            plain = _call(port, "GET", f"/api/license/{name}")
            body = json.dumps({"licenseKey": FAKE_KEY, "license_key": FAKE_KEY, "key": FAKE_KEY}).encode()
            for method in ("GET", "POST"):
                status, headers, raw = _call(
                    port, method, f"/api/license/{name}?licenseKey={FAKE_KEY}&key={FAKE_KEY}",
                    body=body if method == "POST" else None,
                    headers={"Content-Type": "application/json", "Authorization": "Bearer fake-token"})
                _check_gone(status, headers, raw, f"{name} {method} with key")
                assert raw == plain[2], f"{name} {method}: body differs when a key is sent"
                everything = raw.decode("utf-8") + " ".join(f"{k}: {v}" for k, v in headers)
                assert FAKE_KEY not in everything and "fake-token" not in everything, f"{name} {method}"


def test_handlers_read_no_setting_and_call_nothing():
    for name in ENDPOINTS:
        src = open(os.path.join(LICENSE_DIR, name + ".py"), encoding="utf-8").read()
        for word in ("os.environ", "getenv", "urlopen", "urllib", "requests", "supabase", "lemon",
                     "rfile", "Access-Control", "print(", "_license_check"):
            assert word.lower() not in src.lower(), f"{name}.py contains {word!r}"


def test_the_shared_licence_check_module_is_gone():
    assert not os.path.exists(os.path.join(LICENSE_DIR, "_license_check.py"))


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

# Phase 132: How to deploy the FastAPI backend for free (plan only)

Date: 2026-12-01. Research and plan only. No code was changed.

**In one sentence:** put the backend on a **Render free web service** for $0. Test it. Only
then add the two Supabase settings that switch on the Phase 123 API-key check.

---

## 1. What the backend is (read from the code)

### How it starts

There are two start styles in the repo. Both work, because `backend/main.py` tries
`from backend.v2 ...` first and falls back to `from v2 ...` (lines 9-12 and 311-314).

| Where | Folder it runs from | Exact command |
|---|---|---|
| `backend/render.yaml` (use this one on Render) | `backend/` | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
| `backend/Dockerfile` | the parent of `backend/` | `uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers` |
| `README.md` (on your own computer) | `backend/` | `uvicorn main:app --reload --port 8000` |

The ASGI app is the variable `app` in `backend/main.py`.

### Python version

- `backend/Dockerfile` uses **Python 3.12** (`python:3.12-slim`).
- Your local `backend/.venv` runs **Python 3.14.5**, and the tests pass there.
- Render's default for new services is **3.14.10**
  ([Render: Python version](https://render.com/docs/python-version)).
- `requirements.txt` handles both: `numpy==1.26.4` below 3.13 and `numpy==2.5.4` from 3.13 up.

**Plan:** pin Render to **3.14.5**, the version you already test on, by setting the
environment variable `PYTHON_VERSION`. Render needs the full number
("You must specify a fully qualified version",
[Render: Python version](https://render.com/docs/python-version)).

### Dependency file

`backend/requirements.txt`: fastapi, uvicorn[standard], pydantic, python-multipart,
python-dotenv, numpy, slowapi, PyJWT, httpx, openpyxl. The root `requirements.txt` is an
identical copy.

### Environment variables the backend reads (names only)

I found these by searching `backend/main.py` and `backend/v2/*.py` for `os.environ`. The
backend never calls `load_dotenv`, so it reads only what the host gives it.

| Name | Secret? | Needed? | What it does |
|---|---|---|---|
| `BACKEND_SUPABASE_URL` | No (but do not post it publicly) | Only for API keys | Your Supabase project address, `https://<project>.supabase.co` |
| `BACKEND_SUPABASE_SECRET_KEY` | **YES** | Only for API keys | The backend's **own** Supabase secret key |
| `API_KEY_CHECK_TIMEOUT_SECONDS` | No | Optional (default 2) | How long one key check may take (0.5 to 10) |
| `TRUST_PROXY` | No | Recommended | `true` = read the caller's IP from the host's proxy header |
| `TRUST_PROXY_HOPS` | No | Recommended (default 1) | How many proxies to count from the right (1 to 5) |
| `CORS_ORIGINS` | No | Optional | Extra websites allowed to call the API, comma separated. `https://noorfinance.vercel.app` is already built in |
| `JWT_SECRET` | **YES** | Optional | Signs demo tokens for `/api/v2/auth/token`. The frontend does not use this route, so you can leave it unset (the route then answers "not configured") |
| `JWT_TTL_MINUTES` | No | Optional (default 60) | How long a demo token lasts |
| `DEMO_ADMIN_PASSWORD` | **YES** | Optional | Leave it **unset**. That switches admin demo tokens off |
| `RATE_LIMIT` | No | Optional (default `60/minute`) | Limit per IP for `/api/v2/*` |
| `RATE_LIMIT_HEALTH` | No | Optional (default `200/minute`) | Limit per IP for the health routes |
| `RATE_LIMIT_AUTH` | No | Optional (default `10/minute`) | Limit per IP for `/api/v2/auth/token` |
| `RATE_LIMIT_API_KEY` | No | Optional (default `60/minute`) | Limit per API key |
| `RATE_LIMIT_API_KEY_FAIL` | No | Optional (default `10/minute`) | Refused keys per IP. These are counted and logged, never blocked |
| `PYTHON_VERSION` | No | Render only | Pins Python, for example `3.14.5` |

**Do NOT put these on the backend host.** They belong to the Vercel functions only:
`SUPABASE_SERVICE_ROLE_KEY`, `PAYMENT_WEBHOOK_SECRET`, the `LEMONSQUEEZY_*` settings, the
`RESEND_*` settings, and everything starting with `VITE_`.

### Two facts that shape the plan

1. **The frontend already expects Render.** `frontend/src/api/config.ts` falls back to
   `https://noorfinance-api.onrender.com` when `VITE_API_URL` is not set. If you name the
   Render service `noorfinance-api`, you do not need to change the frontend.
2. **The frontend gives up after 3 seconds.** `apiFetch` has `timeoutMs = 3000`. A sleeping
   free server takes about a minute to wake (see section 2), so the first visitor after a
   quiet spell sees the "offline" fallback. This is the main weakness of the free plan.

Also note: the root `vercel.json` and `api/index.py` could run FastAPI on Vercel, but they
are **not live**. The README says the Vercel project's Root Directory is `frontend`, so
Vercel only uses `frontend/vercel.json` and `frontend/api/`.

---

## 2. The options compared (official pages only)

### (a) Render free web service

| Question | Answer | Source |
|---|---|---|
| Monthly cost | **$0** ("Free, $0/month, 512 MB RAM") | [render.com/pricing](https://render.com/pricing) |
| Card required? | Not listed as required to create a free service. Without a card, going over the free bandwidth suspends free services for the rest of the month instead of billing you | [render.com/docs/free](https://render.com/docs/free) |
| Sleep | Sleeps after **15 minutes** with no traffic. Waking takes **about one minute** | [render.com/docs/free](https://render.com/docs/free) |
| Hours | 750 free instance hours per workspace each month. One always-on service uses at most 744 | [render.com/docs/free](https://render.com/docs/free) |
| Request time limit | Up to 100 minutes (from a Render help article, not the main docs) | [Render article](https://render.com/articles/why-does-my-render-app-time-out-after-30-seconds.md) |
| Memory / CPU | 512 MB RAM, 0.1 CPU | [render.com/docs/free](https://render.com/docs/free) |
| Other limits | No SSH or shell. Files are wiped on every restart. "Render might restart a Free web service at any time." One instance only. 5 GB outbound bandwidth per month on the Hobby workspace | [render.com/docs/free](https://render.com/docs/free), [pricing](https://render.com/pricing) |
| Next step up | Starter: $7/month, 512 MB, does not sleep | [render.com/pricing](https://render.com/pricing) |
| Suits a small API? | **Yes, for a demo or soft launch.** The one-minute wake-up is the big minus. Rate-limit counters live in memory, and with one instance they are exact (good) |  |

### (b) FastAPI on Vercel as a Python function

| Question | Answer | Source |
|---|---|---|
| Monthly cost | **$0** on Hobby. Pro is $20/month | [vercel.com/pricing](https://vercel.com/pricing) |
| Card required? | No card is mentioned for Hobby (card details are only asked when upgrading to Pro) | [vercel.com/docs/plans/hobby](https://vercel.com/docs/plans/hobby) |
| **Commercial use** | **Not allowed on Hobby.** "You shall only use the Services under a Hobby plan for your personal or non-commercial use." (Terms, section 4) | [vercel.com/legal/terms](https://vercel.com/legal/terms) |
| Cold start | Not documented. Usually seconds, not a minute | [Python runtime](https://vercel.com/docs/functions/runtimes/python) |
| Request time limit | 300 seconds (default and maximum) on Hobby | [Function limits](https://vercel.com/docs/functions/limitations) |
| Memory | 2 GB / 1 vCPU. The Python bundle can be up to 500 MB | [Function limits](https://vercel.com/docs/functions/limitations) |
| Monthly allowance | 1M invocations, 4 CPU-hours, 360 GB-hours of memory, 100 GB transfer. Over the cap, you wait 30 days. You cannot pay for more on Hobby | [Hobby plan](https://vercel.com/docs/plans/hobby) |
| Python versions | 3.12 (default), 3.13, 3.14 | [Python runtime](https://vercel.com/docs/functions/runtimes/python) |
| Suits a small API? | Technically yes, but: (1) the Hobby terms forbid commercial use, and NoorFinance sells plans; (2) it needs a **second** Vercel project or a code move, because the current project's root is `frontend`; (3) each function instance keeps its own rate-limit counters (already noted in `STATUS.md`) |  |

### (c) Other options: is anything else genuinely free?

| Provider | Free? | Card? | Sleep | Memory | Verdict | Source |
|---|---|---|---|---|---|---|
| **Koyeb** free instance | Yes ($0, "free of charge") | Not stated on the pages read: check at sign-up | Sleeps after **1 hour**. Wakes in "1 to 5 seconds" | 512 MB, 0.1 vCPU, one per organization, Frankfurt or Washington | Genuinely free and wakes faster than Render, but Koyeb says it "should not be used for production applications". **Best backup.** | [instances](https://www.koyeb.com/docs/reference/instances), [scale to zero](https://www.koyeb.com/docs/run-and-scale/scale-to-zero) |
| Google Cloud Run | Free allowance (2M requests per month) | **Required** ("A Google Cloud billing account is required") | Can scale to zero | Not checked | Not suitable without a card | [free features](https://docs.cloud.google.com/free/docs/free-cloud-features) |
| Fly.io | $1 credit without a card, $5 per month with one | Effectively required | Optional auto-stop | 256 MB smallest | Not truly free | [pricing](https://docs.fly.io/about/pricing) |
| PythonAnywhere | $0 Beginner | Not stated | Not stated | Not stated | Free accounts can only reach "specific sites" on the internet, which may block Supabase. FastAPI support is not stated | [pricing](https://www.pythonanywhere.com/pricing/) |

---

## 3. Recommendation

**Use the Render free web service now.**

Why:
- It costs $0 and, per the docs, needs no card.
- The frontend already points to `https://noorfinance-api.onrender.com`, so nothing in the
  frontend has to change.
- The repo already has `backend/render.yaml`.
- It is one long-running process, so the rate limits and the API-key client behave exactly as
  tested.
- Unlike Vercel Hobby, it has no "non-commercial only" rule.

**Cost at launch: $0 per month.**

**What would force an upgrade** (Render Starter, $7/month, no sleep):
1. Paying customers use API keys. Waking up takes about a minute, and an API customer will
   not accept that. **Upgrade before you sell API access.**
2. Users complain that the site shows "offline" on their first visit (because of the
   3-second frontend timeout).
3. The 512 MB memory runs out. Watch for "out of memory" restarts in the logs; big
   `/api/v2/batch` jobs use the most memory.
4. You go over 5 GB of outbound traffic a month. Without a card, Render suspends the free
   service until next month.
5. You need a second free service, so the 750 hours are shared.

**Separate warning (not about the backend):** the frontend also runs on Vercel. If that
project is on Hobby, Vercel's terms allow only "personal or non-commercial use". When you
start taking money, that project needs Vercel Pro ($20/month), or you need another host.
This is a decision for you to make before the first sale.

---

## 4. Step by step on Render (beginner version)

You do all of this in the browser. No code changes are needed.

### Part A: create the service (without the API-key settings)

1. Go to <https://render.com> and sign up with **GitHub**. Allow Render to see the
   repository (you can allow just this one repo).
2. Click **New +**, then **Web Service**.
3. Pick the repository `bond-sukuk-pricing-engine`.
4. Fill in the form exactly like this:

   | Field | Value |
   |---|---|
   | Name | `noorfinance-api` (this gives `https://noorfinance-api.onrender.com`; if the name is taken, see step 9) |
   | Region | The one closest to your Supabase project's region |
   | Branch | `main` |
   | **Root Directory** | `backend` |
   | Runtime / Language | Python 3 |
   | Build Command | `pip install -r requirements.txt` |
   | Start Command | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
   | Instance Type | **Free** |

   The Root Directory makes Render run every command inside `backend/`, and it only
   redeploys when files under `backend/` change
   ([Render: root directory](https://render.com/docs/monorepo-support)).
   Do **not** use "Blueprint" for now. `render.yaml` sits in `backend/`, not in the repo root,
   so the normal form is simpler.
5. Open **Advanced** or **Environment Variables** and add these (name on the left, value on
   the right). **Do not add the two `BACKEND_SUPABASE_*` settings yet.**

   | Name | Value to type |
   |---|---|
   | `PYTHON_VERSION` | `3.14.5` |
   | `TRUST_PROXY` | `true` |
   | `TRUST_PROXY_HOPS` | `1` |

   Leave `JWT_SECRET` and `DEMO_ADMIN_PASSWORD` **unset**; nothing in the frontend needs
   them. If you later want demo tokens, make a random 48-byte value on your own computer
   with PowerShell 5.1:
   `$b = New-Object byte[] 48; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)`
   Paste it straight into Render. Never paste it anywhere else.
6. Click **Create Web Service**. Wait for the log to say the build succeeded and the service
   is live (often 2 to 5 minutes; numpy is the slow part).
7. Do the checks in section 5, steps 1 to 4.
8. **About `TRUST_PROXY_HOPS`:** Render's docs say its load balancer forwards requests, but
   they do **not** say how many `X-Forwarded-For` entries it adds. So start with `1`, which
   reads the entry our own nearest proxy wrote, and **prove it** with check 3 in section 5.
   If check 3 fails, set `TRUST_PROXY` to `false` and tell me. With `false`, every caller
   shares one limit bucket, which is safe but stricter.
9. If the name `noorfinance-api` was taken, Render gives a different address. Then in
   **Vercel**, in the frontend project, under Settings, then Environment Variables, set
   `VITE_API_URL` to the new `https://....onrender.com` address and **redeploy the frontend**.

### Part B: switch on API keys (only after Part A passes)

See the exact order in section 5. The settings are:

| Name | Where you get the value |
|---|---|
| `BACKEND_SUPABASE_URL` | Supabase dashboard, Project Settings, Data API / API: the Project URL, `https://<project>.supabase.co`, with no slash at the end |
| `BACKEND_SUPABASE_SECRET_KEY` | A **new** secret key made just for this backend (below) |

**The backend's Supabase secret key must be a SEPARATE key:**
- In Supabase, go to Project Settings, then **API Keys**, then **Secret keys**, then
  **Add new secret key**. Name it something like `backend-render`
  ([Supabase: API keys](https://supabase.com/docs/guides/api/api-keys)).
- Do **not** reuse the key in Vercel's `SUPABASE_SERVICE_ROLE_KEY`, or any other key. Then,
  if one leaks, you delete only that one, and the other service keeps working.
- This key can do **everything** in your database. It goes **only** into the Render
  environment variable box. **Never** put it in git, in any `.env` file you commit, in
  `frontend/` or any `VITE_` variable (anything with `VITE_` is shipped to every browser),
  in a chat, or in a screenshot.
- The code accepts both the new `sb_secret_...` keys and the old `eyJ...` style keys.

---

## 5. Checks that prove it works, and the order for switching on Phase 123

Run these in PowerShell. `curl.exe` comes with Windows; type `curl.exe`, not `curl`. Below,
`$api` stands for your Render address:

```powershell
$api = "https://noorfinance-api.onrender.com"
```

### Before the API-key settings exist

1. **Health check** (the first call may take about a minute while it wakes up):
   `curl.exe -i "$api/api/health"`
   Expect: `HTTP/1.1 200` and JSON with `"status":"ok"` and `"v2_status":"ok"`.
   If `v2_status` is `degraded`, stop and read the Render logs.
2. **A normal calculation without a key:**
   `curl.exe -i "$api/api/yield-curve"`
   Expect: `200` with a list of `points`.
3. **Proxy check for `TRUST_PROXY_HOPS`** (proves a caller cannot fake their IP):
   ```powershell
   curl.exe -s -D - -o NUL "$api/api/health" | Select-String "X-RateLimit-Remaining"
   curl.exe -s -D - -o NUL -H "X-Forwarded-For: 1.2.3.4" "$api/api/health" | Select-String "X-RateLimit-Remaining"
   curl.exe -s -D - -o NUL -H "X-Forwarded-For: 5.6.7.8" "$api/api/health" | Select-String "X-RateLimit-Remaining"
   ```
   **Pass:** the number goes down by 1 each time (for example 199, 198, 197). The fake header
   was ignored.
   **Fail:** the number jumps back up (199, 199, 199). The fake value was believed. Set
   `TRUST_PROXY=false` on Render and report back.
   A second, optional check: run the first line from your phone's hotspot and from Wi-Fi.
   Different numbers mean different callers get different buckets, which is correct.
4. **The real site:** open <https://noorfinance.vercel.app>, wait for the backend to be awake,
   and use the Bond/Sukuk calculator. The yield curve should load, with no "offline" note.
   In the browser's DevTools Network tab, calls go to `noorfinance-api.onrender.com` and
   answer 200.
5. **A key sent too early gives a clear error, not a crash:**
   `curl.exe -i -H "X-API-Key: nfk_0000000000000000000000000000000000000000000000000000000000000000" "$api/api/v2/auth/key"`
   Expect: `500` with `api_keys_not_configured`. That is correct for now: key checks are off,
   and requests without a key still work.

### Exact order for switching on the Phase 123 API-key check

1. Steps 1 to 4 above all pass. The backend is live.
2. **Is the database part already installed?** In the Supabase SQL editor, run
   `supabase/phase123/verify.sql` (read-only). Expect the last row `37 ok, 0 not ok`.
   - If it says `function public.check_api_key(text) does not exist`, run in this order:
     `supabase/phase123/BEFORE.sql` (save the output), `RUN_1_migration.sql`, `verify.sql`
     again, and `RUN_2_proof.sql`. The proof always ends in an error on purpose; the message
     must say `71 PASS, 0 FAIL`.
   - Phase 122 (`public.api_keys`) must already be installed. `verify.sql` will say so if it
     is not.
3. In Supabase, create the **new, separate** secret key `backend-render` (section 4,
   Part B).
4. In Render, open Environment, add `BACKEND_SUPABASE_URL` and `BACKEND_SUPABASE_SECRET_KEY`,
   then **Save, rebuild, and deploy**. Wait until it is live.
5. Run check 5 again with the fake all-zeros key. Now expect **`401`** with
   `invalid_api_key`, not 500. That proves the backend reached the database and got the
   answer "invalid".
   - If you get `503 auth_unavailable`, the backend cannot reach Supabase or the key is
     wrong. Check that the URL has no typo and that the secret was pasted with no spaces.
   - If you still get `500 api_keys_not_configured`, the settings were not saved, the
     deploy did not finish, or the URL does not start with `https://`.
6. Run checks 1 and 2 again. They must still answer `200`. Requests without a key do not
   change.
7. **Live test with a real key.** The app has no "create key" button yet (the API Keys page
   still shows the old licence screen), so for now an owner-only test is done in the
   Supabase SQL editor. Your account must be on Pro or Enterprise (for example the Phase 124
   `manual` subscription).
   ```sql
   begin;
   select set_config('request.jwt.claims',
     '{"sub":"<YOUR-USER-UUID>","role":"authenticated","aal":"aal2"}', true);
   set local role authenticated;
   select * from public.create_api_key('render-live-test', 30);
   commit;
   ```
   (`<YOUR-USER-UUID>` is your id from Authentication, then Users. The `aal2` part pretends you
   already entered your authenticator code; only you, as the database owner, can do this.)
   The key is shown **once**. Copy it into your password manager and nowhere else. Then:
   ```powershell
   $k = Read-Host "Paste the test key"
   curl.exe -i -H "X-API-Key: $k" "$api/api/v2/auth/key"
   ```
   Expect: `200` with `"auth":"api_key"`, your `key_id` and your `plan`. Close the window
   afterwards. Also try one wrong character in the key: expect `401 invalid_api_key`.
8. **Revoke the test key** (same SQL editor pattern, with
   `select public.revoke_api_key('<key_id>');` in place of `create_api_key`). Run step 7's
   curl again: now expect `401`. This proves that revoking works on the very next request
   (nothing is cached).
9. Update `STATUS.md` in a later phase to say the backend is live and the key check is on.

---

## 6. What could go wrong, and how to undo it

| Problem | What you see | Fix or undo |
|---|---|---|
| Build fails on numpy or Python | Red build log on Render | Check `PYTHON_VERSION` is exactly `3.14.5`. If it still fails, try `3.12.8` (what the Dockerfile uses; numpy 1.26.4 is then installed) |
| `ModuleNotFoundError: v2` or `backend` | App crashes at start | Root Directory must be `backend` and the start command must be `uvicorn main:app ...` (not `backend.main:app`) |
| Site shows "offline" on the first visit | Calculator fallback | The free server was asleep (15 min idle, about 1 min to wake). Refresh after a minute. The long-term fix is Starter ($7/month) |
| Browser CORS error | Console says "blocked by CORS" | `https://noorfinance.vercel.app` is built in. For any other address (a custom domain or a Vercel preview), add it to `CORS_ORIGINS` on Render, comma separated, with no `*` and no trailing slash |
| Proxy check 3 fails | The counter resets with a fake header | Set `TRUST_PROXY=false` (safe default), save, redeploy |
| Key check answers 503 | `auth_unavailable` | Supabase is slow, down or paused, or the secret is wrong. It fails closed: no key request gets through. Requests without a key still work |
| **The backend secret key leaked** | It appeared in git, a screenshot or a chat | At once: Supabase, then API Keys, then **delete** that secret key. Make a new one, paste it into Render, redeploy. The Vercel key is unaffected because it is separate. If it reached git, removing it from history is not enough: deleting the key is the fix |
| A bad deploy | Errors after a change | In Render's **Events / Deploys** list, roll back to the last good deploy |
| You want API keys off again | — | Delete `BACKEND_SUPABASE_URL` and `BACKEND_SUPABASE_SECRET_KEY` on Render and redeploy. Key requests then answer `500 api_keys_not_configured`, and everything else works. The database function can stay. Only if you must remove it, run `supabase/phase123/undo.sql` (before any Phase 122 or earlier undo) |
| You want the backend gone | — | Render, then Settings, then **Suspend** (keeps the settings) or **Delete Web Service**. The frontend falls back to its offline mode. If you set `VITE_API_URL` in step 9, remove it and redeploy the frontend |
| Free hours or bandwidth used up | Service suspended until next month | Add a card and accept small charges, or upgrade to Starter |

---

## 7. Decisions you must make

1. Do you accept the one-minute wake-up for now, and upgrade to Render Starter ($7/month)
   before you sell API access?
2. Will you keep the Render service name `noorfinance-api`? If not, you must set
   `VITE_API_URL` in Vercel.
3. Python version: keep `3.14.5` (what you test on), or use `3.12.x` to match the Dockerfile.
   One of the two files should be brought in line later.
4. Will you leave `JWT_SECRET` and `DEMO_ADMIN_PASSWORD` unset (recommended)?
5. **Is the Vercel frontend project on Hobby?** If so, its terms allow only "personal or
   non-commercial use". Decide what to do (Vercel Pro at $20/month, or another host) before
   the first sale.
6. Koyeb stays the backup if Render's sleep becomes a problem before you can pay. Check
   whether Koyeb asks for a card at sign-up.

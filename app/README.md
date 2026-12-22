# REPLAYD SaaS — Creator Automation MVP

Upload match video → ranked highlight candidates → 9:16 clip export →
campaign view tracking. React frontend, FastAPI backend wrapping the existing
REPLAYD core (`../REPLAYD/replayd`) — detection (`analyze_video`) and vertical
rendering (`render_clip`) are reused, not reinvented. Rules-based ranker,
labelled honestly; no trained classifier claimed.

MVP cut: no billing, no teams, single-user dashboard per account.

**Deploying?** Follow [DEPLOY_CHECKLIST.md](DEPLOY_CHECKLIST.md) step by step.
This README is the reference; the checklist is the click-by-click sequence.

## Run locally (₹0, no accounts, no secrets)

Prereqs: Python 3.12, Node 18+, FFmpeg **and** ffprobe on PATH
(`brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Debian/Ubuntu).

```bash
# backend (terminal 1) — run from app/
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
.venv/bin/uvicorn backend.main:app --reload --port 8000

# frontend (terminal 2)
cd frontend
npm install && npm run dev   # http://localhost:5173
```

No `.env` needed locally: with no Supabase/R2 variables set, auth and storage
fall back to local SQLite + local disk (see "Modes" below). The Vite dev
server proxies `/api` to `localhost:8000`, so `VITE_API_URL` stays blank.

Sign up with any email/password, upload a video (mp4/mov/mkv/webm, ≤350 MB,
≤20 min), wait for status `ready`, open Candidates, Export 9:16, add campaign
entries to track views.

Health check: `curl localhost:8000/api/health` — reports which auth/storage
mode is active. Always check this first when something looks wrong.

## Architecture

```
frontend/   React + Vite SPA: landing, login/signup, dashboard
            (upload, videos, candidates, 9:16 export, campaign stats)
backend/    FastAPI (backend/main.py): auth, upload + caps/quotas,
            background analysis thread, clip export, campaign CRUD,
            retention cleanup
../REPLAYD  replayd.core.analyze_video (audio surge + shot transitions)
            replayd.export.render_clip (720x1280 padded / center-crop)
data/       SQLite db + uploads/ + clips/ (local fallback storage only)
```

> **Repo layout matters:** the backend imports the core from the sibling
> `../REPLAYD` folder. Any repo/deploy must contain both folders side by
> side (`app/` and `REPLAYD/` under one root), or the `replayd/` package
> must be vendored into `app/` first. Deploying `app/` alone will fail on
> import. See the checklist, step 1.

## Modes: auth and storage switch on env vars

Both switches are automatic — presence of the env vars turns production mode
on; absence means local fallback. Nothing to toggle in code.

| Concern | Local fallback (default) | Production |
|---|---|---|
| Auth | Email+password in SQLite, opaque session token. Dev stub — **not for real users** | Supabase Auth. Frontend signs in with supabase-js and sends the JWT as a Bearer token; backend verifies it via `SUPABASE_JWKS_URL` (preferred, asymmetric keys) or `SUPABASE_JWT_SECRET` (legacy HS256) |
| Storage | `data/uploads/` + `data/clips/` on local disk | Cloudflare R2 via boto3 (S3 API) when `R2_BUCKET` + credentials are set |
| Database | SQLite file in `data/` | Still SQLite on the backend disk for the MVP (see honest limits — this is the weakest part of the free-tier setup) |

Never put `SUPABASE_JWT_SECRET`, the R2 secret key, or any service-role key
in the frontend. Only `VITE_`-prefixed variables reach the browser, and the
only ones used are the Supabase URL, the anon (public) key, and the API URL.

## Quotas, caps, retention

All enforced server-side, all tunable by env var:

| Limit | Env var | Default / suggested |
|---|---|---|
| Single upload size | `MAX_UPLOAD_MB` | 350 |
| Video duration | `MAX_DURATION_SEC` | 1200 (20 min) |
| Videos kept per user | `MAX_VIDEOS_PER_USER` | suggested starting value: 5 |
| Total stored MB per user | `MAX_TOTAL_MB_PER_USER` | suggested starting value: 1024 (1 GB) |
| Auto-delete uploads + clips after | `RETENTION_HOURS` | 24 |

The per-user quota defaults above are *suggested starting values* for a 10 GB
R2 bucket (≈10 users at 1 GB each before the bucket fills, less with clips);
confirm the actual defaults in code / `/api/health` and tune before inviting
users. Retention cleanup deletes files older than `RETENTION_HOURS`
(`POST /api/admin/cleanup` triggers it manually). Retention is what makes a
10 GB free bucket survivable — do not raise it casually.

## Free-tier deployment overview

Four free services, no card charges if limits are respected (one caveat:
Cloudflare generally asks for a payment method on file to enable R2, even on
the free tier — usage inside free limits still bills $0).

| Service | Role | Free tier (approximate — verify on their pricing pages) |
|---|---|---|
| Supabase | Auth (email/password, JWTs) | ~50k monthly active users, ~500 MB database, ~1 GB file storage, ~5 GB bandwidth; **free projects pause after ~1 week of inactivity** and must be manually resumed; ~2 free projects per org |
| Cloudflare R2 | Video + clip storage | 10 GB storage, ~1M write (Class A) + ~10M read (Class B) operations/month, **no egress fees** |
| Render | FastAPI backend (free web service) | ~512 MB RAM, fractional CPU (~0.1), **sleeps after ~15 min idle** (cold start ~30–60 s), ~750 free instance-hours/month, ephemeral disk, ~100 GB bandwidth/month |
| Vercel | React frontend (Hobby) | ~100 GB bandwidth/month; Hobby plan terms are for personal/non-commercial use — if this starts earning money, budget for Pro |

Exact signup steps are in [DEPLOY_CHECKLIST.md](DEPLOY_CHECKLIST.md). Summary:

1. **GitHub** — one repo containing `app/` + `REPLAYD/` side by side.
2. **Supabase** — create project, copy Project URL + anon key (+ JWT secret
   if using legacy verification).
3. **Cloudflare R2** — create a private bucket + scoped API token, copy
   Access Key ID, Secret Access Key, Account ID.
4. **Render** — web service from the repo using `render.yaml`
   (root directory `app`), backend env vars pasted in.
5. **Vercel** — import the same repo, root directory `app/frontend`,
   frontend env vars pasted in.
6. **Two-pass wiring** (order dependency, unavoidable): Render must deploy
   first so its URL exists for Vercel's `VITE_API_URL`; then Vercel's URL
   goes back into Render's `CORS_ORIGINS` (and Supabase Auth Site URL), and
   Render redeploys. Details in the checklist (steps 5–7).

## Environment variables: who gets what

Backend variables go in **Render** (service → Environment). Frontend
variables go in **Vercel** (project → Settings → Environment Variables) and
are baked into the JS bundle at build time — changing one requires a
redeploy. Locally, copy `.env.example` to `.env` (backend) /
`frontend/.env.local` (frontend) only if you want to test production modes.

| Variable | Render (backend) | Vercel (frontend) | Notes |
|---|:---:|:---:|---|
| `SUPABASE_URL` | ✅ | — | `https://<project-ref>.supabase.co` |
| `SUPABASE_JWT_SECRET` | ✅* | — | *Either this **or** JWKS URL. Legacy HS256 secret |
| `SUPABASE_JWKS_URL` | ✅* | — | *Preferred. `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` |
| `VITE_SUPABASE_URL` | — | ✅ | Same value as `SUPABASE_URL` |
| `VITE_SUPABASE_ANON_KEY` | — | ✅ | Anon/public key — safe in browser, it is not a secret |
| `R2_BUCKET` | ✅ | — | e.g. `replayd-videos` |
| `R2_ACCOUNT_ID` | ✅* | — | *Either this **or** `R2_ENDPOINT_URL` |
| `R2_ENDPOINT_URL` | ✅* | — | *`https://<account-id>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID` | ✅ | — | From the R2 API token |
| `R2_SECRET_ACCESS_KEY` | ✅ | — | Shown once at token creation — save it then |
| `MAX_VIDEOS_PER_USER` | ✅ | — | Suggested start: `5` |
| `MAX_TOTAL_MB_PER_USER` | ✅ | — | Suggested start: `1024` |
| `MAX_UPLOAD_MB` | ✅ | — | `350` |
| `MAX_DURATION_SEC` | ✅ | — | `1200` |
| `RETENTION_HOURS` | ✅ | — | `24` |
| `CORS_ORIGINS` | ✅ | — | Vercel URL, no trailing slash; comma-separate multiples |
| `VITE_API_URL` | — | ✅ | Render URL, no trailing slash |

## FFmpeg on Render — read before first deploy

The analysis core shells out to both `ffmpeg` and `ffprobe`. On Render's
**native Python environment you cannot `apt-get install` anything** (no root
in the build), and whether ffmpeg/ffprobe are preinstalled there is not
guaranteed — treat it as unverified until the first deploy proves it
(check the Render shell/logs, or upload a short test video and watch it
reach `ready`). `render.yaml` therefore does **not** attempt apt-get.

If ffmpeg is missing on native, in order of reliability:

1. **Docker runtime on Render (recommended if native fails).** A small
   Dockerfile based on `python:3.12-slim` with
   `apt-get update && apt-get install -y ffmpeg` gives both binaries,
   pinned and reproducible. Render free tier supports Docker web services.
   Switching means changing `runtime: python` to `runtime: docker` in
   `render.yaml` and adding the Dockerfile — a code change, done before
   redeploying, not a dashboard toggle.
2. **Pip-bundled binaries (fallback, verify first).** `imageio-ffmpeg`
   bundles a static **ffmpeg only — no ffprobe**, and the core needs both,
   so it is not sufficient alone. Packages such as `static-ffmpeg` claim to
   provide both binaries; that claim and the code changes to point at the
   bundled paths would need testing before relying on it.

## Honest free-tier limitations

- **Render free sleeps** after ~15 min idle; first request then takes
  ~30–60 s. The frontend will look broken on first load unless it shows a
  "waking up" state. There is no legitimate keep-alive on the free tier —
  don't cron-ping it to dodge sleep; that burns the ~750 free hours anyway.
- **Render disk is ephemeral.** Every deploy/restart wipes local disk.
  Uploads/clips survive only because they live in R2 — but the **SQLite
  database still lives on that disk**, so user/video/campaign records can
  be lost on redeploy even though the files survive in R2. This is the
  MVP's known weak point; moving metadata to Supabase Postgres is the
  first post-MVP fix. Until then: don't redeploy casually with live users.
- **Weak CPU + tiny RAM (~512 MB).** A 20-min video analysis takes minutes,
  not seconds, and two simultaneous analyses may OOM or crawl. Processing
  is a background thread in the same process — no job queue yet. One user
  at a time is the realistic free-tier concurrency.
- **R2 free = 10 GB total, for everyone combined.** Quotas + 24 h retention
  are mandatory, not polish. A handful of active creators can fill it.
- **Supabase free projects pause** after ~1 week without activity; auth
  stops working until someone clicks Resume in the dashboard. Fine for
  testing, embarrassing for a launch — check before sharing the link.
- **Vercel Hobby is non-commercial** per its terms. Free while validating;
  charging creators means upgrading.
- Detection is audio-surge + shot-transition heuristics. False alarms
  happen; the creator reviews every candidate. Not a goal classifier.
- Local auth password hashing is a dev stub — production must run with
  Supabase Auth env vars set before real users sign up. Verify
  `/api/health` reports `"auth": "supabase"` on the live backend.
- Copyright: uploads stay private per user (R2 bucket must stay private —
  never enable public access); users are responsible for footage rights.

## Testing

```bash
# backend tests (from app/; install pytest first if needed: .venv/bin/pip install pytest httpx)
.venv/bin/python -m pytest backend/tests -q      # if/when backend/tests exists

# REPLAYD core tests
cd ../REPLAYD && python -m pytest tests -q

# frontend production build (must pass before deploying to Vercel)
cd ../app/frontend && npm install && npm run build
```

Manual smoke test (local or live): `GET /api/health` → sign up → upload a
short clip (<1 min first) → status reaches `ready` → candidates appear →
Export 9:16 downloads a vertical clip → add a campaign entry. On the live
deploy, also confirm health reports supabase auth + r2 storage, and that a
second account cannot see the first account's videos.

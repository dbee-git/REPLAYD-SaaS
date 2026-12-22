# REPLAYD SaaS — Deploy Checklist (free tiers only)

Total cost target: ₹0. Services: GitHub (repo) → Supabase (auth) →
Cloudflare R2 (storage) → Render (backend) → Vercel (frontend).

**How this splits:** account signups and pasting secret keys are clicks only
**dbee** can do (they're his accounts). Everything after the keys exist —
pushing code, wiring env values he pastes, verifying the live URLs — is
**Muse's** job. Work top to bottom; each step says who does it.

**Order dependency (the two-pass problem):** Vercel needs the Render URL
(`VITE_API_URL`), and Render needs the Vercel URL (`CORS_ORIGINS`). So Render
deploys first with a placeholder CORS value, Vercel deploys second, then the
Vercel URL goes back into Render and Render redeploys. Same for Supabase's
Auth Site URL. Steps 5–7 handle this — don't try to do it in one pass.

**Secrets rule:** keys get pasted into Render/Vercel dashboards (or to Muse
in chat for wiring) — never into code, never into a committed `.env`, never
into the frontend except the two `VITE_SUPABASE_*` public values.

Dashboard layouts change over time; menu names below are approximate. If a
label differs, look for the closest match or ask Muse.

---

## Step 1 — GitHub repo 🧑 dbee creates, 🤖 Muse pushes

The backend imports the REPLAYD core from the sibling `../REPLAYD` folder, so
the repo must contain **both** folders side by side:

```
<repo root>/
  app/        <- this SaaS app (backend/, frontend/, render.yaml, ...)
  REPLAYD/    <- the core (replayd/ package)
```

- [ ] 🧑 github.com → **+** (top right) → **New repository**
- [ ] 🧑 Name it (e.g. `replayd-saas`), choose **Private** (recommended) or
      Public, **do not** tick "Add a README" (empty repo), click
      **Create repository**
- [ ] 🧑 Give Muse access: github.com → profile picture → **Settings** →
      **Applications** → **Installed GitHub Apps** → the Muse app →
      **Configure** → under Repository access select **Only select
      repositories** → tick the new repo → **Save**.
      (Muse's GitHub app cannot create repositories itself — this step is
      why dbee creates it. If the app is already set to "All repositories",
      nothing to tick.)
- [ ] 🧑 Tell Muse the repo name/URL
- [ ] 🤖 Muse pushes `app/` + `REPLAYD/` (respecting `.gitignore` — no
      `.venv`, `node_modules`, `dist`, `.env`, databases, uploads) and
      confirms the pushed tree has both folders

## Step 2 — Supabase project (auth) 🧑 dbee

- [ ] 🧑 supabase.com → **Start your project** → sign in with GitHub
- [ ] 🧑 **New project**: name e.g. `replayd`, set a strong database
      password and save it in a password manager (the app doesn't need it,
      but losing it locks you out of the database later)
- [ ] 🧑 Region: pick the closest offered — **Mumbai (ap-south-1)** if
      listed, otherwise Singapore. Plan: **Free**. Click
      **Create new project** and wait ~1–2 min for provisioning
- [ ] 🧑 Copy these three values (Project Settings → **API**; on newer
      dashboards the keys may be under **API Keys**):
  - **Project URL** — `https://<project-ref>.supabase.co` → this is
    `SUPABASE_URL` (Render) and `VITE_SUPABASE_URL` (Vercel)
  - **anon / public key** → this is `VITE_SUPABASE_ANON_KEY` (Vercel).
    Public by design, safe in the browser
  - **JWT secret** (Project Settings → API → JWT settings; may be labelled
    legacy) → this is `SUPABASE_JWT_SECRET` (Render only, secret).
    *Alternative:* skip the secret and use the JWKS URL instead —
    `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` →
    `SUPABASE_JWKS_URL` (Render). Preferred for newer projects. One of the
    two is enough; Muse will say which the backend is wired for
- [ ] 🧑 Do **not** copy the `service_role` key anywhere — this app doesn't
      need it, and it must never reach the frontend
- [ ] 🧑 Authentication → **Providers** → **Email**: leave enabled. Decide
      **Confirm email**: ON = real users verify before login (safer, more
      friction); OFF = instant signup (easier testing). Either works; note
      your choice for Muse
- [ ] 🧑 Leave Authentication → **URL Configuration** for step 8 (needs the
      Vercel URL first)
- [ ] 🧑 Paste the copied values to Muse (or keep them ready to paste into
      Render/Vercel yourself in steps 5–6)

## Step 3 — Cloudflare R2 bucket + token (storage) 🧑 dbee

- [ ] 🧑 dash.cloudflare.com → sign up / log in (free account)
- [ ] 🧑 Left sidebar → **R2 Object Storage** → enable R2. Heads-up:
      Cloudflare generally asks for a payment method on file even for the
      free tier; usage inside the free limits (10 GB storage) bills $0.
      Set a billing alert if offered, for peace of mind
- [ ] 🧑 **Create bucket**: name e.g. `replayd-videos`, location automatic.
      Keep it **private** — do NOT enable public access / r2.dev subdomain.
      The name is `R2_BUCKET`
- [ ] 🧑 Note your **Account ID** (shown on the R2 overview page) → this is
      `R2_ACCOUNT_ID`. (Equivalent: `R2_ENDPOINT_URL` =
      `https://<account-id>.r2.cloudflarestorage.com` — one of the two)
- [ ] 🧑 **Manage R2 API Tokens** (R2 overview, top right) → **Create API
      token**:
  - Permissions: **Object Read & Write**
  - Scope: **apply to specific buckets only** → tick `replayd-videos`
  - Create, then copy **Access Key ID** → `R2_ACCESS_KEY_ID` and
    **Secret Access Key** → `R2_SECRET_ACCESS_KEY`.
    ⚠️ The secret is shown **once**. Save it immediately; if lost, delete
    the token and make a new one
- [ ] 🧑 Paste bucket name, account ID, access key ID, secret to Muse (or
      keep ready for step 5)

## Step 4 — Pre-deploy checks 🤖 Muse

- [ ] 🤖 Backend tests pass (`pytest`), frontend `npm run build` passes
- [ ] 🤖 `render.yaml` / `.gitignore` correct, no secrets in the repo,
      latest code pushed to the GitHub repo from step 1

## Step 5 — Render backend (first pass) 🧑 dbee creates, values pasted

- [ ] 🧑 render.com → sign up with GitHub (free, no card for free services)
- [ ] 🧑 **New** → **Blueprint** → connect the repo from step 1. If it asks
      for the blueprint path, it's `app/render.yaml`. Review: one web
      service `replayd-api`, plan **Free**, **no root directory** (setting
      one hides the sibling `REPLAYD/` core and crashes the import)
  - *Fallback if Blueprint misbehaves:* **New** → **Web Service** → connect
    repo → Root Directory **blank**, Runtime **Python 3**, Build Command
    `pip install -r app/backend/requirements.txt`, Start Command
    `cd app && uvicorn backend.main:app --host 0.0.0.0 --port $PORT`,
    plan **Free**
- [ ] 🧑 When prompted for env vars (Blueprint `sync: false` values), paste:

  | Variable | Value |
  |---|---|
  | `SUPABASE_URL` | from step 2 |
  | `SUPABASE_JWKS_URL` **or** `SUPABASE_JWT_SECRET` | from step 2 (one of them) |
  | `R2_BUCKET` | `replayd-videos` (or your bucket name) |
  | `R2_ACCOUNT_ID` **or** `R2_ENDPOINT_URL` | from step 3 (one of them) |
  | `R2_ACCESS_KEY_ID` | from step 3 |
  | `R2_SECRET_ACCESS_KEY` | from step 3 |
  | `CORS_ORIGINS` | placeholder for now: `http://localhost:5173` (fixed in step 8) |

  The non-secret defaults (`MAX_UPLOAD_MB=350`, `MAX_DURATION_SEC=1200`,
  `MAX_VIDEOS_PER_USER=5`, `MAX_TOTAL_MB_PER_USER=1024`,
  `RETENTION_HOURS=24`) come from `render.yaml`; adjust later under the
  service's **Environment** tab if wanted.
- [ ] 🧑 Click **Apply / Create** and wait for the first deploy (free tier
      builds are slow — several minutes is normal)
- [ ] 🧑 Copy the service URL: `https://replayd-api.onrender.com`
      (exact subdomain may differ) and give it to Muse
- [ ] 🤖 Muse verifies `GET <render-url>/api/health` → status ok, auth
      mode supabase, storage mode r2. First request after idle can take
      ~30–60 s (free-tier cold start) — that's expected, not broken
- [ ] 🤖 Muse checks ffmpeg/ffprobe actually work on Render (short test
      upload or logs). If missing on the native Python env: Muse switches
      the service to the Docker runtime (`python:3.12-slim` +
      `apt-get install -y ffmpeg`) and dbee approves the redeploy.
      apt-get does **not** work in Render's native build — no root

## Step 6 — Vercel frontend 🧑 dbee creates, values pasted

- [ ] 🧑 vercel.com → sign up with GitHub (Hobby/free plan)
- [ ] 🧑 **Add New** → **Project** → import the same GitHub repo
- [ ] 🧑 **Root Directory**: click Edit → select `app/frontend`.
      Framework preset should auto-detect **Vite** (build `npm run build`,
      output `dist`) — leave defaults
- [ ] 🧑 Expand **Environment Variables** and add:

  | Variable | Value |
  |---|---|
  | `VITE_API_URL` | Render URL from step 5, no trailing slash |
  | `VITE_SUPABASE_URL` | Supabase Project URL from step 2 |
  | `VITE_SUPABASE_ANON_KEY` | anon/public key from step 2 |

  (`VITE_*` values are baked in at build time — changing one later means
  redeploying. Only these three public values ever go in Vercel.)
- [ ] 🧑 Click **Deploy**, wait for the build, copy the production URL
      (`https://<project>.vercel.app`) and give it to Muse

## Step 7 — Second pass: close the loop 🧑 dbee pastes, 🤖 Muse verifies

- [ ] 🧑 Render → `replayd-api` → **Environment** → set `CORS_ORIGINS` to
      the Vercel URL (no trailing slash) → **Save** (triggers redeploy).
      To also allow local dev against the live backend:
      `https://<project>.vercel.app,http://localhost:5173`
- [ ] 🧑 Supabase → Authentication → **URL Configuration**:
      **Site URL** = Vercel URL; **Redirect URLs** add the Vercel URL and
      `http://localhost:5173` → Save
- [ ] 🤖 Muse waits for the Render redeploy, re-checks `/api/health`

## Step 8 — Live verification 🤖 Muse, 🧑 dbee spot-checks

- [ ] 🤖 Health: auth = supabase, storage = r2, caps as configured
- [ ] 🤖 On the live Vercel URL: sign up a test account → log in → upload a
      short test video → status reaches `ready` (proves ffmpeg + analysis)
      → candidates appear → Export 9:16 downloads a vertical clip (proves
      R2 round-trip) → campaign entry saves
- [ ] 🤖 Second test account cannot see the first account's videos/clips
- [ ] 🤖 Quota/retention behaviour sane (oversize upload rejected with a
      clear error, not a crash)
- [ ] 🧑 dbee opens the Vercel URL on his phone, signs up, tries one real
      clip. Note the first-load cold start (~30–60 s if the backend slept)
- [ ] 🤖 Muse reports: live URLs, modes confirmed, anything still shaky

## Known free-tier gotchas (don't get surprised)

- **Render sleeps** after ~15 min idle → first request ~30–60 s. Normal.
- **Render disk is ephemeral** → redeploys wipe the SQLite metadata DB
  (files in R2 survive, records may not). Don't redeploy casually once
  real users exist; Supabase Postgres for metadata is the post-MVP fix.
- **Supabase free project pauses** after ~1 week of inactivity → auth
  breaks until dbee clicks **Resume** in the Supabase dashboard. Check
  before sharing the link after a quiet week.
- **R2 free = 10 GB total for all users.** Quotas (5 videos / 1 GB per
  user) + 24 h retention keep it alive. Watch usage in the Cloudflare
  dashboard; a full bucket = failed uploads.
- **Vercel Hobby is non-commercial** per its terms. Fine for validation;
  charging creators means upgrading.
- **One analysis at a time, realistically.** Free Render CPU/RAM is tiny;
  a 20-min video takes minutes. Set creator expectations accordingly.

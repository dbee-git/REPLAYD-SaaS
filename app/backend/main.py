"""REPLAYD SaaS backend.

Wraps the existing REPLAYD core (../../REPLAYD/replayd) — detection and
9:16 rendering are reused, not reinvented.

Modes (env-driven, see .env.example):
- Auth: Supabase JWT verification when SUPABASE_URL + SUPABASE_JWT_SECRET
  (or JWKS) are set; local SQLite email/password sessions otherwise (dev).
- Storage: Cloudflare R2 when R2_* vars are set; local disk otherwise.
Free-tier hardening: per-user quotas, upload size/type validation,
retention auto-delete of uploads/clips.
"""
from __future__ import annotations

import hashlib
import os
import secrets
import sqlite3
import sys
import tempfile
import threading
import time
import uuid
from dataclasses import asdict
from pathlib import Path

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import BaseModel

APP_DIR = Path(__file__).resolve().parent.parent
REPLAYD_DIR = APP_DIR.parent / "REPLAYD"
sys.path.insert(0, str(REPLAYD_DIR))
sys.path.insert(0, str(APP_DIR))

from replayd.core import analyze_video  # noqa: E402
from replayd.export import render_clip  # noqa: E402

from backend import auth as auth_mod  # noqa: E402
from backend import storage as storage_mod  # noqa: E402

DATA_DIR = Path(os.environ.get("DATA_DIR", APP_DIR / "data"))
UPLOAD_DIR = DATA_DIR / "uploads"
CLIP_DIR = DATA_DIR / "clips"
DB_PATH = DATA_DIR / "saas.db"

ALLOWED_EXTENSIONS = {".mp4", ".mov", ".mkv", ".webm"}


def max_upload_bytes() -> int:
    return int(os.environ.get("MAX_UPLOAD_MB", "350")) * 1024 * 1024


def max_duration_sec() -> int:
    return int(os.environ.get("MAX_DURATION_SEC", "1200"))  # 20 min


def retention_hours() -> int:
    return int(os.environ.get("RETENTION_HOURS", "24"))


def max_videos_per_user() -> int:
    return int(os.environ.get("MAX_VIDEOS_PER_USER", "5"))


def max_total_bytes_per_user() -> int:
    return int(os.environ.get("MAX_TOTAL_MB_PER_USER", "1024")) * 1024 * 1024


def get_storage() -> storage_mod.Storage:
    return storage_mod.get_storage(DATA_DIR)


for d in (UPLOAD_DIR, CLIP_DIR):
    d.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="REPLAYD")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(","),
    allow_methods=["*"], allow_headers=["*"],
)


def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _add_column(c: sqlite3.Connection, table: str, column: str, decl: str) -> None:
    cols = {r["name"] for r in c.execute(f"PRAGMA table_info({table})")}
    if column not in cols:
        c.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")


def init_db() -> None:
    with db() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS users(
          id TEXT PRIMARY KEY, email TEXT UNIQUE, pw_hash TEXT, created REAL);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT);
        CREATE TABLE IF NOT EXISTS videos(
          id TEXT PRIMARY KEY, user_id TEXT, filename TEXT, path TEXT,
          status TEXT, duration REAL, error TEXT, created REAL);
        CREATE TABLE IF NOT EXISTS candidates(
          id TEXT PRIMARY KEY, video_id TEXT, timestamp REAL, start REAL,
          end REAL, audio_score REAL, visual_score REAL, fused_score REAL,
          evidence TEXT);
        CREATE TABLE IF NOT EXISTS clips(
          id TEXT PRIMARY KEY, user_id TEXT, video_id TEXT, candidate_id TEXT,
          path TEXT, layout TEXT, created REAL);
        CREATE TABLE IF NOT EXISTS campaigns(
          id TEXT PRIMARY KEY, user_id TEXT, title TEXT, brand TEXT,
          platform TEXT, clip_id TEXT, post_url TEXT, views INTEGER DEFAULT 0,
          status TEXT DEFAULT 'posted', created REAL);
        """)
        # production-wiring columns (idempotent migration for existing DBs)
        _add_column(c, "videos", "storage_key", "TEXT")
        _add_column(c, "videos", "size_bytes", "INTEGER DEFAULT 0")
        _add_column(c, "clips", "storage_key", "TEXT")
        _add_column(c, "clips", "size_bytes", "INTEGER DEFAULT 0")


init_db()


# ---- auth ------------------------------------------------------------------
class AuthIn(BaseModel):
    email: str
    password: str


def _hash(pw: str) -> str:
    # Local dev only. Production uses Supabase Auth (see backend/auth.py).
    return hashlib.sha256(("replayd::" + pw).encode()).hexdigest()


def _require_local_mode() -> None:
    if auth_mod.supabase_enabled():
        raise HTTPException(400, "Supabase Auth is enabled; sign in via Supabase")


@app.post("/api/auth/signup")
def signup(body: AuthIn):
    _require_local_mode()
    uid = uuid.uuid4().hex
    try:
        with db() as c:
            c.execute("INSERT INTO users VALUES (?,?,?,?)",
                      (uid, body.email.lower(), _hash(body.password), time.time()))
    except sqlite3.IntegrityError:
        raise HTTPException(409, "Email already registered")
    return _session(uid)


@app.post("/api/auth/login")
def login(body: AuthIn):
    _require_local_mode()
    with db() as c:
        row = c.execute("SELECT * FROM users WHERE email=? AND pw_hash=?",
                        (body.email.lower(), _hash(body.password))).fetchone()
    if not row:
        raise HTTPException(401, "Invalid credentials")
    return _session(row["id"])


def _session(uid: str) -> dict:
    token = secrets.token_urlsafe(32)
    with db() as c:
        c.execute("INSERT INTO sessions VALUES (?,?)", (token, uid))
    return {"token": token, "auth_mode": "local"}


def current_user(authorization: str = Header(default="")) -> str:
    token = authorization.removeprefix("Bearer ").strip()
    if auth_mod.supabase_enabled():
        try:
            claims = auth_mod.verify_supabase_jwt(token)
        except Exception:
            raise HTTPException(401, "Invalid or expired token")
        uid = str(claims["sub"])
        with db() as c:  # ensure a local row exists for FK-free bookkeeping
            c.execute("INSERT OR IGNORE INTO users VALUES (?,?,?,?)",
                      (uid, (claims.get("email") or f"{uid}@supabase").lower(),
                       "", time.time()))
        return uid
    with db() as c:
        row = c.execute("SELECT user_id FROM sessions WHERE token=?", (token,)).fetchone()
    if not row:
        raise HTTPException(401, "Login required")
    return row["user_id"]


# ---- health / usage ---------------------------------------------------------
@app.get("/api/health")
def health():
    return {"status": "ok",
            "storage": "r2" if storage_mod.r2_configured() else "local",
            "auth": "supabase" if auth_mod.supabase_enabled() else "local",
            "max_upload_mb": max_upload_bytes() // (1024 * 1024)}


def _usage(user: str) -> dict:
    with db() as c:
        v = c.execute("SELECT COUNT(*) n, COALESCE(SUM(size_bytes),0) b "
                      "FROM videos WHERE user_id=?", (user,)).fetchone()
        cl = c.execute("SELECT COUNT(*) n, COALESCE(SUM(size_bytes),0) b "
                       "FROM clips WHERE user_id=?", (user,)).fetchone()
    total = int(v["b"]) + int(cl["b"])
    return {"videos": int(v["n"]), "clips": int(cl["n"]), "total_bytes": total,
            "max_videos": max_videos_per_user(),
            "max_total_bytes": max_total_bytes_per_user()}


@app.get("/api/usage")
def usage(user: str = Depends(current_user)):
    return _usage(user)


# ---- videos: upload -> detect ----------------------------------------------
def _sniff_video(head: bytes, ext: str) -> bool:
    """Cheap magic-byte check so renamed non-videos are rejected early."""
    if ext in (".mp4", ".mov"):
        return len(head) >= 8 and head[4:8] == b"ftyp"
    if ext in (".mkv", ".webm"):
        return head[:4] == b"\x1a\x45\xdf\xa3"  # EBML header
    return False


@app.post("/api/videos")
async def upload(file: UploadFile = File(...), user: str = Depends(current_user)):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(415, "Upload an mp4/mov/mkv/webm video")
    if file.content_type and not (
        file.content_type.startswith("video/")
        or file.content_type == "application/octet-stream"
    ):
        raise HTTPException(415, "Upload an mp4/mov/mkv/webm video")

    usage_now = _usage(user)
    if usage_now["videos"] >= max_videos_per_user():
        raise HTTPException(
            429, f"Video quota reached ({max_videos_per_user()} stored). "
                 "Older uploads auto-delete after the retention window.")
    remaining_quota = max_total_bytes_per_user() - usage_now["total_bytes"]
    if remaining_quota <= 0:
        raise HTTPException(429, "Storage quota reached for this account")

    vid = uuid.uuid4().hex
    safe_name = Path(file.filename).name.replace("/", "_")
    key = f"uploads/{vid}_{safe_name}"
    dest = UPLOAD_DIR / f"{vid}_{safe_name}"
    size = 0
    head = b""
    try:
        with dest.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                if not head:
                    head = chunk[:16]
                    if not _sniff_video(head, ext):
                        raise HTTPException(415, "File does not look like a video")
                size += len(chunk)
                if size > max_upload_bytes():
                    raise HTTPException(
                        413, f"File exceeds {max_upload_bytes()//(1024*1024)}MB cap")
                if size > remaining_quota:
                    raise HTTPException(429, "Upload exceeds your storage quota")
                out.write(chunk)
    except HTTPException:
        dest.unlink(missing_ok=True)
        raise
    if size == 0:
        dest.unlink(missing_ok=True)
        raise HTTPException(400, "Empty file")

    store = get_storage()
    try:
        store.put_file(dest, key, file.content_type or "video/mp4")
    except Exception as exc:
        dest.unlink(missing_ok=True)
        raise HTTPException(502, f"Storage upload failed: {exc}")
    with db() as c:
        c.execute(
            "INSERT INTO videos(id,user_id,filename,path,status,duration,error,"
            "created,storage_key,size_bytes) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (vid, user, file.filename, str(dest), "processing", None, None,
             time.time(), key, size))
    threading.Thread(target=_analyze, args=(vid, dest), daemon=True).start()
    return {"id": vid, "status": "processing", "size_bytes": size}


def _analyze(vid: str, path: Path) -> None:
    try:
        result = analyze_video(path)
        if result["duration_sec"] > max_duration_sec():
            raise ValueError(f"Video longer than {max_duration_sec()//60} min cap")
        with db() as c:
            for cand in result["candidates"]:
                d = asdict(cand)
                c.execute("INSERT INTO candidates VALUES (?,?,?,?,?,?,?,?,?)",
                          (uuid.uuid4().hex, vid, d["timestamp"], d["start"], d["end"],
                           d["audio_score"], d["visual_score"], d["fused_score"],
                           d["evidence"]))
            c.execute("UPDATE videos SET status='ready', duration=? WHERE id=?",
                      (result["duration_sec"], vid))
    except Exception as exc:  # surfaced to user, not swallowed silently
        with db() as c:
            c.execute("UPDATE videos SET status='error', error=? WHERE id=?",
                      (str(exc), vid))
    finally:
        # In R2 mode the durable copy is in the bucket; local disk is scratch.
        if storage_mod.r2_configured():
            Path(path).unlink(missing_ok=True)


@app.get("/api/videos")
def list_videos(user: str = Depends(current_user)):
    with db() as c:
        rows = c.execute(
            "SELECT id,filename,status,duration,error,created,size_bytes "
            "FROM videos WHERE user_id=? ORDER BY created DESC", (user,)).fetchall()
    return [dict(r) for r in rows]


@app.get("/api/videos/{vid}/candidates")
def candidates(vid: str, user: str = Depends(current_user)):
    with db() as c:
        v = c.execute("SELECT * FROM videos WHERE id=? AND user_id=?",
                      (vid, user)).fetchone()
        if not v:
            raise HTTPException(404, "Video not found")
        rows = c.execute(
            "SELECT * FROM candidates WHERE video_id=? ORDER BY fused_score DESC",
            (vid,)).fetchall()
    return {"video": {k: v[k] for k in ("id", "filename", "status", "duration", "error")},
            "candidates": [dict(r) for r in rows]}


@app.get("/api/videos/{vid}/download")
def download_video(vid: str, user: str = Depends(current_user)):
    """Source preview/download for the owner (studio player)."""
    with db() as c:
        row = c.execute(
            "SELECT path,storage_key,filename FROM videos WHERE id=? AND user_id=?",
            (vid, user)).fetchone()
    if not row:
        raise HTTPException(404, "Video not found (may have been auto-deleted)")
    store = get_storage()
    url = store.download_url(row["storage_key"] or "", row["filename"] or "match.mp4")
    if url:
        return RedirectResponse(url, status_code=307)
    path = Path(row["path"])
    if not path.is_file():
        raise HTTPException(404, "Video not found (may have been auto-deleted)")
    return FileResponse(path, media_type="video/mp4",
                        filename=row["filename"] or "match.mp4")


# ---- clip export (9:16) -----------------------------------------------------
class ExportIn(BaseModel):
    candidate_id: str
    layout: str = "Portrait 9:16 — keep full frame"


ALLOWED_LAYOUTS = {
    "Portrait 9:16 \u2014 keep full frame",
    "Portrait 9:16 \u2014 center crop",
    "Original aspect ratio",
}
MAX_CLIP_SEC = 180


def _render_and_store(user: str, video_id: str, source_path: str,
                      source_key: str | None, start: float, end: float,
                      layout: str, candidate_id: str | None) -> dict:
    if layout not in ALLOWED_LAYOUTS:
        raise HTTPException(422, "Unknown export layout")
    if _usage(user)["total_bytes"] >= max_total_bytes_per_user():
        raise HTTPException(429, "Storage quota reached for this account")
    clip_id = uuid.uuid4().hex
    key = f"clips/{clip_id}.mp4"
    target = CLIP_DIR / f"{clip_id}.mp4"
    store = get_storage()
    source = Path(source_path)
    temp_source: Path | None = None
    try:
        if storage_mod.r2_configured() or not source.is_file():
            fd, tmp = tempfile.mkstemp(
                dir=UPLOAD_DIR, suffix=Path(source_key or "v.mp4").suffix)
            os.close(fd)
            temp_source = store.download_to(source_key, Path(tmp))
            source = temp_source
        render_clip(source, target, start, end, layout)
        size = target.stat().st_size
        store.put_file(target, key, "video/mp4")
    except HTTPException:
        raise
    except Exception as exc:
        target.unlink(missing_ok=True)
        raise HTTPException(500, f"Export failed: {exc}")
    finally:
        if temp_source is not None:
            temp_source.unlink(missing_ok=True)
        if storage_mod.r2_configured():
            target.unlink(missing_ok=True)
    with db() as c:
        c.execute(
            "INSERT INTO clips(id,user_id,video_id,candidate_id,path,layout,"
            "created,storage_key,size_bytes) VALUES (?,?,?,?,?,?,?,?,?)",
            (clip_id, user, video_id, candidate_id, str(target),
             layout, time.time(), key, size))
    return {"id": clip_id, "download": f"/api/clips/{clip_id}/download",
            "size_bytes": size, "start": start, "end": end, "layout": layout}


@app.post("/api/clips/export")
def export_clip(body: ExportIn, user: str = Depends(current_user)):
    with db() as c:
        cand = c.execute(
            "SELECT cand.*, v.path AS vpath, v.storage_key AS vkey "
            "FROM candidates cand JOIN videos v ON v.id=cand.video_id "
            "WHERE cand.id=? AND v.user_id=?",
            (body.candidate_id, user)).fetchone()
    if not cand:
        raise HTTPException(404, "Candidate not found")
    return _render_and_store(user, cand["video_id"], cand["vpath"], cand["vkey"],
                             cand["start"], cand["end"], body.layout,
                             body.candidate_id)


class ManualExportIn(BaseModel):
    video_id: str
    start: float
    end: float
    layout: str = "Portrait 9:16 \u2014 keep full frame"


@app.post("/api/clips/manual")
def export_manual_clip(body: ManualExportIn, user: str = Depends(current_user)):
    """Clip-editor export with creator-edited boundaries (manual trim)."""
    with db() as c:
        v = c.execute("SELECT * FROM videos WHERE id=? AND user_id=?",
                      (body.video_id, user)).fetchone()
    if not v:
        raise HTTPException(404, "Video not found")
    if v["status"] != "ready":
        raise HTTPException(409, "Video is still processing")
    if body.start < 0 or body.end <= body.start:
        raise HTTPException(422, "Clip must have 0 <= start < end")
    if body.end - body.start < 1.0:
        raise HTTPException(422, "Clip must be at least one second long")
    if body.end - body.start > MAX_CLIP_SEC:
        raise HTTPException(422, f"Clip must be at most {MAX_CLIP_SEC} seconds")
    if v["duration"] and body.end > float(v["duration"]) + 0.5:
        raise HTTPException(422, "Clip end is beyond the video duration")
    return _render_and_store(user, body.video_id, v["path"], v["storage_key"],
                             body.start, body.end, body.layout, None)


@app.get("/api/clips")
def list_clips(user: str = Depends(current_user)):
    with db() as c:
        rows = c.execute(
            "SELECT id,video_id,layout,created,size_bytes FROM clips "
            "WHERE user_id=? ORDER BY created DESC", (user,)).fetchall()
    return [dict(r) for r in rows]


@app.get("/api/clips/{clip_id}/download")
def download_clip(clip_id: str, user: str = Depends(current_user)):
    with db() as c:
        row = c.execute("SELECT path,storage_key FROM clips WHERE id=? AND user_id=?",
                        (clip_id, user)).fetchone()
    if not row:
        raise HTTPException(404, "Clip not found (may have been auto-deleted)")
    filename = f"replayd-{clip_id[:8]}.mp4"
    store = get_storage()
    url = store.download_url(row["storage_key"] or "", filename)
    if url:  # R2 mode: presigned URL, bytes never transit the API server
        return RedirectResponse(url, status_code=307)
    path = Path(row["path"])
    if not path.is_file():
        raise HTTPException(404, "Clip not found (may have been auto-deleted)")
    return FileResponse(path, media_type="video/mp4", filename=filename)


# ---- campaign tracking CRUD --------------------------------------------------
class CampaignIn(BaseModel):
    title: str
    brand: str = ""
    platform: str = "Instagram"
    clip_id: str | None = None
    post_url: str = ""
    views: int = 0
    status: str = "posted"


@app.get("/api/campaigns")
def list_campaigns(user: str = Depends(current_user)):
    with db() as c:
        rows = c.execute("SELECT * FROM campaigns WHERE user_id=? ORDER BY created DESC",
                         (user,)).fetchall()
    items = [dict(r) for r in rows]
    return {"campaigns": items,
            "stats": {"posts": len(items),
                      "total_views": sum(i["views"] for i in items)}}


@app.post("/api/campaigns")
def create_campaign(body: CampaignIn, user: str = Depends(current_user)):
    cid = uuid.uuid4().hex
    with db() as c:
        c.execute("INSERT INTO campaigns VALUES (?,?,?,?,?,?,?,?,?,?)",
                  (cid, user, body.title, body.brand, body.platform, body.clip_id,
                   body.post_url, body.views, body.status, time.time()))
    return {"id": cid}


@app.patch("/api/campaigns/{cid}")
def update_campaign(cid: str, body: CampaignIn, user: str = Depends(current_user)):
    with db() as c:
        cur = c.execute(
            "UPDATE campaigns SET title=?,brand=?,platform=?,post_url=?,views=?,status=? "
            "WHERE id=? AND user_id=?",
            (body.title, body.brand, body.platform, body.post_url, body.views,
             body.status, cid, user))
    if cur.rowcount == 0:
        raise HTTPException(404, "Campaign not found")
    return {"id": cid}


@app.delete("/api/campaigns/{cid}")
def delete_campaign(cid: str, user: str = Depends(current_user)):
    with db() as c:
        cur = c.execute("DELETE FROM campaigns WHERE id=? AND user_id=?", (cid, user))
    if cur.rowcount == 0:
        raise HTTPException(404, "Campaign not found")
    return {"deleted": cid}


# ---- retention: auto-delete old uploads/clips --------------------------------
def run_cleanup(now: float | None = None) -> dict:
    """Delete videos/clips older than the retention window.

    Removes storage objects (R2 or local) plus DB rows (candidates first),
    and sweeps orphaned storage objects with no DB row. Returns counts.
    """
    cutoff = (now or time.time()) - retention_hours() * 3600
    store = get_storage()
    removed_videos = removed_clips = removed_orphans = 0
    with db() as c:
        old_videos = c.execute(
            "SELECT id,storage_key,path FROM videos WHERE created<?", (cutoff,)).fetchall()
        old_clips = c.execute(
            "SELECT id,storage_key,path FROM clips WHERE created<?", (cutoff,)).fetchall()
        known_keys = {r["storage_key"] for r in
                      c.execute("SELECT storage_key FROM videos").fetchall()}
        known_keys |= {r["storage_key"] for r in
                       c.execute("SELECT storage_key FROM clips").fetchall()}
    for row in old_clips:
        if row["storage_key"]:
            store.delete(row["storage_key"])
        Path(row["path"]).unlink(missing_ok=True)
        removed_clips += 1
    for row in old_videos:
        if row["storage_key"]:
            store.delete(row["storage_key"])
        Path(row["path"]).unlink(missing_ok=True)
        removed_videos += 1
    with db() as c:
        for row in old_videos:
            c.execute("DELETE FROM candidates WHERE video_id=?", (row["id"],))
            c.execute("DELETE FROM videos WHERE id=?", (row["id"],))
        for row in old_clips:
            c.execute("DELETE FROM clips WHERE id=?", (row["id"],))
    for prefix in ("uploads", "clips"):
        for key in store.list_old(prefix, cutoff):
            if key not in known_keys:
                store.delete(key)
                removed_orphans += 1
    return {"removed_videos": removed_videos, "removed_clips": removed_clips,
            "removed_orphans": removed_orphans,
            "removed_files": removed_videos + removed_clips + removed_orphans,
            "retention_hours": retention_hours()}


@app.post("/api/admin/cleanup")
def cleanup(user: str = Depends(current_user)):
    return run_cleanup()

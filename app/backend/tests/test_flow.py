import time
import uuid

import pytest

from backend import main
from conftest import make_video


def _upload(client, headers, path, name="match.mp4"):
    with open(path, "rb") as f:
        return client.post("/api/videos", headers=headers,
                           files={"file": (name, f, "video/mp4")})


def _wait_ready(client, headers, vid, timeout=120):
    deadline = time.time() + timeout
    while time.time() < deadline:
        rows = client.get("/api/videos", headers=headers).json()
        row = next(r for r in rows if r["id"] == vid)
        if row["status"] in ("ready", "error"):
            return row
        time.sleep(0.5)
    raise AssertionError("video never finished processing")


@pytest.fixture(scope="module")
def synthetic(tmp_path_factory):
    return make_video(tmp_path_factory.mktemp("vid") / "match.mp4")


def test_upload_candidates_export_flow(client, auth_headers, synthetic):
    r = _upload(client, auth_headers, synthetic)
    assert r.status_code == 200, r.text
    vid = r.json()["id"]
    row = _wait_ready(client, auth_headers, vid)
    assert row["status"] == "ready", row
    assert row["size_bytes"] > 0

    body = client.get(f"/api/videos/{vid}/candidates",
                      headers=auth_headers).json()
    cands = body["candidates"]
    if not cands:  # detection threshold: seed one candidate to test export
        cid = uuid.uuid4().hex
        with main.db() as c:
            c.execute("INSERT INTO candidates VALUES (?,?,?,?,?,?,?,?,?)",
                      (cid, vid, 8.0, 5.0, 11.0, 0.9, 0.5, 0.8, "test seed"))
        cands = [{"id": cid}]
    r = client.post("/api/clips/export", headers=auth_headers,
                    json={"candidate_id": cands[0]["id"]})
    assert r.status_code == 200, r.text
    clip = r.json()
    assert clip["size_bytes"] > 0
    dl = client.get(clip["download"], headers=auth_headers)
    assert dl.status_code == 200
    assert dl.headers["content-type"].startswith("video/mp4")
    assert len(dl.content) > 1000
    # other users cannot see it
    other = client.post("/api/auth/signup", json={
        "email": f"other-{uuid.uuid4().hex[:8]}@example.com",
        "password": "pw123456"}).json()
    r = client.get(clip["download"],
                   headers={"Authorization": f"Bearer {other['token']}"})
    assert r.status_code == 404


def test_upload_validation(client, auth_headers, synthetic, tmp_path):
    # wrong extension
    r = client.post("/api/videos", headers=auth_headers,
                    files={"file": ("notes.txt", b"hello", "text/plain")})
    assert r.status_code == 415
    # renamed non-video with video extension (magic-byte check)
    fake = tmp_path / "fake.mp4"
    fake.write_bytes(b"this is not a video at all........")
    r = _upload(client, auth_headers, fake, "fake.mp4")
    assert r.status_code == 415
    # empty file
    r = client.post("/api/videos", headers=auth_headers,
                    files={"file": ("empty.mp4", b"", "video/mp4")})
    assert r.status_code in (400, 415)


def test_video_count_quota(client, auth_headers, synthetic, monkeypatch):
    monkeypatch.setenv("MAX_VIDEOS_PER_USER", "1")
    r = _upload(client, auth_headers, synthetic)
    assert r.status_code == 200, r.text
    r = _upload(client, auth_headers, synthetic)
    assert r.status_code == 429
    usage = client.get("/api/usage", headers=auth_headers).json()
    assert usage["videos"] == 1 and usage["max_videos"] == 1


def test_total_size_quota(client, auth_headers, synthetic, monkeypatch):
    monkeypatch.setenv("MAX_TOTAL_MB_PER_USER", "0")
    r = _upload(client, auth_headers, synthetic)
    assert r.status_code == 429


def test_cleanup_removes_old_video_and_rows(client, auth_headers, synthetic):
    r = _upload(client, auth_headers, synthetic)
    vid = r.json()["id"]
    _wait_ready(client, auth_headers, vid)
    with main.db() as c:  # backdate beyond retention
        c.execute("UPDATE videos SET created=? WHERE id=?",
                  (time.time() - 48 * 3600, vid))
    result = client.post("/api/admin/cleanup", headers=auth_headers).json()
    assert result["removed_videos"] >= 1
    rows = client.get("/api/videos", headers=auth_headers).json()
    assert all(row["id"] != vid for row in rows)

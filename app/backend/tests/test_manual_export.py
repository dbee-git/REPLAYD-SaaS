import time
import uuid

import pytest

from conftest import make_video


@pytest.fixture(scope="module")
def synthetic(tmp_path_factory):
    return make_video(tmp_path_factory.mktemp("vid") / "match.mp4")


def _upload_ready(client, headers, path):
    with open(path, "rb") as f:
        r = client.post("/api/videos", headers=headers,
                        files={"file": ("match.mp4", f, "video/mp4")})
    assert r.status_code == 200, r.text
    vid = r.json()["id"]
    deadline = time.time() + 120
    while time.time() < deadline:
        row = next(v for v in client.get("/api/videos", headers=headers).json()
                   if v["id"] == vid)
        if row["status"] in ("ready", "error"):
            assert row["status"] == "ready", row
            return vid, row
        time.sleep(0.5)
    raise AssertionError("video never finished processing")


def test_manual_export_and_video_preview(client, auth_headers, synthetic):
    vid, row = _upload_ready(client, auth_headers, synthetic)

    # studio source preview for the owner
    prev = client.get(f"/api/videos/{vid}/download", headers=auth_headers)
    assert prev.status_code == 200
    assert prev.headers["content-type"].startswith("video/mp4")
    assert len(prev.content) > 1000

    # manual trim with edited boundaries + center-crop layout
    r = client.post("/api/clips/manual", headers=auth_headers, json={
        "video_id": vid, "start": 4.0, "end": 9.0,
        "layout": "Portrait 9:16 \u2014 center crop"})
    assert r.status_code == 200, r.text
    clip = r.json()
    assert clip["size_bytes"] > 0
    assert clip["start"] == 4.0 and clip["end"] == 9.0
    dl = client.get(clip["download"], headers=auth_headers)
    assert dl.status_code == 200
    assert dl.headers["content-type"].startswith("video/mp4")
    assert len(dl.content) > 1000
    # shows up in the library list
    clips = client.get("/api/clips", headers=auth_headers).json()
    assert any(c["id"] == clip["id"] for c in clips)


def test_manual_export_validation(client, auth_headers, synthetic):
    vid, row = _upload_ready(client, auth_headers, synthetic)
    duration = row["duration"] or 14
    bad = [
        {"video_id": vid, "start": 5, "end": 5},                    # empty
        {"video_id": vid, "start": -1, "end": 5},                   # negative
        {"video_id": vid, "start": 5, "end": 5.5},                  # < 1s
        {"video_id": vid, "start": 0, "end": duration + 60},        # past end
        {"video_id": vid, "start": 1, "end": 6, "layout": "Square"},  # layout
    ]
    for body in bad:
        r = client.post("/api/clips/manual", headers=auth_headers, json=body)
        assert r.status_code == 422, (body, r.text)


def test_manual_export_ownership(client, auth_headers, synthetic):
    vid, _ = _upload_ready(client, auth_headers, synthetic)
    other = client.post("/api/auth/signup", json={
        "email": f"other-{uuid.uuid4().hex[:8]}@example.com",
        "password": "pw123456"}).json()
    headers = {"Authorization": f"Bearer {other['token']}"}
    r = client.post("/api/clips/manual", headers=headers,
                    json={"video_id": vid, "start": 1, "end": 6})
    assert r.status_code == 404
    r = client.get(f"/api/videos/{vid}/download", headers=headers)
    assert r.status_code == 404

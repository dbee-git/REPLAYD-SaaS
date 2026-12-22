import os
import sys
import tempfile
from pathlib import Path

# Isolate all state before importing the app.
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="replayd_test_")
for var in ("SUPABASE_URL", "SUPABASE_JWT_SECRET", "SUPABASE_JWKS_URL",
            "R2_BUCKET", "R2_ACCOUNT_ID", "R2_ENDPOINT_URL",
            "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
    os.environ.pop(var, None)

APP_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(APP_DIR))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from backend import main  # noqa: E402


@pytest.fixture()
def client():
    return TestClient(main.app)


@pytest.fixture()
def auth_headers(client):
    import uuid
    email = f"user-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/signup", json={"email": email, "password": "pw123456"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def make_video(path: Path, seconds: int = 14) -> Path:
    """Synthetic match-like video: test pattern + crowd-noise surge 6-10s."""
    import subprocess
    subprocess.run([
        "ffmpeg", "-y", "-f", "lavfi",
        "-i", f"testsrc=duration={seconds}:size=640x360:rate=15",
        "-f", "lavfi",
        "-i", f"anoisesrc=duration={seconds}:color=pink:amplitude=0.05",
        "-f", "lavfi",
        "-i", "anoisesrc=duration=4:color=white:amplitude=0.9",
        "-filter_complex",
        "[1:a]volume=0.05[quiet];[2:a]adelay=6000|6000,volume=0.9[loud];"
        "[quiet][loud]amix=inputs=2:duration=first[a]",
        "-map", "0:v", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-shortest", str(path),
    ], check=True, capture_output=True)
    return path

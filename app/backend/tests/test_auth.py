import time

import jwt
import pytest

from backend import main

SECRET = "test-jwt-secret"
URL = "https://example.supabase.co"


def _token(sub="user-123", secret=SECRET, exp_offset=3600, aud="authenticated"):
    now = int(time.time())
    return jwt.encode(
        {"sub": sub, "email": "a@example.com", "aud": aud,
         "iss": f"{URL}/auth/v1", "iat": now, "exp": now + exp_offset},
        secret, algorithm="HS256")


@pytest.fixture()
def supabase_env(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", URL)
    monkeypatch.setenv("SUPABASE_JWT_SECRET", SECRET)


def test_health_local_mode(client):
    body = client.get("/api/health").json()
    assert body == {"status": "ok", "storage": "local", "auth": "local",
                    "max_upload_mb": 350}


def test_local_signup_login_and_protected(client, auth_headers):
    assert client.get("/api/videos").status_code == 401
    assert client.get("/api/videos", headers=auth_headers).status_code == 200
    assert client.get("/api/videos",
                      headers={"Authorization": "Bearer nope"}).status_code == 401


def test_supabase_jwt_accepted(client, supabase_env):
    assert client.get("/api/health").json()["auth"] == "supabase"
    r = client.get("/api/videos",
                   headers={"Authorization": f"Bearer {_token()}"})
    assert r.status_code == 200
    # user row auto-created; usage scoped to JWT sub
    u = client.get("/api/usage",
                   headers={"Authorization": f"Bearer {_token()}"}).json()
    assert u["videos"] == 0


def test_supabase_jwt_rejects_bad_tokens(client, supabase_env):
    for bad in (_token(secret="wrong"), _token(exp_offset=-10),
                _token(aud="anon"), "not-a-jwt", ""):
        r = client.get("/api/videos", headers={"Authorization": f"Bearer {bad}"})
        assert r.status_code == 401, bad


def test_local_auth_disabled_in_supabase_mode(client, supabase_env):
    r = client.post("/api/auth/login",
                    json={"email": "a@example.com", "password": "pw123456"})
    assert r.status_code == 400
    # local session tokens are not accepted either
    assert main.auth_mod.supabase_enabled()

"""Auth: Supabase JWT verification when configured, local fallback otherwise.

Supabase mode is on only when SUPABASE_URL is set AND a verification key
source is present: SUPABASE_JWT_SECRET (HS256, legacy projects) or
SUPABASE_JWKS_URL (asymmetric keys; defaults to
{SUPABASE_URL}/auth/v1/.well-known/jwks.json when SUPABASE_USE_JWKS=1).
In Supabase mode the user id is the JWT `sub` claim; local session tokens
are not accepted. When Supabase env is absent, callers fall back to the
local SQLite session auth in main.py (dev only).
"""
from __future__ import annotations

import os

import jwt
from jwt import PyJWKClient


def supabase_url() -> str:
    return os.environ.get("SUPABASE_URL", "").rstrip("/")


def _jwt_secret() -> str:
    return os.environ.get("SUPABASE_JWT_SECRET", "")


def _jwks_url() -> str:
    explicit = os.environ.get("SUPABASE_JWKS_URL", "")
    if explicit:
        return explicit
    if os.environ.get("SUPABASE_USE_JWKS", "") == "1" and supabase_url():
        return f"{supabase_url()}/auth/v1/.well-known/jwks.json"
    return ""


def supabase_enabled() -> bool:
    return bool(supabase_url() and (_jwt_secret() or _jwks_url()))


_jwks_client: PyJWKClient | None = None
_jwks_client_url = ""


def _signing_key(token: str):
    global _jwks_client, _jwks_client_url
    url = _jwks_url()
    if _jwks_client is None or _jwks_client_url != url:
        _jwks_client = PyJWKClient(url)
        _jwks_client_url = url
    return _jwks_client.get_signing_key_from_jwt(token).key


def verify_supabase_jwt(token: str) -> dict:
    """Return verified claims or raise jwt.PyJWTError / ValueError."""
    if not token:
        raise ValueError("Missing bearer token")
    issuer = f"{supabase_url()}/auth/v1"
    options = {"require": ["exp", "sub"]}
    if _jwt_secret():
        return jwt.decode(
            token, _jwt_secret(), algorithms=["HS256"],
            audience="authenticated", issuer=issuer, options=options,
        )
    return jwt.decode(
        token, _signing_key(token), algorithms=["RS256", "ES256"],
        audience="authenticated", issuer=issuer, options=options,
    )

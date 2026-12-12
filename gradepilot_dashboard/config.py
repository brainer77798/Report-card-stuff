"""Settings for the dashboard, read from Streamlit secrets or environment variables.

The dashboard uses the same two public values as the web app: the project URL and the publishable key. It refuses
to start with a secret key, because a browser-facing app must never hold one.
"""

from __future__ import annotations

import base64
import json
from collections.abc import Mapping
from dataclasses import dataclass
from urllib.parse import urlparse

URL_NAME = "NEXT_PUBLIC_SUPABASE_URL"
KEY_NAME = "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"

LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1"})


class ConfigError(RuntimeError):
    """The dashboard is missing a setting, or was given one it must not use."""


@dataclass(frozen=True)
class Config:
    url: str
    publishable_key: str


def _jwt_role(token: str) -> str | None:
    """Return the `role` claim of a JWT-shaped key, or None when the value is not a JWT."""
    parts = token.split(".")
    if len(parts) != 3:
        return None
    payload = parts[1] + "=" * (-len(parts[1]) % 4)
    try:
        claims = json.loads(base64.urlsafe_b64decode(payload.encode("ascii")))
    except ValueError:
        return None
    role = claims.get("role") if isinstance(claims, dict) else None
    return role if isinstance(role, str) else None


def is_secret_key(key: str) -> bool:
    """True for keys that bypass row-level security: secret keys and legacy service_role JWTs."""
    return key.startswith("sb_secret_") or _jwt_role(key) == "service_role"


def _check_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme == "https" and parsed.hostname:
        return
    if parsed.scheme == "http" and parsed.hostname in LOCAL_HOSTS:
        return
    raise ConfigError(
        f"{URL_NAME} must be an https:// address (http:// is allowed only for localhost)."
    )


def load_config(values: Mapping[str, str]) -> Config:
    """Validate the two public settings. Raises ConfigError with a message the user can act on."""
    url = (values.get(URL_NAME) or "").strip().rstrip("/")
    key = (values.get(KEY_NAME) or "").strip()
    if not url or not key:
        raise ConfigError(
            f"Set {URL_NAME} and {KEY_NAME} in Streamlit secrets or as environment variables."
        )
    _check_url(url)
    if is_secret_key(key):
        raise ConfigError(
            f"{KEY_NAME} holds a secret key. Use the publishable key only: a secret key bypasses "
            "row-level security and must never reach a browser-facing app."
        )
    return Config(url=url, publishable_key=key)

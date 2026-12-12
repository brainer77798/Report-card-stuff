import base64
import json

import pytest

from gradepilot_dashboard.config import KEY_NAME, URL_NAME, ConfigError, is_secret_key, load_config

VALID_KEY = "sb_publishable_example"


def _jwt(claims: dict) -> str:
    def encode(part: bytes) -> str:
        return base64.urlsafe_b64encode(part).rstrip(b"=").decode("ascii")

    header = encode(b'{"alg":"HS256","typ":"JWT"}')
    return ".".join([header, encode(json.dumps(claims).encode("utf-8")), "signature"])


def test_loads_and_strips_trailing_slash():
    config = load_config({URL_NAME: "https://example.supabase.co/", KEY_NAME: VALID_KEY})
    assert config.url == "https://example.supabase.co"
    assert config.publishable_key == VALID_KEY


@pytest.mark.parametrize(
    "values",
    [
        {},
        {URL_NAME: "https://example.supabase.co"},
        {KEY_NAME: VALID_KEY},
        {URL_NAME: "  ", KEY_NAME: VALID_KEY},
    ],
)
def test_requires_both_settings(values):
    with pytest.raises(ConfigError, match="Set NEXT_PUBLIC_SUPABASE_URL"):
        load_config(values)


def test_refuses_a_new_secret_key():
    with pytest.raises(ConfigError, match="secret key"):
        load_config({URL_NAME: "https://example.supabase.co", KEY_NAME: "sb_secret_do_not_use"})


def test_refuses_a_legacy_service_role_key():
    key = _jwt({"role": "service_role", "iss": "supabase"})
    with pytest.raises(ConfigError, match="secret key"):
        load_config({URL_NAME: "https://example.supabase.co", KEY_NAME: key})


def test_accepts_an_anon_style_jwt():
    key = _jwt({"role": "anon", "iss": "supabase"})
    assert load_config({URL_NAME: "https://example.supabase.co", KEY_NAME: key}).publishable_key == key


def test_is_secret_key_ignores_values_that_are_not_jwts():
    assert is_secret_key("not.a.jwt.at.all") is False
    assert is_secret_key("a.b.c") is False
    assert is_secret_key(VALID_KEY) is False


def test_refuses_plain_http_for_a_remote_host():
    with pytest.raises(ConfigError, match="https"):
        load_config({URL_NAME: "http://example.supabase.co", KEY_NAME: VALID_KEY})


def test_allows_http_for_localhost_development():
    config = load_config({URL_NAME: "http://127.0.0.1:54321", KEY_NAME: VALID_KEY})
    assert config.url == "http://127.0.0.1:54321"


def test_refuses_a_lookalike_localhost_host():
    with pytest.raises(ConfigError, match="https"):
        load_config({URL_NAME: "http://localhost.attacker.example", KEY_NAME: VALID_KEY})

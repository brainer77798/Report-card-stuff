import base64
import json

import pytest

from gradepilot_dashboard.config import (
    KEY_NAME,
    SITE_URL_NAME,
    URL_NAME,
    ConfigError,
    is_secret_key,
    load_config,
    public_settings_from_env_file,
    site_url,
)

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


def test_reads_only_the_two_public_settings_from_an_env_file(tmp_path):
    env = tmp_path / ".env.local"
    env.write_text(
        "# comment\n"
        f"{URL_NAME}=https://example.supabase.co\n"
        f'{KEY_NAME}="{VALID_KEY}"\n'
        "SUPABASE_SECRET_KEY=sb_secret_do_not_use\n"
        "RESEND_API_KEY=re_should_not_be_read\n",
        encoding="utf-8",
    )
    assert public_settings_from_env_file(env) == {URL_NAME: "https://example.supabase.co", KEY_NAME: VALID_KEY}


def test_empty_values_in_an_env_file_count_as_missing(tmp_path):
    env = tmp_path / ".env.local"
    env.write_text(f"{URL_NAME}=\n{KEY_NAME}=\n", encoding="utf-8")
    assert public_settings_from_env_file(env) == {}


def test_a_missing_env_file_gives_no_settings(tmp_path):
    assert public_settings_from_env_file(tmp_path / "absent.env") == {}


def test_the_env_file_supplies_the_web_app_address(tmp_path):
    env = tmp_path / ".env.local"
    env.write_text(f"{SITE_URL_NAME}=https://gradepilot.example/\n", encoding="utf-8")
    assert public_settings_from_env_file(env) == {SITE_URL_NAME: "https://gradepilot.example/"}


def test_site_url_defaults_to_the_local_web_app():
    assert site_url({}) == "http://localhost:3000"


def test_site_url_strips_a_trailing_slash():
    assert site_url({SITE_URL_NAME: "https://gradepilot.example/"}) == "https://gradepilot.example"


def test_site_url_falls_back_when_the_value_is_not_a_web_address():
    assert site_url({SITE_URL_NAME: "javascript:alert(1)"}) == "http://localhost:3000"

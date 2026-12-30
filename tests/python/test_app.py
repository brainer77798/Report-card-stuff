"""Runs the Streamlit script with Streamlit's own test harness. Nothing here contacts Supabase."""

from pathlib import Path
from types import SimpleNamespace

import pytest
from streamlit.testing.v1 import AppTest

from gradepilot_dashboard import config as dashboard_config
from gradepilot_dashboard import data
from gradepilot_dashboard.config import KEY_NAME, SITE_URL_NAME, URL_NAME

APP = Path(__file__).resolve().parents[2] / "streamlit_app.py"


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch, tmp_path):
    monkeypatch.delenv(URL_NAME, raising=False)
    monkeypatch.delenv(KEY_NAME, raising=False)
    monkeypatch.delenv(SITE_URL_NAME, raising=False)
    # Keep the developer's real .env.local out of these tests.
    monkeypatch.setattr(dashboard_config, "REPO_ENV_FILE", tmp_path / "no-such.env")


def _errors(app):
    return [element.value for element in app.error]


class _Query:
    """Chainable stand-in for a PostgREST query. Filters are ignored; the given rows come back as they are."""

    def __init__(self, rows):
        self._rows = rows

    def __getattr__(self, _name):
        return lambda *_args, **_kwargs: self

    def execute(self):
        return SimpleNamespace(data=self._rows)


class _FakeSupabase:
    def __init__(self, tables, rpcs):
        self._tables = tables
        self._rpcs = rpcs

    def table(self, name):
        return _Query(self._tables.get(name, []))

    def rpc(self, name, _params):
        return _Query(self._rpcs.get(name, []))


def _signed_in_app(monkeypatch, tables, rpcs=None):
    """Starts the app already signed in, with fake data in place of Supabase. No network is used."""
    monkeypatch.setenv(URL_NAME, "https://example.supabase.co")
    monkeypatch.setenv(KEY_NAME, "sb_publishable_example")
    app = AppTest.from_file(str(APP), default_timeout=60)
    app.session_state["client"] = _FakeSupabase(tables, rpcs or {})
    app.session_state["session"] = data.Session(user_id="user-1", email="teacher@example.org")
    return app


TERM = {
    "id": "t1",
    "name": "Autumn",
    "starts_on": "2026-09-01",
    "ends_on": "2026-12-20",
    "is_current": True,
}


def test_app_explains_missing_configuration_instead_of_crashing():
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    assert not app.exception
    assert any("Set NEXT_PUBLIC_SUPABASE_URL" in message for message in _errors(app))


def test_app_reads_the_public_settings_from_env_local(monkeypatch, tmp_path):
    env = tmp_path / ".env.local"
    env.write_text(f"{URL_NAME}=https://example.supabase.co\n{KEY_NAME}=sb_publishable_example\n", encoding="utf-8")
    monkeypatch.setattr(dashboard_config, "REPO_ENV_FILE", env)
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    assert not app.exception
    assert _errors(app) == []
    assert len(app.text_input) == 2


def test_app_refuses_a_secret_key_from_the_environment(monkeypatch):
    monkeypatch.setenv(URL_NAME, "https://example.supabase.co")
    monkeypatch.setenv(KEY_NAME, "sb_secret_should_never_be_used")
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    assert not app.exception
    assert any("secret key" in message for message in _errors(app))
    assert len(app.text_input) == 0


def test_app_shows_the_sign_in_form_when_configured(monkeypatch):
    monkeypatch.setenv(URL_NAME, "https://example.supabase.co")
    monkeypatch.setenv(KEY_NAME, "sb_publishable_example")
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    assert not app.exception
    assert _errors(app) == []
    assert len(app.text_input) == 2
    assert [button.label for button in app.button] == ["Sign in"]


def test_sign_in_page_links_to_create_account_and_forgot_password(monkeypatch):
    monkeypatch.setenv(URL_NAME, "https://example.supabase.co")
    monkeypatch.setenv(KEY_NAME, "sb_publishable_example")
    monkeypatch.setenv(SITE_URL_NAME, "https://gradepilot.example")
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    assert not app.exception
    links = {element.proto.label: element.proto.url for element in app.get("link_button")}
    assert links == {
        "Create an account": "https://gradepilot.example/signup",
        "Forgot password?": "https://gradepilot.example/forgot-password",
    }


def _configured(monkeypatch):
    monkeypatch.setenv(URL_NAME, "https://example.supabase.co")
    monkeypatch.setenv(KEY_NAME, "sb_publishable_example")


def _must_not_be_called(*_args, **_kwargs):
    raise AssertionError("Supabase must not be contacted before both fields are filled in")


def _submit_sign_in(app, email, password):
    app.text_input[0].input(email)
    app.text_input[1].input(password)
    return app.button[0].click().run()


def test_sign_in_asks_for_both_fields_before_contacting_supabase(monkeypatch):
    _configured(monkeypatch)
    monkeypatch.setattr(data, "make_client", _must_not_be_called)
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    app.button[0].click().run()
    assert not app.exception
    assert _errors(app) == ["Enter your email address and password."]


def test_a_refused_sign_in_shows_the_generic_message(monkeypatch):
    _configured(monkeypatch)
    monkeypatch.setattr(data, "make_client", lambda config: object())

    def refuse(client, email, password):
        raise data.SignInError("Sign-in failed. Check your email and password, or try again later.")

    monkeypatch.setattr(data, "sign_in", refuse)
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    app = _submit_sign_in(app, "teacher@example.org", "wrong-test-value")
    assert not app.exception
    assert _errors(app) == ["Sign-in failed. Check your email and password, or try again later."]
    assert "session" not in app.session_state


def test_a_network_failure_during_sign_in_shows_a_readable_message(monkeypatch):
    _configured(monkeypatch)
    monkeypatch.setattr(data, "make_client", lambda config: object())

    def unreachable(client, email, password):
        raise OSError("connection refused")

    monkeypatch.setattr(data, "sign_in", unreachable)
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    app = _submit_sign_in(app, "teacher@example.org", "wrong-test-value")
    assert not app.exception
    assert _errors(app) == ["The dashboard could not reach Supabase. Check the project URL and try again."]


def test_a_successful_sign_in_opens_the_dashboard_and_sign_out_returns_to_the_form(monkeypatch):
    _configured(monkeypatch)
    fake = _FakeSupabase({"school_memberships": []}, {})
    monkeypatch.setattr(data, "make_client", lambda config: fake)
    monkeypatch.setattr(
        data, "sign_in", lambda client, email, password: data.Session(user_id="user-1", email=email)
    )
    app = AppTest.from_file(str(APP), default_timeout=30).run()
    app = _submit_sign_in(app, "teacher@example.org", "wrong-test-value")
    assert not app.exception
    assert _errors(app) == []
    assert app.session_state["session"].email == "teacher@example.org"
    assert [element.value for element in app.info] == ["You do not belong to a school yet. Accept an invitation in the GradePilot web app first."]
    assert app.get("link_button") == []

    app.sidebar.button[0].click().run()
    assert not app.exception
    assert "session" not in app.session_state
    assert len(app.text_input) == 2


def test_staff_dashboard_renders_and_filters_by_class(monkeypatch):
    tables = {
        "school_memberships": [{"school_id": "s1", "role": "teacher", "schools": {"name": "Riverside"}}],
        "academic_terms": [TERM],
        "classes": [{"id": "c1", "name": "7A"}],
    }
    rpcs = {
        "analytics_subject_averages": [
            {
                "class_subject_id": "cs1",
                "class_id": "c1",
                "class_name": "7A",
                "subject_id": "sub1",
                "subject_name": "Maths",
                "avg_percent": 81.25,
                "graded_results": 12,
            }
        ],
        "analytics_grade_distribution": [{"bucket": "80–89", "results": 5}],
        "analytics_assignment_stats": [
            {
                "assignment_id": "a1",
                "title": "Essay",
                "due_at": "2026-12-14T23:59:00+00:00",
                "avg_percent": 77.0,
                "graded": 10,
                "missing": 2,
                "enrolled": 12,
            }
        ],
        "analytics_attendance_by_week": [
            {"week_start": "2026-12-07", "present": 10, "absent": 1, "late": 1, "excused": 0}
        ],
    }
    app = _signed_in_app(monkeypatch, tables, rpcs).run()
    assert not app.exception
    assert _errors(app) == []
    # Subject averages and assignments are tables; attendance waits for a class to be chosen.
    assert len(app.dataframe) == 2

    # selectboxes in order: school, term, class, then the subject picker for assignments
    app.selectbox[2].set_value("c1").run()
    assert not app.exception
    assert len(app.dataframe) == 3


def test_student_dashboard_shows_published_grades(monkeypatch):
    tables = {
        "school_memberships": [{"school_id": "s1", "role": "student", "schools": {"name": "Riverside"}}],
        "academic_terms": [TERM],
        "term_grades": [
            {
                "percentage": 87.34,
                "letter": "B+",
                "gpa_points": 3.33,
                "term_id": "t1",
                "class_subjects": {"subjects": {"name": "Science"}},
            }
        ],
    }
    app = _signed_in_app(monkeypatch, tables).run()
    assert not app.exception
    assert _errors(app) == []
    assert len(app.dataframe) == 1

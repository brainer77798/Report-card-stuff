"""Query and sign-in logic, tested against a fake client. No network is used."""

from datetime import date
from types import SimpleNamespace

import pytest

from gradepilot_dashboard import data


class FakeQuery:
    def __init__(self, rows):
        self._rows = rows
        self.calls = []

    def select(self, columns):
        self.calls.append(("select", columns))
        return self

    def eq(self, column, value):
        self.calls.append(("eq", column, value))
        return self

    def order(self, column, desc=False):
        self.calls.append(("order", column, desc))
        return self

    def execute(self):
        return SimpleNamespace(data=self._rows)


class FakeRpc:
    def __init__(self, rows):
        self._rows = rows

    def execute(self):
        return SimpleNamespace(data=self._rows)


class FakeClient:
    def __init__(self, rows=None, rpc_rows=None, auth=None):
        self.rows = rows or []
        self.rpc_rows = rpc_rows or []
        self.tables = {}
        self.rpc_calls = []
        self.auth = auth or FakeAuth()

    def table(self, name):
        query = FakeQuery(self.rows)
        self.tables[name] = query
        return query

    def rpc(self, name, params):
        self.rpc_calls.append((name, params))
        return FakeRpc(self.rpc_rows)


class FakeAuth:
    def __init__(self, user=None, session=None, error=None):
        self.user = user
        self.session = session
        self.error = error
        self.signed_out = False

    def sign_in_with_password(self, credentials):
        self.credentials = credentials
        if self.error:
            raise self.error
        return SimpleNamespace(user=self.user, session=self.session)

    def sign_out(self):
        self.signed_out = True


def _user(confirmed: bool):
    return SimpleNamespace(
        id="user-1",
        email="teacher@example.org",
        email_confirmed_at="2026-12-01T10:00:00Z" if confirmed else None,
    )


def test_sign_in_returns_the_session_for_a_confirmed_account():
    auth = FakeAuth(user=_user(True), session=SimpleNamespace(access_token="token"))
    session = data.sign_in(FakeClient(auth=auth), "teacher@example.org", "correct horse battery")
    assert session == data.Session(user_id="user-1", email="teacher@example.org")
    assert auth.credentials == {"email": "teacher@example.org", "password": "correct horse battery"}
    assert auth.signed_out is False


def test_sign_in_refuses_an_unconfirmed_account_and_signs_it_out():
    auth = FakeAuth(user=_user(False), session=SimpleNamespace(access_token="token"))
    with pytest.raises(data.SignInError, match="Confirm your email"):
        data.sign_in(FakeClient(auth=auth), "teacher@example.org", "pw")
    assert auth.signed_out is True


def test_sign_in_failures_use_one_generic_message():
    auth = FakeAuth(error=RuntimeError("Invalid login credentials"))
    with pytest.raises(data.SignInError) as caught:
        data.sign_in(FakeClient(auth=auth), "nobody@example.org", "wrong")
    assert "Check your email and password" in str(caught.value)
    assert "Invalid login credentials" not in str(caught.value)


def test_sign_in_without_a_session_is_a_failure():
    auth = FakeAuth(user=None, session=None)
    with pytest.raises(data.SignInError):
        data.sign_in(FakeClient(auth=auth), "a@b.example", "pw")


def test_sign_out_never_raises():
    class BrokenAuth(FakeAuth):
        def sign_out(self):
            raise RuntimeError("network down")

    data.sign_out(FakeClient(auth=BrokenAuth()))


def test_memberships_query_is_limited_to_the_user_and_active_rows():
    client = FakeClient(rows=[{"school_id": "s1", "role": "teacher"}])
    rows = data.memberships(client, "user-1")
    assert rows == [{"school_id": "s1", "role": "teacher"}]
    calls = client.tables["school_memberships"].calls
    assert ("eq", "user_id", "user-1") in calls
    assert ("eq", "status", "active") in calls


def test_analytics_calls_pass_the_school_and_optional_filters():
    client = FakeClient(rpc_rows=[])
    data.subject_averages(client, "school-1", None, "class-9")
    data.grade_distribution(client, "school-1", "term-2")
    name, params = client.rpc_calls[0]
    assert name == "analytics_subject_averages"
    assert params == {"p_school_id": "school-1", "p_term_id": None, "p_class_id": "class-9"}
    name, params = client.rpc_calls[1]
    assert name == "analytics_grade_distribution"
    assert params == {"p_school_id": "school-1", "p_class_subject_id": None, "p_term_id": "term-2"}


def test_attendance_dates_are_sent_as_iso_strings():
    client = FakeClient(rpc_rows=[])
    data.attendance_by_week(client, "school-1", "class-9", date(2026, 9, 14), date(2026, 12, 12))
    name, params = client.rpc_calls[0]
    assert name == "analytics_attendance_by_week"
    assert params["p_from"] == "2026-09-14"
    assert params["p_to"] == "2026-12-12"


def test_published_grades_are_scoped_to_the_school_and_newest_first():
    client = FakeClient(rows=[{"percentage": 90.0}])
    data.published_term_grades(client, "school-1")
    calls = client.tables["term_grades"].calls
    assert ("eq", "school_id", "school-1") in calls
    assert ("order", "created_at", True) in calls

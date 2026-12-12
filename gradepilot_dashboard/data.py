"""Database access for the dashboard.

Every call runs as the signed-in user: the client carries that user's access token, so row-level security decides what
comes back. Nothing here uses a secret key. Analytics functions are `security invoker` in the database, so they
aggregate only rows the user can already read.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

from supabase import Client, create_client

from .config import Config


class SignInError(Exception):
    """Sign-in failed, or the account is not allowed to use the dashboard yet."""


@dataclass(frozen=True)
class Session:
    user_id: str
    email: str


def make_client(config: Config) -> Client:
    return create_client(config.url, config.publishable_key)


def sign_in(client: Client, email: str, password: str) -> Session:
    """Sign in with email and password. The account must have confirmed its email address."""
    try:
        response = client.auth.sign_in_with_password({"email": email, "password": password})
    except Exception as exc:  # wrong password and network failures both end here; the message stays generic
        raise SignInError("Sign-in failed. Check your email and password, or try again later.") from exc
    user = response.user
    if user is None or response.session is None:
        raise SignInError("Sign-in failed. Check your email and password.")
    if not user.email_confirmed_at:
        sign_out(client)
        raise SignInError(
            "Confirm your email address in the GradePilot web app before using the dashboard."
        )
    return Session(user_id=str(user.id), email=user.email or email)


def sign_out(client: Client) -> None:
    try:
        client.auth.sign_out()
    except Exception:  # signing out should never block the user from leaving the page
        pass


def _rows(response: Any) -> list[dict[str, Any]]:
    return list(response.data or [])


def _rpc(client: Client, name: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    return _rows(client.rpc(name, params).execute())


def memberships(client: Client, user_id: str) -> list[dict[str, Any]]:
    response = (
        client.table("school_memberships")
        .select("school_id, role, schools(name)")
        .eq("user_id", user_id)
        .eq("status", "active")
        .execute()
    )
    return _rows(response)


def terms(client: Client, school_id: str) -> list[dict[str, Any]]:
    response = (
        client.table("academic_terms")
        .select("id, name, starts_on, ends_on, is_current")
        .eq("school_id", school_id)
        .order("starts_on")
        .execute()
    )
    return _rows(response)


def classes(client: Client, school_id: str) -> list[dict[str, Any]]:
    response = (
        client.table("classes").select("id, name").eq("school_id", school_id).order("name").execute()
    )
    return _rows(response)


def subject_averages(
    client: Client, school_id: str, term_id: str | None, class_id: str | None
) -> list[dict[str, Any]]:
    return _rpc(
        client,
        "analytics_subject_averages",
        {"p_school_id": school_id, "p_term_id": term_id, "p_class_id": class_id},
    )


def grade_distribution(client: Client, school_id: str, term_id: str | None) -> list[dict[str, Any]]:
    return _rpc(
        client,
        "analytics_grade_distribution",
        {"p_school_id": school_id, "p_class_subject_id": None, "p_term_id": term_id},
    )


def attendance_by_week(
    client: Client, school_id: str, class_id: str, start: date, end: date
) -> list[dict[str, Any]]:
    return _rpc(
        client,
        "analytics_attendance_by_week",
        {
            "p_school_id": school_id,
            "p_class_id": class_id,
            "p_from": start.isoformat(),
            "p_to": end.isoformat(),
        },
    )


def assignment_stats(client: Client, class_subject_id: str) -> list[dict[str, Any]]:
    return _rpc(client, "analytics_assignment_stats", {"p_class_subject_id": class_subject_id})


def published_term_grades(client: Client, school_id: str) -> list[dict[str, Any]]:
    """The signed-in student's own published term grades. Row-level security limits the rows to that student."""
    response = (
        client.table("term_grades")
        .select("percentage, letter, gpa_points, term_id, class_subjects(subjects(name))")
        .eq("school_id", school_id)
        .order("created_at", desc=True)
        .execute()
    )
    return _rows(response)

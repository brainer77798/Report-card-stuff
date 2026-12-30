"""GradePilot analytics dashboard for Streamlit.

Run locally:               streamlit run streamlit_app.py
Streamlit Community Cloud: set the main file path to streamlit_app.py

Sign-in uses the same Supabase account as the GradePilot web app. Every query runs as that user, so row-level security
decides what is shown. The app uses only the publishable key and performs no writes.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from datetime import date
from typing import Any

import altair as alt
import pandas as pd
import streamlit as st

from gradepilot_dashboard import data
from gradepilot_dashboard.config import (
    PUBLIC_NAMES,
    Config,
    ConfigError,
    load_config,
    public_settings_from_env_file,
    site_url,
)
from gradepilot_dashboard.shaping import (
    GRADE_BANDS,
    assignment_table,
    attendance_table,
    grade_distribution_table,
    grade_rows,
    group_memberships,
    subject_averages_table,
    week_window,
)

st.set_page_config(page_title="GradePilot dashboard", layout="wide")

ALL = "__all__"
ATTENDANCE_WEEKS = 12


def _settings() -> dict[str, str]:
    """Secrets override environment variables, which override .env.local. Only the two public names are read.

    Streamlit does not read .env.local by itself. Reading it here lets a plain `streamlit run` work in a copy of the
    project that has a filled-in .env.local, the same file the web app uses.
    """
    values = public_settings_from_env_file()
    for name in PUBLIC_NAMES:
        if os.environ.get(name, "").strip():
            values[name] = os.environ[name]
    try:
        for name in PUBLIC_NAMES:
            if name in st.secrets and str(st.secrets[name]).strip():
                values[name] = str(st.secrets[name])
    except Exception:  # Streamlit raises when no secrets file exists, which is a normal local setup
        pass
    return values


def _load(description: str, loader: Callable[..., list[dict[str, Any]]], *args: Any) -> list[dict[str, Any]]:
    """Run one query. A failure shows a readable message and returns no rows instead of a traceback."""
    try:
        return loader(*args)
    except Exception:
        st.error(f"Could not load {description}. Sign out and sign in again, then retry.")
        return []


def _account_links(site: str) -> None:
    """Create-account and forgot-password live in the web app, which runs the email-code flows."""
    st.caption("New here, or forgot your password? Accounts are created and recovered in the GradePilot web app.")
    left, right = st.columns(2)
    left.link_button("Create an account", f"{site}/signup")
    right.link_button("Forgot password?", f"{site}/forgot-password")


def _sign_in_form(config: Config) -> None:
    st.caption("Sign in with the account you use for the GradePilot web app.")
    with st.form("sign-in"):
        email = st.text_input("Email address", autocomplete="email")
        password = st.text_input("Password", type="password", autocomplete="current-password")
        submitted = st.form_submit_button("Sign in", type="primary")
    if not submitted:
        return
    if not email.strip() or not password:
        st.error("Enter your email address and password.")
        return
    with st.spinner("Signing in…"):
        try:
            client = data.make_client(config)
            session = data.sign_in(client, email.strip().lower(), password)
        except data.SignInError as exc:
            st.error(str(exc))
            return
        except Exception:
            st.error("The dashboard could not reach Supabase. Check the project URL and try again.")
            return
    st.session_state["client"] = client
    st.session_state["session"] = session
    st.rerun()


def _staff_view(client: Any, school_id: str) -> None:
    terms = _load("terms", data.terms, client, school_id)
    classes = _load("classes", data.classes, client, school_id)
    term_labels = {ALL: "All terms", **{term["id"]: term["name"] for term in terms}}
    class_labels = {ALL: "All classes", **{row["id"]: row["name"] for row in classes}}

    left, right = st.columns(2)
    term_key = left.selectbox("Term", list(term_labels), format_func=term_labels.get)
    class_key = right.selectbox("Class", list(class_labels), format_func=class_labels.get)
    term_id = None if term_key == ALL else term_key
    class_id = None if class_key == ALL else class_key

    st.subheader("Subject averages")
    averages = subject_averages_table(
        _load("subject averages", data.subject_averages, client, school_id, term_id, class_id)
    )
    if not averages:
        st.info("No subjects match this selection.")
    else:
        st.dataframe(
            pd.DataFrame([{k: v for k, v in row.items() if k != "class_subject_id"} for row in averages]),
            hide_index=True,
        )
        scored = [row for row in averages if row["Average (%)"] is not None]
        if scored:
            chart = (
                alt.Chart(
                    pd.DataFrame(
                        [{"Class and subject": f"{r['Class']} · {r['Subject']}", "Average (%)": r["Average (%)"]} for r in scored]
                    )
                )
                .mark_bar()
                .encode(
                    x=alt.X("Class and subject:N", sort=None, title=None),
                    y=alt.Y("Average (%):Q", scale=alt.Scale(domain=[0, 100])),
                )
            )
            st.altair_chart(chart)

    st.subheader("Grade distribution")
    st.caption("Covers the whole school for the selected term.")
    bands = grade_distribution_table(
        _load("grade distribution", data.grade_distribution, client, school_id, term_id)
    )
    if sum(band["Results"] for band in bands) == 0:
        st.info("No graded results yet for this term.")
    else:
        chart = (
            alt.Chart(pd.DataFrame(bands))
            .mark_bar()
            .encode(x=alt.X("Band:N", sort=list(GRADE_BANDS), title=None), y=alt.Y("Results:Q"))
        )
        st.altair_chart(chart)

    st.subheader("Attendance trend")
    if class_id is None:
        st.info("Choose a class to see its attendance trend.")
    else:
        start, end = week_window(date.today(), ATTENDANCE_WEEKS)
        weekly = attendance_table(
            _load("attendance", data.attendance_by_week, client, school_id, class_id, start, end)
        )
        if not weekly:
            st.info(f"No attendance recorded in the last {ATTENDANCE_WEEKS} weeks.")
        else:
            frame = pd.DataFrame(weekly)
            st.dataframe(frame, hide_index=True)
            rates = frame.dropna(subset=["Attendance (%)"]).set_index("Week of")[["Attendance (%)"]]
            if not rates.empty:
                st.line_chart(rates)

    st.subheader("Assignments")
    subjects = {
        row["class_subject_id"]: f"{row['Class']} · {row['Subject']}"
        for row in averages
        if row.get("class_subject_id")
    }
    if not subjects:
        st.info("Choose a subject above to see its assignments.")
    else:
        chosen = st.selectbox("Subject", list(subjects), format_func=subjects.get)
        stats = assignment_table(_load("assignments", data.assignment_stats, client, chosen))
        if not stats:
            st.info("No assignments for this subject yet.")
        else:
            st.dataframe(pd.DataFrame(stats), hide_index=True)


def _student_view(client: Any, school_id: str) -> None:
    terms = {term["id"]: term["name"] for term in _load("terms", data.terms, client, school_id)}
    rows = grade_rows(
        _load("published grades", data.published_term_grades, client, school_id), terms
    )
    st.subheader("My published term grades")
    st.caption("Only grades your school has published are shown.")
    if not rows:
        st.info("No published term grades yet.")
    else:
        st.dataframe(pd.DataFrame(rows), hide_index=True)


def main() -> None:
    st.title("GradePilot dashboard")
    settings = _settings()
    try:
        config = load_config(settings)
    except ConfigError as exc:
        st.error(str(exc))
        st.stop()

    if "session" not in st.session_state:
        _sign_in_form(config)
        _account_links(site_url(settings))
        st.stop()

    client = st.session_state["client"]
    session = st.session_state["session"]
    with st.sidebar:
        st.write(f"Signed in as {session.email}")
        if st.button("Sign out"):
            data.sign_out(client)
            st.session_state.clear()
            st.rerun()

    try:
        memberships = data.memberships(client, session.user_id)
    except Exception:
        st.error("Your school memberships could not be loaded. Sign out and sign in again.")
        st.stop()

    choices = {choice.school_id: choice for choice in group_memberships(memberships)}
    if not choices:
        st.info("You do not belong to a school yet. Accept an invitation in the GradePilot web app first.")
        st.stop()

    school_id = st.selectbox("School", list(choices), format_func=lambda sid: choices[sid].name)
    choice = choices[school_id]

    views: list[tuple[str, Callable[[Any, str], None]]] = []
    if choice.is_staff:
        views.append(("Staff analytics", _staff_view))
    if choice.is_student:
        views.append(("My grades", _student_view))
    if not views:
        st.info("Your role at this school does not include a dashboard view.")
        st.stop()

    for container, (_, view) in zip(st.tabs([label for label, _ in views]), views):
        with container:
            view(client, school_id)


main()

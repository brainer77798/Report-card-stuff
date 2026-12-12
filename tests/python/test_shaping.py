from datetime import date

import pytest

from gradepilot_dashboard.shaping import (
    GRADE_BANDS,
    assignment_table,
    attendance_rate,
    attendance_table,
    grade_distribution_table,
    grade_rows,
    group_memberships,
    subject_averages_table,
    week_window,
)


def test_group_memberships_combines_roles_per_school_and_sorts_by_name():
    rows = [
        {"school_id": "s2", "role": "student", "schools": {"name": "Beta High"}},
        {"school_id": "s1", "role": "teacher", "schools": {"name": "alpha College"}},
        {"school_id": "s1", "role": "school_admin", "schools": {"name": "alpha College"}},
        {"school_id": None, "role": "teacher", "schools": None},
    ]
    choices = group_memberships(rows)
    assert [choice.name for choice in choices] == ["alpha College", "Beta High"]
    assert choices[0].roles == {"teacher", "school_admin"}
    assert choices[0].is_staff is True
    assert choices[0].is_student is False
    assert choices[1].is_student is True
    assert choices[1].is_staff is False


def test_subject_averages_keep_missing_averages_as_none_and_round():
    rows = [
        {
            "class_subject_id": "cs1",
            "class_name": "7A",
            "subject_name": "Maths",
            "avg_percent": 84.4444,
            "graded_results": 9,
        },
        {
            "class_subject_id": "cs2",
            "class_name": "7B",
            "subject_name": "Art",
            "avg_percent": None,
            "graded_results": 0,
        },
    ]
    table = subject_averages_table(rows)
    assert table[0]["Average (%)"] == 84.44
    assert table[0]["Graded results"] == 9
    assert table[1]["Average (%)"] is None
    assert table[1]["class_subject_id"] == "cs2"


def test_grade_distribution_keeps_every_band_in_order_even_when_empty():
    rows = [{"bucket": "90–100+", "results": 4}, {"bucket": "0–49", "results": 1}]
    table = grade_distribution_table(rows)
    assert [row["Band"] for row in table] == list(GRADE_BANDS)
    assert table[0]["Results"] == 1
    assert table[-1]["Results"] == 4
    assert table[2]["Results"] == 0


def test_attendance_rate_excludes_excused_days_and_counts_late_as_present():
    # 8 present + 2 late out of 12 counted days (excused days excluded): 10 / 12
    assert attendance_rate(present=8, absent=2, late=2) == pytest.approx(83.3)


def test_attendance_rate_is_none_when_nothing_was_counted():
    assert attendance_rate(present=0, absent=0, late=0) is None


def test_attendance_table_uses_the_same_rule():
    rows = [{"week_start": "2026-12-07", "present": 5, "absent": 0, "late": 0, "excused": 3}]
    row = attendance_table(rows)[0]
    assert row["Week of"] == "2026-12-07"
    assert row["Attendance (%)"] == 100.0
    assert row["Excused"] == 3


def test_assignment_table_formats_due_dates_and_missing_values():
    rows = [
        {
            "title": "Essay",
            "due_at": "2026-12-14T23:59:00+00:00",
            "avg_percent": None,
            "graded": 0,
            "missing": 2,
            "enrolled": 12,
        }
    ]
    row = assignment_table(rows)[0]
    assert row["Due (UTC date)"] == "2026-12-14"
    assert row["Average (%)"] is None
    assert row["Missing"] == 2


def test_grade_rows_resolve_subject_and_term_names_for_display():
    rows = [
        {
            "percentage": 87.3456,
            "letter": "B+",
            "gpa_points": 3.33,
            "term_id": "t1",
            "class_subjects": {"subjects": {"name": "Science"}},
        },
        {"percentage": None, "letter": None, "gpa_points": None, "term_id": "unknown", "class_subjects": None},
    ]
    table = grade_rows(rows, {"t1": "Autumn"})
    assert table[0] == {
        "Subject": "Science",
        "Term": "Autumn",
        "Percentage": 87.3,
        "Letter": "B+",
        "GPA points": 3.33,
    }
    assert table[1]["Subject"] == "—"
    assert table[1]["Term"] == "—"
    assert table[1]["Letter"] == "—"


def test_week_window_starts_on_a_monday_and_ends_today():
    # 2026-12-12 is a Saturday; the current week starts Monday 2026-12-07.
    start, end = week_window(date(2026, 12, 12), weeks=1)
    assert start == date(2026, 12, 7)
    assert start.weekday() == 0
    assert end == date(2026, 12, 12)


def test_week_window_covers_the_requested_number_of_weeks():
    start, end = week_window(date(2026, 12, 12), weeks=12)
    # 11 weeks before Monday 2026-12-07 is Monday 2026-09-21, which makes 12 Mondays in all.
    assert start == date(2026, 9, 21)
    assert end == date(2026, 12, 12)


def test_week_window_rejects_zero_weeks():
    with pytest.raises(ValueError):
        week_window(date(2026, 12, 12), weeks=0)

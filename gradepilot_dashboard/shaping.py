"""Turns database rows into the tables and chart data the dashboard shows.

Pure functions only: no network and no Streamlit. The database does the aggregation. This module orders, labels and
rounds the results using the same rules as the web app's analytics page.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

Row = Mapping[str, Any]

GRADE_BANDS: tuple[str, ...] = ("0–49", "50–59", "60–69", "70–79", "80–89", "90–100+")
STAFF_ROLES: frozenset[str] = frozenset({"school_admin", "teacher"})


@dataclass(frozen=True)
class SchoolChoice:
    school_id: str
    name: str
    roles: frozenset[str]

    @property
    def is_staff(self) -> bool:
        return bool(self.roles & STAFF_ROLES)

    @property
    def is_student(self) -> bool:
        return "student" in self.roles


def _round(value: Any, digits: int) -> float | None:
    return None if value is None else round(float(value), digits)


def _count(value: Any) -> int:
    return int(value or 0)


def _date_part(value: Any) -> str:
    return str(value)[:10] if value else "—"


def _school_name(row: Row) -> str | None:
    school = row.get("schools")
    if isinstance(school, Mapping) and school.get("name"):
        return str(school["name"])
    return None


def _nested_name(parent: Any, child_key: str) -> str | None:
    if isinstance(parent, Mapping):
        child = parent.get(child_key)
        if isinstance(child, Mapping) and child.get("name"):
            return str(child["name"])
    return None


def group_memberships(rows: Iterable[Row]) -> list[SchoolChoice]:
    """One entry per school with every role the user holds there, sorted by school name."""
    grouped: dict[str, tuple[str, set[str]]] = {}
    for row in rows:
        school_id = row.get("school_id")
        if not school_id:
            continue
        known_name, roles = grouped.get(school_id, ("School", set()))
        grouped[school_id] = (_school_name(row) or known_name, roles)
        if row.get("role"):
            roles.add(str(row["role"]))
    choices = [SchoolChoice(sid, name, frozenset(roles)) for sid, (name, roles) in grouped.items()]
    return sorted(choices, key=lambda choice: choice.name.lower())


def subject_averages_table(rows: Iterable[Row]) -> list[dict[str, Any]]:
    return [
        {
            "Class": str(row.get("class_name") or "—"),
            "Subject": str(row.get("subject_name") or "—"),
            "Average (%)": _round(row.get("avg_percent"), 2),
            "Graded results": _count(row.get("graded_results")),
            "class_subject_id": row.get("class_subject_id"),
        }
        for row in rows
    ]


def grade_distribution_table(rows: Iterable[Row]) -> list[dict[str, Any]]:
    """Every band in order, including empty ones, so the chart keeps its shape."""
    counts = {str(row.get("bucket")): _count(row.get("results")) for row in rows}
    return [{"Band": band, "Results": counts.get(band, 0)} for band in GRADE_BANDS]


def attendance_rate(present: int, absent: int, late: int) -> float | None:
    """Share of counted days that were present or late. Excused days are not counted, as in the web app."""
    counted = present + absent + late
    if counted <= 0:
        return None
    return round(100 * (present + late) / counted, 1)


def attendance_table(rows: Iterable[Row]) -> list[dict[str, Any]]:
    table = []
    for row in rows:
        present, absent = _count(row.get("present")), _count(row.get("absent"))
        late, excused = _count(row.get("late")), _count(row.get("excused"))
        table.append(
            {
                "Week of": _date_part(row.get("week_start")),
                "Present": present,
                "Late": late,
                "Absent": absent,
                "Excused": excused,
                "Attendance (%)": attendance_rate(present, absent, late),
            }
        )
    return table


def assignment_table(rows: Iterable[Row]) -> list[dict[str, Any]]:
    return [
        {
            "Assignment": str(row.get("title") or "—"),
            "Due (UTC date)": _date_part(row.get("due_at")),
            "Average (%)": _round(row.get("avg_percent"), 1),
            "Graded": _count(row.get("graded")),
            "Missing": _count(row.get("missing")),
            "Enrolled": _count(row.get("enrolled")),
        }
        for row in rows
    ]


def grade_rows(rows: Iterable[Row], term_names: Mapping[str, str]) -> list[dict[str, Any]]:
    """A student's published term grades, with subject and term names resolved for display."""
    return [
        {
            "Subject": _nested_name(row.get("class_subjects"), "subjects") or "—",
            "Term": term_names.get(str(row.get("term_id")), "—"),
            "Percentage": _round(row.get("percentage"), 1),
            "Letter": str(row.get("letter") or "—"),
            "GPA points": _round(row.get("gpa_points"), 2),
        }
        for row in rows
    ]


def week_window(today: date, weeks: int) -> tuple[date, date]:
    """From the Monday that starts the first of `weeks` weeks, through today inclusive."""
    if weeks < 1:
        raise ValueError("weeks must be at least 1")
    this_monday = today - timedelta(days=today.weekday())
    return this_monday - timedelta(weeks=weeks - 1), today

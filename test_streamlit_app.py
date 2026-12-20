"""
Headless UI tests for the Streamlit edition (streamlit.testing.AppTest), with accounts in a fake Supabase project.

Covers: sign-up confirmed by the e-mailed link, sign-in, the password reset by e-mailed link, blank new workspaces,
saving and reloading a gradebook and tasks, privacy between accounts, role-based pages, change password and account
deletion. The fake (test_supabase_backend.FakeSupabase) sends no e-mail and makes no network calls. "Opening the link"
means putting the link's query (?token_hash=...&type=...) into the app, exactly as a click on it would.
"""

import os
import unittest
from unittest import mock

import streamlit as st

import supabase_backend as sbk
from test_supabase_backend import FakeSupabase

try:
    from streamlit.testing.v1 import AppTest
except Exception:  # pragma: no cover - only without streamlit
    AppTest = None

ROOT = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(ROOT, "streamlit_app.py")
LINK_ERROR = "This link is invalid, has expired, or has already been used. Sign in, or request a new link."


def find_button(at, label):
    for button in at.button:
        if button.label == label:
            return button
    raise AssertionError(f"button {label!r} not found; have {[b.label for b in at.button]}")


def errors(at):
    return [e.value for e in at.error]


@unittest.skipIf(AppTest is None, "streamlit is not installed")
class UiTestCase(unittest.TestCase):
    def setUp(self):
        self.fake = FakeSupabase(resend_interval=0)
        patcher = mock.patch("supabase_backend.requests.Session", return_value=self.fake)
        patcher.start()
        self.addCleanup(patcher.stop)
        st.cache_resource.clear()
        self.addCleanup(st.cache_resource.clear)

    def new_app(self):
        at = AppTest.from_file(APP, default_timeout=60)
        at.run()
        self.assertFalse(at.exception, [e.value for e in at.exception])
        return at

    def sign_up(self, email, password="StrongPass123!", name="Dana Teacher", role="faculty"):
        at = self.new_app()
        at.text_input(key="su_name").input(name)
        at.text_input(key="su_email").input(email)
        at.text_input(key="su_pw").input(password)
        at.text_input(key="su_pw2").input(password)
        at.selectbox(key="su_role").set_value(role)
        find_button(at, "Create Account").click().run()
        self.assertFalse(at.exception, [e.value for e in at.exception])
        return at

    def latest_link(self, email, kind="email"):
        """The token from the newest e-mail of this kind (sign-up 'email' or password 'recovery') for this address."""
        mail_type = "signup" if kind == "email" else "recovery"
        return [m for m in self.fake.mailbox if m["to"] == email.lower() and m["type"] == mail_type][-1]["token"]

    def open_link(self, at, email, kind="email"):
        """Clicks the link in the e-mail: the app opens with ?token_hash=...&type=... in the address."""
        at.query_params = {"token_hash": self.latest_link(email, kind), "type": kind}
        at.run()
        self.assertFalse(at.exception, [e.value for e in at.exception])
        return at

    def sign_in(self, email, password="StrongPass123!"):
        at = self.new_app()
        at.text_input(key="si_email").input(email)
        at.text_input(key="si_password").input(password)
        find_button(at, "Sign In").click().run()
        self.assertFalse(at.exception, [e.value for e in at.exception])
        return at


class TestSignedOut(UiTestCase):
    def test_signed_out_screen_offers_accounts_only(self):
        at = self.new_app()
        self.assertEqual([t.label for t in at.tabs], ["Sign In", "Student ID", "Create Account", "Forgot Password"])
        text = " ".join(m.value for m in at.markdown) + " ".join(i.value for i in at.info)
        self.assertNotIn("Password123!", text, "the demo password is not offered")
        self.assertNotIn("Delivery Center", text)
        self.assertNotIn("Demo mode", text)

    def test_a_missing_project_says_so_and_sends_nothing(self):
        with mock.patch.dict(os.environ, {"APEX_SUPABASE_PUBLISHABLE_KEY": "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.x"}):
            st.cache_resource.clear()
            at = self.new_app()
        self.assertTrue(any("service-role" in e.value for e in at.error), errors(at))
        self.assertEqual(self.fake.calls, [])

    def test_wrong_password_is_one_plain_message(self):
        self.open_link(self.sign_up("dana@school.edu"), "dana@school.edu")
        at = self.sign_in("dana@school.edu", password="Not-The-Pass-9")
        self.assertIn("The email address or password is incorrect.", errors(at))
        self.assertIsNone(at.session_state["user"])


class TestSignUpAndSignIn(UiTestCase):
    def test_sign_up_waits_for_the_link_then_opens_a_blank_workspace(self):
        at = self.sign_up("dana@school.edu")
        self.assertEqual(at.session_state["auth_step"], "verify")
        self.assertEqual(at.session_state["pending_email"], "dana@school.edu")
        self.assertNotIn("verify_code", [t.key for t in at.text_input], "there is no code to type")
        self.assertTrue(any("confirmation link" in i.value for i in at.info), [i.value for i in at.info])
        at = self.open_link(at, "dana@school.edu")
        self.assertEqual(at.session_state["user"]["email"], "dana@school.edu")
        self.assertEqual(at.session_state["class_data"]["students"], [], "a new account starts with no students")
        self.assertEqual(at.session_state["tasks"], [])
        self.assertEqual(self.fake.workspaces, {}, "nothing is saved until the teacher adds something")

    def test_the_link_clears_the_address_bar(self):
        at = self.open_link(self.sign_up("dana@school.edu"), "dana@school.edu")
        self.assertEqual(at.query_params, {}, "the token is not left in the address bar")

    def test_unconfirmed_sign_in_goes_back_to_the_link_screen(self):
        self.sign_up("dana@school.edu")
        at = self.sign_in("dana@school.edu")
        self.assertEqual(at.session_state["auth_step"], "verify")

    def test_a_refused_link_is_not_accepted(self):
        at = self.sign_up("dana@school.edu")
        at.query_params = {"token_hash": "0" * 64, "type": "email"}
        at.run()
        self.assertIn(LINK_ERROR, errors(at))
        self.assertIsNone(at.session_state["user"])

    def test_a_sign_up_link_cannot_be_used_twice(self):
        self.open_link(self.sign_up("dana@school.edu"), "dana@school.edu")
        token = self.latest_link("dana@school.edu")
        again = self.new_app()
        again.query_params = {"token_hash": token, "type": "email"}
        again.run()
        self.assertIn(LINK_ERROR, errors(again))
        self.assertIsNone(again.session_state["user"])

    def test_new_password_does_not_match_is_refused_before_anything_is_sent(self):
        at = self.new_app()
        at.text_input(key="su_name").input("Dana Teacher")
        at.text_input(key="su_email").input("dana@school.edu")
        at.text_input(key="su_pw").input("StrongPass123!")
        at.text_input(key="su_pw2").input("Different123!")
        find_button(at, "Create Account").click().run()
        self.assertIn("The two passwords do not match.", errors(at))
        self.assertEqual(self.fake.mailbox, [])


class TestRecovery(UiTestCase):
    def setUp(self):
        super().setUp()
        self.open_link(self.sign_up("dana@school.edu"), "dana@school.edu")

    def test_reset_by_link_and_the_old_password_stops_working(self):
        at = self.new_app()
        at.text_input(key="forgot_email").input("dana@school.edu")
        find_button(at, "Send reset link").click().run()
        self.assertEqual(at.session_state["auth_step"], "reset_sent")
        self.assertNotIn("reset_code_input", [t.key for t in at.text_input], "there is no code to type")
        at = self.open_link(at, "dana@school.edu", kind="recovery")
        self.assertEqual(at.session_state["auth_step"], "reset_new")
        self.assertIsNone(at.session_state["user"], "a reset link does not sign the user in by itself")
        at.text_input(key="rn_pw").input("Winter2027!")
        at.text_input(key="rn_pw2").input("Winter2027!")
        find_button(at, "Update password").click().run()
        self.assertEqual(at.session_state["auth_step"], "main")
        self.assertIsNone(at.session_state["session"], "resetting a password does not sign the user in")
        self.assertTrue(any("successfully updated" in f.value for f in at.success), [f.value for f in at.success])
        at = self.sign_in("dana@school.edu", password="StrongPass123!")
        self.assertIn("The email address or password is incorrect.", errors(at))
        at = self.sign_in("dana@school.edu", password="Winter2027!")
        self.assertEqual(at.session_state["user"]["email"], "dana@school.edu")

    def test_a_reset_link_works_once(self):
        at = self.new_app()
        at.text_input(key="forgot_email").input("dana@school.edu")
        find_button(at, "Send reset link").click().run()
        token = self.latest_link("dana@school.edu", kind="recovery")
        self.open_link(at, "dana@school.edu", kind="recovery")
        again = self.new_app()
        again.query_params = {"token_hash": token, "type": "recovery"}
        again.run()
        self.assertIn(LINK_ERROR, errors(again))
        self.assertNotEqual(again.session_state["auth_step"], "reset_new")

    def test_unknown_address_gets_the_same_next_step(self):
        at = self.new_app()
        at.text_input(key="forgot_email").input("nobody@school.edu")
        find_button(at, "Send reset link").click().run()
        self.assertEqual(at.session_state["auth_step"], "reset_sent", "the same screen whether or not the account exists")
        self.assertEqual([m for m in self.fake.mailbox if m["to"] == "nobody@school.edu"], [])


class TestWorkspace(UiTestCase):
    def setUp(self):
        super().setUp()
        self.open_link(self.sign_up("dana@school.edu"), "dana@school.edu")

    def go_to(self, at, page):
        at.run()  # settle the tree after the sign-in rerun
        at.sidebar.radio(key="nav").set_value(page).run()
        self.assertFalse(at.exception, [e.value for e in at.exception])
        return at

    def add_student(self, at, name, roll):
        at.text_input(key="add_name").input(name)
        at.text_input(key="add_roll").input(roll)
        find_button(at, "Add student").click().run()
        self.assertFalse(at.exception, [e.value for e in at.exception])

    def test_adding_a_student_saves_the_workspace_and_it_comes_back(self):
        at = self.sign_in("dana@school.edu")
        self.add_student(self.go_to(at, "🏫 Class Gradebook"), "Pat Rivera", "2026-001")
        self.assertIn("Pat Rivera", [s["name"] for s in list(self.fake.workspaces.values())[0]["classData"]["students"]])
        again = self.sign_in("dana@school.edu")
        self.assertEqual(again.session_state["class_data"]["students"][0]["name"], "Pat Rivera")

    def test_study_tasks_are_saved_and_private(self):
        at = self.go_to(self.sign_in("dana@school.edu"), "✅ Study Tasks")
        at.text_input(key="new_task_title").input("Redo chapter 4")
        find_button(at, "Add task").click().run()
        self.assertFalse(at.exception, [e.value for e in at.exception])
        titles = [t["title"] for t in list(self.fake.workspaces.values())[0]["tasks"]]
        self.assertEqual(titles, ["Redo chapter 4"])
        other = self.open_link(self.sign_up("lee@school.edu", name="Lee Teacher"), "lee@school.edu")
        self.assertEqual(other.session_state["tasks"], [], "another account never sees these tasks")

    def test_another_account_never_sees_this_workspace(self):
        self.add_student(self.go_to(self.sign_in("dana@school.edu"), "🏫 Class Gradebook"), "Pat Rivera", "2026-001")
        other = self.open_link(self.sign_up("lee@school.edu", name="Lee Teacher"), "lee@school.edu")
        self.assertEqual(other.session_state["class_data"]["students"], [])


class TestAccountActions(UiTestCase):
    def setUp(self):
        super().setUp()
        self.open_link(self.sign_up("dana@school.edu"), "dana@school.edu")

    def test_change_password_rechecks_the_current_one(self):
        at = self.sign_in("dana@school.edu")
        at.text_input(key="cp_current").input("Wrong-Pass-9")
        at.text_input(key="cp_new").input("Changed-Pass-2")
        at.text_input(key="cp_confirm").input("Changed-Pass-2")
        find_button(at, "Change password").click().run()
        self.assertTrue(any("current password is incorrect" in e for e in errors(at)), errors(at))
        at.text_input(key="cp_current").input("StrongPass123!")
        at.text_input(key="cp_new").input("Changed-Pass-2")
        at.text_input(key="cp_confirm").input("Changed-Pass-2")
        find_button(at, "Change password").click().run()
        self.assertTrue(any("changed" in s.value for s in at.success), [s.value for s in at.success])
        self.assertEqual(self.fake.users["dana@school.edu"]["password"], "Changed-Pass-2")

    def test_delete_needs_the_tick_and_the_password(self):
        at = self.sign_in("dana@school.edu")
        at.text_input(key="dl_pw").input("StrongPass123!")
        find_button(at, "Delete account").click().run()
        self.assertTrue(any("Tick the box" in e for e in errors(at)), errors(at))
        self.assertIn("dana@school.edu", self.fake.users)
        at.text_input(key="dl_pw").input("StrongPass123!")
        at.checkbox(key="dl_sure").check()
        find_button(at, "Delete account").click().run()
        self.assertNotIn("dana@school.edu", self.fake.users)
        self.assertIsNone(at.session_state["user"])


class TestRoles(UiTestCase):
    def test_a_faculty_account_sees_the_teaching_pages(self):
        self.open_link(self.sign_up("dana@school.edu"), "dana@school.edu")
        at = self.sign_in("dana@school.edu")
        self.assertEqual(list(at.sidebar.radio(key="nav").options),
                         ["📝 Student Studio", "🏫 Class Gradebook", "📜 Report Card", "✅ Study Tasks"])


class TestStudentLogins(UiTestCase):
    """A teacher creates a login from the gradebook; the student signs in on the Student ID tab and reads only their card."""

    def setUp(self):
        super().setUp()
        self.open_link(self.sign_up("dana@school.edu"), "dana@school.edu")
        self.teacher = self.go_to(self.sign_in("dana@school.edu"), "🏫 Class Gradebook")
        for name, roll in (("Pat Rivera", "2026-001"), ("Sam Solo", "2026-002")):
            self.add_student(self.teacher, name, roll)

    def go_to(self, at, page):
        at.run()
        at.sidebar.radio(key="nav").set_value(page).run()
        self.assertFalse(at.exception, [e.value for e in at.exception])
        return at

    def add_student(self, at, name, roll):
        at.text_input(key="add_name").input(name)
        at.text_input(key="add_roll").input(roll)
        find_button(at, "Add student").click().run()
        self.assertFalse(at.exception, [e.value for e in at.exception])

    def create_login(self, pick=0):
        self.teacher.selectbox(key="login_pick").set_value(pick).run()
        find_button(self.teacher, "🔑 Create login").click().run()
        self.assertFalse(self.teacher.exception, [e.value for e in self.teacher.exception])
        shown = self.teacher.session_state["login_result"]
        self.assertIsNotNone(shown, errors(self.teacher))
        return shown

    def student_sign_in(self, login_id, password):
        at = self.new_app()
        at.text_input(key="sst_id").input(login_id)
        at.text_input(key="sst_pw").input(password)
        find_button(at, "Open My Report Card").click().run()
        self.assertFalse(at.exception, [e.value for e in at.exception])
        return at

    def test_the_teacher_creates_a_login_and_the_student_reads_only_their_card(self):
        shown = self.create_login(pick=0)
        self.assertEqual(shown["name"], "Pat Rivera")
        self.assertIsNotNone(sbk.LOGIN_ID_PATTERN.fullmatch(shown["loginId"]))
        student = self.student_sign_in(shown["loginId"].lower(), shown["password"])
        self.assertEqual(student.session_state["user"]["account_type"], "student_login")
        self.assertIn(f"Signed in with student ID {shown['loginId']}",
                      [c.value.replace("\\", "") for c in student.caption], "md() escapes the hyphens; strip them to compare")
        self.assertFalse(any("students.invalid" in c.value for c in student.caption), "the internal e-mail stays hidden")
        self.assertEqual(list(student.sidebar.radio(key="nav").options), ["📜 Report Card"])
        self.assertEqual([s["name"] for s in student.session_state["class_data"]["students"]], ["Pat Rivera"],
                         "the student's app holds only their own record")
        self.assertEqual(student.session_state["tasks"], [])
        self.assertIn("📜 Official Report Card", [h.value for h in student.header])
        self.assertEqual(set(self.fake.workspaces), {self.fake.users["dana@school.edu"]["id"]},
                         "a student login never writes a workspace")

    def test_a_wrong_password_on_the_student_tab_is_one_plain_message(self):
        shown = self.create_login(pick=0)
        at = self.student_sign_in(shown["loginId"], "Not-The-Pass-9")
        self.assertIn("That student ID or password is not right. Check them with your teacher.", errors(at))
        self.assertIsNone(at.session_state["user"])

    def test_a_reset_password_replaces_the_old_one(self):
        shown = self.create_login(pick=0)
        find_button(self.teacher, "🔄 Reset password").click().run()
        self.assertFalse(self.teacher.exception, [e.value for e in self.teacher.exception])
        new_password = self.teacher.session_state["login_result"]["password"]
        self.assertNotEqual(new_password, shown["password"])
        self.assertIn("That student ID or password is not right. Check them with your teacher.",
                      errors(self.student_sign_in(shown["loginId"], shown["password"])))
        signed_in = self.student_sign_in(shown["loginId"], new_password)
        self.assertEqual(signed_in.session_state["user"]["account_type"], "student_login")

    def test_removing_a_login_stops_the_sign_in(self):
        shown = self.create_login(pick=0)
        self.teacher.checkbox(key="login_remove_sure").check().run()
        find_button(self.teacher, "🗑️ Remove login").click().run()
        self.assertFalse(self.teacher.exception, [e.value for e in self.teacher.exception])
        self.assertEqual(self.fake.student_links, [])
        self.assertIn("That student ID or password is not right. Check them with your teacher.",
                      errors(self.student_sign_in(shown["loginId"], shown["password"])))

    def test_removing_a_student_removes_their_login_too(self):
        shown = self.create_login(pick=0)
        self.teacher.checkbox(key="rm_confirm").check().run()
        find_button(self.teacher, "Remove student").click().run()
        self.assertFalse(self.teacher.exception, [e.value for e in self.teacher.exception])
        self.assertEqual(self.fake.student_links, [])
        self.assertEqual([s["name"] for s in self.teacher.session_state["class_data"]["students"]], ["Sam Solo"])
        self.assertIn("That student ID or password is not right. Check them with your teacher.",
                      errors(self.student_sign_in(shown["loginId"], shown["password"])))

    def test_a_student_changes_their_password_and_signs_out(self):
        shown = self.create_login(pick=0)
        student = self.student_sign_in(shown["loginId"], shown["password"])
        student.text_input(key="cp_current").input(shown["password"])
        student.text_input(key="cp_new").input("Ada-New-Pass-2")
        student.text_input(key="cp_confirm").input("Ada-New-Pass-2")
        find_button(student, "Change password").click().run()
        self.assertFalse(student.exception, [e.value for e in student.exception])
        self.assertTrue(any("changed" in s.value for s in student.success), [s.value for s in student.success])
        self.assertIn("That student ID or password is not right. Check them with your teacher.",
                      errors(self.student_sign_in(shown["loginId"], shown["password"])), "the old password stops working")
        self.assertEqual(self.student_sign_in(shown["loginId"], "Ada-New-Pass-2").session_state["user"]["account_type"], "student_login")

        again = self.student_sign_in(shown["loginId"], "Ada-New-Pass-2")
        find_button(again, "Sign out").click().run()
        self.assertIsNone(again.session_state["user"])

    def test_a_student_cannot_delete_their_login_from_the_account_panel(self):
        shown = self.create_login(pick=0)
        student = self.student_sign_in(shown["loginId"], shown["password"])
        self.assertIn("Your student login is managed by your teacher, so it cannot be deleted from here.",
                      [c.value for c in student.caption])
        self.assertFalse(any(b.label == "Delete account" for b in student.button))


if __name__ == "__main__":
    unittest.main()

# Database

The schema lives in `supabase/migrations` and is applied in filename order. The migrations are the only way the schema changes. `src/types/database.generated.ts` is generated from them and must not be edited by hand.

`supabase/legacy-migrations` holds the earlier single-workspace schema. It is not applied and must not be copied back into `supabase/migrations`, because it creates the same `schools` table as `20261212000002_core_tables.sql`. See [BUILD_STATUS.md](../BUILD_STATUS.md) for the open question about databases that already have it.

## Migrations

| File                                  | Purpose                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `20261212000001_foundation.sql`       | Extensions, private schema, shared helpers                                                                          |
| `20261212000002_core_tables.sql`      | Profiles, schools, memberships, years, terms, subjects, classes, students, invitations                              |
| `20261212000003_grading_tables.sql`   | Class subjects, categories, scales, assignments, attachments, results, comments, history, publications, term grades |
| `20261212000004_planning_tables.sql`  | Attendance, planner events and reminders, notifications, preferences, report exports, audit logs                    |
| `20261212000005_helpers_triggers.sql` | Guard triggers, audit and history writers, notification triggers, auth-user sync                                    |
| `20261212000006_rpc.sql`              | Functions the application calls (see below)                                                                         |
| `20261212000007_rls.sql`              | Row-level security policies                                                                                         |
| `20261212000008_grants.sql`           | Table and column grants for the `authenticated` role                                                                |
| `20261212000009_storage.sql`          | Storage buckets and object policies                                                                                 |

`npm run db:check` applies them all to an in-memory Postgres and reports the result.

## Tables (30)

**Identity and tenancy:** `profiles`, `schools`, `school_memberships`, `school_invitations`, `students` (linked to a login through `user_id`), `rate_limits`

**Academic structure:** `academic_years`, `academic_terms`, `subjects`, `classes`, `class_enrollments`, `class_subjects`, `teacher_assignments`

**Grading:** `grading_categories`, `grading_scales`, `grading_scale_levels`, `assignments`, `assignment_attachments`, `assessment_results`, `grade_comments`, `grade_history`, `grade_publications`, `term_grades`

**Attendance and planning:** `attendance_records`, `planner_events`, `planner_reminders`

**Notifications, reporting and audit:** `notifications`, `notification_preferences`, `report_exports`, `audit_logs`

There are also 13 enum types.

## Functions (RPCs)

Called from the application with the signed-in user's session, except where noted.

| Function                                                      | Purpose                                                                                         |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `create_school`                                               | Creates a school and makes the caller its administrator                                         |
| `accept_invitation`                                           | Redeems an invite code                                                                          |
| `assign_subject_to_class`                                     | Creates a class subject with its calculation settings                                           |
| `replace_grading_categories`                                  | Replaces a class subject's categories atomically; weights must total 100                        |
| `publish_assignment_results` / `unpublish_assignment_results` | Makes an assignment's results visible to students, and hides them again                         |
| `publish_term_grades`                                         | Writes a term publication, its config snapshot and the term grades (computed by the server)     |
| `correct_grade`                                               | Changes a published result; requires a reason and writes history                                |
| `student_set_progress`                                        | Lets a student set progress on an assignment they are enrolled in, when submissions are allowed |
| `my_assignment_progress`                                      | Table function returning the caller's progress for each assignment                              |
| `send_announcement`                                           | Writes announcement notifications                                                               |
| `platform_overview`                                           | Platform-level counts for the platform admin dashboard                                          |
| `platform_add_school_admin`                                   | Adds a school administrator (platform admin only)                                               |
| `check_rate_limit`                                            | Fixed-window counter used by the application's rate limiter                                     |
| `dispatch_due_reminders`                                      | Sends due planner reminders; called by the cron route with the secret key                       |
| `analytics_grade_distribution`                                | Grade histogram for a school, optionally filtered by class subject or term                      |
| `analytics_subject_averages`                                  | Average percentage per class subject                                                            |
| `analytics_attendance_by_week`                                | Weekly attendance counts for a class                                                            |
| `analytics_assignment_stats`                                  | Per-assignment average, graded count, missing count and enrolment                               |

## Triggers and guards

- **Audit:** `audit_row` writes to `audit_logs` after changes to schools, memberships, invitations and grade publications.
- **Grade integrity:** `guard_assessment_result` enforces `score ≤ max_points` (or three times the maximum with extra credit). A published result can change only through `correct_grade`; any other change raises an error.
- **Grade history:** `log_grade_change` records every change to an assessment result.
- **Configuration versioning:** changes to categories or class-subject settings bump the configuration version, so each publication keeps the settings it was computed with.
- **Profile and membership guards:** `guard_profile_update` and `guard_membership_change` prevent users from changing protected fields such as platform-admin status or their own role.
- **Assignments and teaching:** `guard_assignment` and `guard_teacher_assignment` validate status changes and teacher links.
- **Notifications:** `notify_assignment_published`, `notify_attendance` and `notify_feedback` create notifications from the relevant events.
- **Accounts:** `on_auth_user_created` creates a `profiles` row when an account is created; `on_auth_user_updated` syncs the email and confirmation state.

## Row-level security and grants

- RLS policies are in `20261212000007_rls.sql`. Helper functions in the `private` schema check school membership and role (`is_school_member`, `has_school_role`, `is_platform_admin`), so policies stay short.
- Column-level grants in `20261212000008_grants.sql` limit what the `authenticated` role can write. For example:
  - `attendance_records`: insert on specific columns; update only `status`, `note` and `updated_by`. Upsert is therefore not allowed, which is why the attendance action splits inserts from updates.
  - `notifications`: update only `is_read` and `read_at`; delete allowed.
  - `planner_reminders`: insert and delete only.
  - `notification_preferences`: insert on `user_id`; update on the preference columns.
- Published results are protected by the `guard_assessment_result` trigger: a change to a published result raises an error unless it is made through `correct_grade`.
- The `private` helper functions are not exposed through the API.

## Storage

Object policies in `20261212000009_storage.sql` restrict attachment access to members of the assignment's school, and students to published assignments in their own classes. The application also checks the path prefix before registering an upload. Object policies are tested only with stubbed storage in PGlite; see [testing.md](testing.md).

## Changing the schema

1. Add a new migration with a later timestamp prefix. Do not edit a migration that has been applied to a shared database.
2. Run `npm run db:check`.
3. Run `npm run test:db`. Add RLS tests for any new table or policy.
4. Regenerate types: `npm run db:types` against the local database, or `npm run db:types:offline` without Docker.
5. Run `npm run typecheck`.

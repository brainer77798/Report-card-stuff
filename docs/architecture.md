# Architecture

GradePilot is a Next.js App Router application that uses Supabase as its backend. The browser never talks to privileged APIs. Almost all data access happens on the server, and the database enforces who can see and change which rows.

## Layers

| Layer           | Location                                                  | Responsibility                                                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Request gate    | `src/proxy.ts`, `src/lib/supabase/proxy.ts`               | Refreshes the Supabase session cookie, redirects signed-out page requests to `/login`, returns `401` JSON for `/api/*`, and sends signed-in users away from guest-only pages. This is a convenience gate, not the security boundary. |
| Route guard     | `src/lib/auth/session.ts`                                 | `requireContext({ allow, needSchool })` in server components verifies the user with the network (`getUser`), checks the email is confirmed, loads memberships and the current school, and redirects when the role is not allowed.    |
| Authorization   | `src/lib/permissions/index.ts`, `src/lib/server/guard.ts` | Maps actions (for example `gradebook.publish`) to roles. Server actions call `authorize(action)` before doing any work.                                                                                                              |
| Database        | `supabase/migrations`                                     | Row-level security policies, column-level grants, guard triggers and RPCs. This is the source of truth. A client that bypasses the UI still cannot cross these rules.                                                                |
| Validation      | `src/lib/validations`                                     | Zod schemas shared by client forms and server actions. Every server action re-parses its input.                                                                                                                                      |
| Feature modules | `src/features/*`                                          | Server actions (`actions.ts`), data loaders (`data.ts` or `loaders.ts`) and client components per area.                                                                                                                              |
| Routes          | `src/app/*`                                               | Server-rendered pages that call loaders, plus route handlers in `src/app/api`.                                                                                                                                                       |
| Shared UI       | `src/components/*`                                        | Design-system components, form primitives, charts and layout.                                                                                                                                                                        |

## Request flow

1. A request for a page passes through the proxy. Unauthenticated requests to protected paths are redirected to `/login?next=…`.
2. The page calls `requireContext`, which re-verifies the user on the server.
3. The page loader uses the server Supabase client (`src/lib/supabase/server.ts`), so every query runs as the signed-in user and is subject to RLS.
4. Mutations are server actions. Each one parses its input with Zod, calls `authorize(action)`, performs the write, and returns an `ActionResult`. Database errors are mapped to safe messages by `userFacing` (`src/lib/server/guard.ts`).
5. Client forms use `useServerForm` (React Hook Form plus the Zod resolver). Server field errors are mapped onto the form. `useActionRunner` shows toasts and refreshes the route on success.

## Authorization in layers

1. Navigation hides items the role cannot use (`NAV_ITEMS`). This is cosmetic.
2. Pages call `requireContext({ allow })` and return `notFound()` or redirect when the role is not allowed.
3. Server actions call `authorize(action)` and throw `ForbiddenError` on failure.
4. The database applies RLS policies and column grants, so a student cannot update a grade even by calling the API directly.

Layers 2 to 4 are the ones that matter. Layer 1 is only presentation.

## Grading and calculations

- `src/lib/calculations/grading.ts` is pure: categories, weights, drop-lowest, total-points and average-percent methods, rounding, and letter scales.
- `src/lib/calculations/term.ts` (`computeTermGrades`) combines published work and categories into term grades for each student. The gradebook preview and the publish action both call it, so the numbers match.
- Publishing happens on the server. The client sends only the note and the class subject and term; the server recomputes from the database and writes a `grade_publications` row with a config snapshot and one `term_grades` row per student.
- `src/lib/calculations/attendance.ts` summarises a register: rate = (present + late) / (total − excused).
- `src/lib/calculations/dates.ts` converts between wall-clock times and UTC for a named timezone. Due dates use the school's timezone; planner events use the user's timezone.

## Exports

- `src/lib/exports/build.ts` gathers the data for each report kind, applying the same authorization rules as the pages (students get only their own report card).
- `src/lib/exports/render.ts` renders CSV (`csvCell` neutralises formulas), XLSX (exceljs, with the same guard on cell values) and PDF (jsPDF with autotable).
- `src/app/api/reports/route.ts` is the only generator. It checks the session, validates the request, rate-limits it, renders the file, logs a `report_exports` row, and returns the file.

## Scheduling

There is no in-process scheduler. `GET /api/cron/reminders` calls the `dispatch_due_reminders` function through the secret client. It requires `Authorization: Bearer <CRON_SECRET>` and returns `503` if the secret is missing or too short. An external scheduler must call it; see [deployment.md](deployment.md).

## Storage

| Bucket                   | Visibility        | Limits                                      | Path convention                                               |
| ------------------------ | ----------------- | ------------------------------------------- | ------------------------------------------------------------- |
| `avatars`                | per bucket policy | 2 MB; JPEG, PNG, WebP                       | (no upload UI yet)                                            |
| `assignment-attachments` | private           | 10 MB; PDF, images, text, CSV, Office types | `{schoolId}/{assignmentId}/{file}`                            |
| `reports`                | private           | 20 MB; PDF, CSV, XLSX                       | `{schoolId}/{userId}/{file}` (not used yet; see BUILD_STATUS) |

Attachments are uploaded from the browser to the bucket, then registered by a server action. The server checks the path prefix, the MIME type and the size, and removes the stored object if the database insert fails. Downloads use 300-second signed URLs created on the server.

## Timezones

- Server rendering uses the school or user timezone from the database.
- The planner calendar works with wall-clock strings in the user's timezone. The FullCalendar timezone plugin is not installed; the server converts times with `utcIsoToZoned` and `zonedToUtcIso`.
- Timezone pickers use `useSyncExternalStore` so server and client markup match.

## Error handling

- Server actions return `{ ok: true, data }` or `{ ok: false, error, fieldErrors?, code? }`. They never throw to the client for expected failures.
- `userFacing` maps Postgres and PostgREST error codes to messages that are safe to show. Unknown errors become a generic message.
- Route handlers return JSON errors with appropriate status codes.

## Theming

Light and dark themes are CSS variables in `src/app/globals.css`, exposed to Tailwind through `@theme inline`. `next-themes` switches the `dark` class.

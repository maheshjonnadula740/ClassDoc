# ClassHub — Technical Architecture & Antigravity Implementation Blueprint

**Version:** 1.0  
**Project:** ClassHub  
**Initial audience:** 3 CSE (AI & ML) sections, approximately 240 students  
**Clients:** Web application + Android application  
**Status:** Architecture proposal; implementation has not started

---

## 1. Product goal

ClassHub is a multi-section academic management platform. It provides one shared academic system through:

- A responsive web application for Main Admin, CR Admins, faculty and students.
- An Android application for students and faculty.
- Three section-specific web entry points (subdomains).
- One shared backend, database, authentication system and file store.

The initial deployment supports three sections. The architecture must allow additional sections, semesters and departments later without redesigning the application.

### Confirmed product decisions

- Three sections, approximately 80 students per section (capacity estimate; actual roll numbers are configured by Main Admin).
- Same faculty teach the same subjects across all three sections.
- Faculty can publish common resources or section-specific resources.
- Each section has its own CR Admin.
- Main Admin has global control and can assign/revoke CR permissions.
- Each section has a separate subdomain.
- CR Admins can customise their own section banner and logo (and a controlled accent colour).
- Dark Premium and Light Minimal themes are both supported.
- Assignment deadlines can be different for each section, at faculty discretion.
- Students can write answers online and/or upload files, depending on assignment configuration.
- Official timetable supports both a timetable builder and PDF/image upload.
- Students can create personal timetables and reminders.
- Website and Android app share one backend.

### Recommended refinements adopted in this architecture

- Section membership is an explicit database mapping, not a calculation from roll-number ranges.
- Roll-number ranges are an admin convenience for bulk import; explicit exceptions and transfers are supported.
- Subdomains select the section context but never grant access. Database policies enforce access.
- CR permissions are granular and section-scoped.
- Shared materials are represented once and targeted to one or more sections.
- Assignments have a full lifecycle: draft, published, closed, evaluated and archived.
- Every important administrative change is auditable.
- Private student submissions are stored in private buckets and accessed with authorised, short-lived URLs.
- Password recovery uses verified email/phone or an institution-approved recovery process. A recovery keyword must not be the only recovery factor.
- Notification delivery is asynchronous and recorded; the database remains the source of truth.
- Build in releases, but design the data model for the full product.

---

## 2. System architecture

```mermaid
flowchart TB
    subgraph Clients
      WEB[Next.js Web App]
      AND[Expo React Native Android App]
    end

    subgraph Hosting
      VERCEL[Vercel - Web Hosting and Subdomains]
      EAS[Expo EAS - Android Builds]
    end

    subgraph Backend
      AUTH[Supabase Auth]
      DB[(Supabase PostgreSQL)]
      STORAGE[Supabase Storage]
      EDGE[Supabase Edge Functions]
      OUTBOX[Notification Outbox]
    end

    PUSH[Expo Push Service / FCM]
    WEBPUSH[Browser Web Push]

    WEB --> VERCEL
    AND --> EAS
    VERCEL --> AUTH
    EAS --> AUTH
    WEB --> DB
    AND --> DB
    WEB --> STORAGE
    AND --> STORAGE
    DB --> OUTBOX
    OUTBOX --> EDGE
    EDGE --> PUSH
    EDGE --> WEBPUSH
    EDGE --> DB
```

### Recommended stack

| Layer | Technology | Responsibility |
|---|---|---|
| Web | Next.js App Router + TypeScript | Website, server-side routes, section subdomains |
| Web UI | Tailwind CSS + accessible component system | Responsive UI, themes, reusable components |
| Android | React Native + Expo + Expo Router | Native Android experience |
| Shared code | TypeScript workspace packages + Zod | Shared types, schemas, validation, domain rules |
| Backend | Supabase | Auth, PostgreSQL, Storage, Edge Functions |
| Database | PostgreSQL | Academic data and permissions |
| Web hosting | Vercel | Next.js deployment and wildcard subdomains |
| Android builds | Expo EAS | Development and production APK/AAB builds |
| Notifications | Expo Push Service initially; FCM direct if needed | Android push delivery |
| Web notifications | Browser Push API/service worker | Web push where supported and permitted |
| Testing | Vitest, Playwright, Supabase DB tests | Unit, browser and database security tests |
| Source control | Git + GitHub | Version control, reviews and backup |

**Why Next.js instead of a plain React SPA?** It gives the web project a clear server/client boundary, supports host-based subdomain routing, and provides server-side handling for privileged operations. Do not place Supabase service-role credentials in browser code.

**Why Expo?** It provides a React Native Android app and a managed build workflow. Remote push notifications on Android require a development/production build and credentials; do not assume Expo Go is sufficient for remote push testing.

---

## 3. Domain and subdomain plan

Use one registered root domain, for example `classhub.in` (availability and purchase are separate tasks).

| URL | Purpose |
|---|---|
| `classhub.in` | Main landing page and Main Admin entry |
| `a.classhub.in` | Section A portal |
| `b.classhub.in` | Section B portal |
| `c.classhub.in` | Section C portal |

The exact domain is a placeholder until registered.

### Routing behaviour

1. The web server reads the request `Host` header and validates it against an **explicit hostname allowlist** (`classhub.in`, `a.classhub.in`, `b.classhub.in`, `c.classhub.in`, and configured local development hosts). Unrecognized hosts are rejected (`400`/`404`).
2. It resolves `a`, `b` or `c` to a section slug. Host-based routing is strictly separated from authorization.
3. It loads that section's public branding via a narrowly scoped, read-only `SECURITY DEFINER` RPC `public.get_public_section_branding(p_slug text)` (never exposing `service_role` to the browser and without granting `anon` `SELECT` on `public.*` tables), and renders logos/banners from the `section-branding` public bucket URLs (`/storage/v1/object/public/section-branding/...`):
   - **Allowlist & input:** Accepts only allowlisted slugs (`'a'`, `'b'`, `'c'`); returns 0 rows for any other input.
   - **Return columns:** Returns **only** `{ section_id, section_name, section_slug, accent_color, welcome_message, banner_path, logo_path }`—never student, user, or internal fields.
   - **Security attributes:** `STABLE`, `SECURITY DEFINER`, `OWNER TO postgres`, `SET search_path = public, pg_temp`, schema-qualified queries (`public.sections` joined to active `public.academic_terms` and `LEFT JOIN public.section_branding`), `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO anon, authenticated`.
4. After authentication, the backend checks the signed-in user's database membership (`student_section_enrollments` or `user_roles.scope_section_id`) and permissions. **Client-supplied `section_id` headers, query params, or payloads are never trusted.**
5. A mismatch between the user's database membership and requested section results in access denied (`403`) or a safe redirect to their assigned section.

The Main Admin uses `classhub.in/admin`. Faculty can use `classhub.in/faculty`; faculty access is based on assigned subjects/sections, not a section subdomain.

### Authentication across subdomains

Use one Supabase Auth project and one identity per person. Do not create separate accounts per section.
- **Default session model:** Users sign in per subdomain (`a.classhub.in`, `b.classhub.in`, `c.classhub.in`, `classhub.in`). Auth cookies are host-only (`HttpOnly`, `Secure`, `SameSite=Lax`), preventing session leakage across hostnames.
- **Optional cross-subdomain sharing:** Shared `.classhub.in` cookies may only be enabled after explicit testing of cookie `Domain`, `SameSite`, CSRF protections, and Supabase SSR cookie handling across all four hostnames. Even with shared cookies, RLS and server-side membership checks remain the sole authorization boundary.

### DNS and deployment

- Configure the root domain and three subdomains in Vercel.
- Use a wildcard DNS record only if the hosting/domain provider supports the chosen configuration.
- Enable HTTPS for every hostname.
- Test host routing and authentication on all four hostnames before launch.
- Never infer a student's section solely from the URL.

---

## 4. Roles and authorization model

### Roles

1. `main_admin` — global platform administrator.
2. `cr_admin` — section-scoped administrator with explicit permissions.
3. `faculty` — assigned to subjects and sections.
4. `student` — belongs to one active section for the relevant academic term.

### Permission design

Do not use a single broad `is_admin` boolean. Use role membership plus scoped permissions.

Suggested permission keys:

- `section.view_roster` (view section student list; read-only)
- `section.manage_announcements`
- `section.manage_branding`
- `section.manage_materials`
- `section.review_assignments`
- `section.manage_timetable`
- `section.view_reports`
- `faculty.manage_subjects` (only through faculty assignment)
- `faculty.publish_materials`
- `faculty.create_assignments`
- `faculty.evaluate_submissions`
- `faculty.manage_timetable`

Main Admin has global authority.

**CR Admin constraints:** CR Admin permissions are strictly section-scoped (`scope_section_id IS NOT NULL`) and controlled exclusively by Main Admin. CRs may view their section's roster and perform approved academic coordination. CRs are **explicitly forbidden** from:
- Changing roll numbers or transferring students between sections
- Deleting user accounts
- Changing faculty-subject-section assignments
- Granting, elevating, or modifying their own or others' permissions
- Accessing objective assignment answer keys or other students' private submissions

**Faculty constraints:** Faculty access is strictly scoped to actual `faculty_subject_assignments` (`faculty_id`, `subject_id`, `section_id`, `academic_term_id`). Faculty can publish common materials across multiple assigned sections, but assignment grading is restricted to students targeted by that assignment (`assignment_section_targets` + `submissions.section_id`). Faculty cannot access unrelated subjects or unassigned sections.

**Student constraints:** Students can access their own active section's student-facing content (via `student_section_enrollments`) and their own submissions only.

### Security invariants & database hardening

- Every section-owned record has a `section_id`, or has an explicit target table linking it to sections.
- **Default-deny RLS:** Every table (including join tables like `*_section_targets`) has `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` enabled with explicit `USING` and `WITH CHECK` policies. No policy = zero access.
- **Explicit `GRANT` and `REVOKE`:** `REVOKE ALL ON ALL TABLES/FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;` and grant only minimal required privileges (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) to `authenticated` (gated by RLS) and `service_role`.
- **`SECURITY DEFINER` hardening:** All RLS helper functions must specify an explicit `OWNER`, set `SET search_path = public, pg_temp`, `REVOKE ALL FROM PUBLIC`, and `GRANT EXECUTE` only to `authenticated` (or `service_role` where privileged).
- Never rely on frontend hiding, route guards or URL slugs as the only access control.
- Never expose the Supabase `service_role` key to web or mobile clients.
- Use server/Edge Functions for privileged actions such as provisioning accounts, role changes, bulk imports, objective auto-grading, and sending notifications.
- Storage buckets have their own `storage.objects` RLS policies; table policies do not automatically protect files.
- Use audit logs for role changes, branding changes, enrollment transfers, material publication, assignment changes and timetable approvals.

### Roll-number login and atomic registration

Supabase Auth remains the sole password and session authority.
- **Never treat knowledge of a roll number as sufficient identity verification.**
- **Authoritative OTP-to-roll-number link:** When Main Admin imports `allowed_roll_numbers` from the official college registry, each row stores the institution-verified contact (`expected_email` and/or `expected_phone_e164`) alongside `roll_number`, `section_id`, and `academic_term_id`. For OTP-based registration, the server verifies the Supabase Auth OTP first (`email_confirmed_at` / `phone_confirmed_at` non-null) and requires that the verified contact **matches** `expected_email` / `expected_phone_e164` on that exact `allowed_roll_numbers` row. A verified personal contact cannot claim an unrelated roll number. If a registry row lacks pre-loaded contact details, OTP registration is disabled for that row and an admin-issued, single-use registration code is required.
- **Two-phase atomic claim with unique reservation token:** Because Supabase Auth (`auth.users`) is provisioned via GoTrue over HTTP outside a single Postgres transaction, registration uses a short-lived `claim_lock_token` (`uuid`, **30-second** max TTL) + compensating recovery:
  1. **Pre-lock Rate Limiting & OTP Verification:** Enforce per-IP sliding-window limits (max 5 attempts / 15 min) and exponential backoff per `(IP, roll_number)` at the edge/API layer *before* touching the database. For OTP flows, complete Supabase Auth OTP verification *first* so slow user input never holds a DB lock.
  2. **Atomic Lock Reservation (Postgres):** A server-only endpoint (`/api/auth/claim-roll`) runs:
     `UPDATE public.allowed_roll_numbers SET status = 'claiming', claim_lock_token = gen_random_uuid(), claim_lock_expires_at = now() + interval '30 seconds' WHERE roll_number = p_roll_number AND (status = 'pending' OR (status = 'claiming' AND claim_lock_expires_at < now())) AND (code_expires_at IS NULL OR code_expires_at > now()) RETURNING id, claim_lock_token, section_id, academic_term_id, expected_email, expected_phone_e164, registration_code_hash;`
  3. **Proof Verification & Immediate Release:** Verify `registration_code_hash` (constant-time) or match the verified OTP contact against `expected_email`/`expected_phone_e164`. On any mismatch or error, a `finally` block **immediately releases the lock** (`WHERE id = v_id AND status = 'claiming' AND claim_lock_token = v_token`), so failed attempts hold the row for milliseconds, preventing attacker lock-pinning.
  4. **Auth User Creation / Linking:** Create `auth.users` via Supabase Admin API (or bind the verified OTP `auth.uid()`). On failure, release the lock with `claim_lock_token = v_token`.
  5. **Atomic DB Finalization Transaction:** Update `allowed_roll_numbers` (`SET status = 'claimed', claimed_by = v_user_id, claimed_at = now(), claim_lock_token = NULL, claim_lock_expires_at = NULL WHERE id = v_id AND status = 'claiming' AND claim_lock_token = v_token AND claim_lock_expires_at >= now()`). If 0 rows update (e.g., reservation expired and was superseded), abort and compensate. Otherwise, insert `profiles`, `students`, `student_section_enrollments` (`status = 'active'`), `user_roles` (`student`), and `audit_logs`.
  6. **Compensation & Recovery:** If Step 5 fails after `auth.users` creation, delete the orphaned `auth.users` record (`admin.deleteUser`) and release the lock (if `claim_lock_token` still matches); if cleanup fails, log `registration_compensation_needed` in `audit_logs` for idempotent recovery.
- **Anti-DoS & Safe Retry:** Failed proof attempts throttle or block the **offending IP** only—they **never** revoke or lock out the legitimate student's `allowed_roll_numbers` row. Legitimate students on unthrottled IPs can retry immediately after any transient failure.
- **Indistinguishable Public Responses:** Invalid, expired, revoked, already-claimed, and wrong-proof attempts all return the exact same generic HTTP status and message so roll-number existence is never leaked.
- Do not store passwords in custom tables and do not create guessable fake email addresses as the only identity mechanism.
- Faculty accounts are invited/provisioned by Main Admin. CR Admin accounts are assigned by Main Admin. Never hardcode production admin credentials in source code.

### Complete 38-table & storage role/action matrix

*(Legend: **S**=SELECT, **I**=INSERT, **U**=UPDATE, **D**=DELETE, **`-`**=Denied. All `authenticated` access is gated by `ENABLE` + `FORCE ROW LEVEL SECURITY`.)*

| # | Table | `main_admin` | `cr_admin` (Own `scope_section_id`) | `faculty` (Assigned Subject+Section) | `student` (Active Enrollment / Own) |
|---|---|---|---|---|---|
| 1 | `profiles` | S,I,U,D (all) | S (own + section roster if `section.view_roster`), U (own: `display_name`, `phone`, `avatar_path`) | S (own + assigned students), U (own: `display_name`, `phone`, `avatar_path`) | S (own), U (own: `display_name`, `phone`, `avatar_path`) |
| 2 | `academic_terms` | S,I,U,D (all) | S (all) | S (all) | S (all) |
| 3 | `departments` | S,I,U,D (all) | S (all) | S (all) | S (all) |
| 4 | `sections` | S,I,U,D (all) | S (own) | S (assigned) | S (active/completed) |
| 5 | `students` | S,I,U,D (all) | S (own section active roster if `section.view_roster`) | S (assigned sections active roster) | S (own) |
| 6 | `student_section_enrollments` | S,I,U,D (all) | S (own section active roster if `section.view_roster`) | S (assigned sections active roster) | S (own history: `active`, `completed`, `transferred_out`) |
| 7 | `allowed_roll_numbers` | S,I,U,D (all; claim via `service_role`) | `-` | `-` | `-` |
| 8 | `faculty_profiles` | S,I,U,D (all) | S (own section's faculty) | S (own), U (own: `employee_code` immutable) | S (own section's faculty) |
| 9 | `user_roles` | S,I,U,D (all) | S (own) | S (own) | S (own) |
| 10 | `role_permissions` | S,I,U,D (all) | S (all) | S (all) | S (all) |
| 11 | `user_permission_overrides` | S,I,U,D (all) | S (own) | `-` | `-` |
| 12 | `faculty_subject_assignments` | S,I,U,D (all) | S (own section) | S (own) | S (own active/completed section) |
| 13 | `subjects` | S,I,U,D (all) | S (own section offerings) | S (assigned) | S (offered to active/completed section) |
| 14 | `subject_offerings` | S,I,U,D (all) | S (own section) | S (assigned) | S (active/completed section) |
| 15 | `syllabus_versions` | S,I,U,D (all) | S (own section) | S,I,U (`faculty.manage_subjects` on assigned) | S (published for active/completed section) |
| 16 | `modules` | S,I,U,D (all) | S (own section subjects) | S,I,U (`faculty.manage_subjects` on assigned) | S (active/completed section subjects) |
| 17 | `materials` | S,I,U,D (all) | S,U (`section.manage_materials` on targeted own section: coordination metadata only) | S,I,U,D (`faculty.publish_materials` on own/assigned) | S (published & targeted to active/completed section) |
| 18 | `material_section_targets` | S,I,U,D (all) | S (own section) | S,I,D (assigned `subject_id` + `section_id`) | S (active/completed `section_id`) |
| 19 | `announcements` | S,I,U,D (all) | S,I,U,D (`section.manage_announcements` for own section) | S,I,U,D (for assigned sections) | S (published & targeted to active/completed section) |
| 20 | `announcement_section_targets` | S,I,U,D (all) | S,I,D (`section.manage_announcements` for own section) | S,I,D (assigned `section_id`) | S (active/completed `section_id`) |
| 21 | `assignments` | S,I,U,D (all) | S (if `section.review_assignments`, targeted to own section) | S,I,U,D (`faculty.create_assignments` on assigned) | S (published & targeted to active/completed section) |
| 22 | `assignment_section_targets` | S,I,U,D (all) | S (own section if `section.review_assignments`) | S,I,U,D (assigned `subject_id` + `section_id`: deadlines/policies) | S (published & targeted to active/completed section) |
| 23 | `assignment_questions` | S,I,U,D (all) | S (targeted to own section if `section.review_assignments`) | S,I,U,D (own/assigned) | S (published & targeted to active/completed section) |
| 24 | `assignment_question_keys` | S,I,U,D (all) | **`-`** | S,I,U,D (own/assigned) | **`-`** |
| 25 | `submissions` | S,I,U,D (all) | **`-`** | S, U (assigned & targeted; **only** `total_marks`, `feedback`, `graded_by`, `graded_at`, `status`) | S (own), I (draft on active), U (own `draft`/`returned_for_revision`; **only** `status`, `submitted_at`) |
| 26 | `submission_answers` | S,I,U,D (all) | **`-`** | S, U (assigned & targeted; **only** `awarded_marks`, `feedback`) | S (own), I,U (own `draft`/`returned_for_revision`; **only** `text_answer`, `file_path`) |
| 27 | `submission_events` | S (all; immutable; I via trigger/`service_role`) | **`-`** | S (assigned & targeted; I via trigger) | S (own submissions; I via trigger) |
| 28 | `timetable_versions` | S,I,U,D (all) | S,I,U (`section.manage_timetable` on own section) | S,I,U (`faculty.manage_timetable` on assigned) | S (published for active/completed section) |
| 29 | `timetable_entries` | S,I,U,D (all) | S,I,U,D (`section.manage_timetable` on own section) | S,I,U,D (`faculty.manage_timetable` on assigned) | S (published for active/completed section) |
| 30 | `timetable_files` | S,I,U,D (all) | S,I,U,D (`section.manage_timetable` on own section) | S,I,U,D (`faculty.manage_timetable` on assigned) | S (published for active/completed section) |
| 31 | `timetable_requests` | S,I,U,D (all) | S (own section) | S, U (`status` on assigned requests) | `-` |
| 32 | `personal_timetable_entries` | `-` | S,I,U,D (own if student) | `-` | S,I,U,D (own `student_id`) |
| 33 | `section_branding` | S,I,U,D (all) | S,I,U (`section.manage_branding` on own section) | S (all) | S (all) |
| 34 | `notifications` | S,I,U,D (all) | S, U (`read_at` on own) | S, U (`read_at` on own) | S, U (`read_at` on own) |
| 35 | `notification_outbox` | S (`service_role` only; no client access) | `-` | `-` | `-` |
| 36 | `device_tokens` | S,D (all) | S,I,U,D (own `user_id`) | S,I,U,D (own `user_id`) | S,I,U,D (own `user_id`) |
| 37 | `user_notification_preferences` | S (all) | S,I,U (own `user_id`) | S,I,U (own `user_id`) | S,I,U (own `user_id`) |
| 38 | `audit_logs` | S (all; immutable; I via `service_role`/trigger) | `-` | `-` | `-` |
| — | `storage.objects` (metadata) | S (`section-branding`; I,U,D via server handler); S,I,U,D (4 private buckets) | S (`section-branding` own section if `section.manage_branding`; no direct client I,U,D); S on own section `learning-materials` & `official-timetables` | S,I,U,D (`learning-materials`, `official-timetables` for assigned; S on targeted `assignment-submissions`) | S (targeted `learning-materials`, published `official-timetables`); S,I,U,D (own `profile-avatars`, own open `assignment-submissions`); public URL downloads only for `section-branding` |

---

## 5. Database design

Use UUID primary keys, `created_at`/`updated_at` timestamps, foreign keys, indexes and database constraints. Use `timestamptz` for timestamps and store deadlines in UTC; display them in the user's local timezone (initial deployment: Asia/Kolkata).

### Identity and organisation

| Table | Important fields | Purpose |
|---|---|---|
| `profiles` | `id` (auth user FK), `display_name`, `phone`, `avatar_path`, `status` | Shared user profile |
| `academic_terms` | `id`, `name`, `starts_on`, `ends_on`, `is_active` | Semester/academic period |
| `departments` | `id`, `name`, `code` | Future multi-department support |
| `sections` | `id`, `department_id`, `academic_term_id`, `name`, `slug`, `is_active` | A, B, C section records |
| `students` | `id`, `profile_id`, `roll_number`, `status` | Student identity |
| `student_section_enrollments` | `id`, `student_id`, `section_id`, `academic_term_id`, `starts_on`, `ends_on`, `status`, `transfer_reason`, `created_by` | Explicit section & term enrollment history (`active`, `completed`, `transferred_out`, `withdrawn`) |
| `allowed_roll_numbers` | `id`, `roll_number`, `section_id`, `academic_term_id`, `expected_email`, `expected_phone_e164`, `registration_code_hash`, `code_expires_at`, `claim_lock_token`, `claim_lock_expires_at`, `claimed_by`, `claimed_at`, `status`, `import_batch_id` | Admin-controlled admission & one-time claim list (`pending`, `claiming`, `claimed`, `revoked`) |
| `faculty_profiles` | `id`, `profile_id`, `employee_code`, `status` | Faculty-specific profile |
| `user_roles` | `id`, `user_id`, `role`, `scope_section_id` nullable | Role assignments (`cr_admin` requires `scope_section_id NOT NULL`) |
| `role_permissions` | `id`, `role`, `permission_key` | Permission catalogue |
| `user_permission_overrides` | `id`, `user_id`, `section_id`, `permission_key`, `is_granted` | Explicit CR overrides |
| `faculty_subject_assignments` | `id`, `faculty_id`, `subject_id`, `section_id`, `academic_term_id` | Which faculty teaches which subject in which section |

Use a unique constraint on active student roll numbers for the relevant institution/term.

**Authoritative enrollment & historical access rules:**
- **Current active enrollment** is determined by `student_section_enrollments` where `status = 'active'` joined to an active `academic_terms` (`is_active = true`), enforced by `UNIQUE (student_id) WHERE status = 'active'`.
- **Section transfer (`status = 'transferred_out'`):** Main Admin atomically closes the prior row (`status = 'transferred_out'`, `ends_on = now()`, `transfer_reason`) and inserts a new `active` row. The student immediately loses access to the old section's live materials, announcements, timetables, and active assignments, while retaining **read-only** access to their own historical `submissions`, `submission_answers`, `submission_events`, and `student_section_enrollments` rows. The old section's CR loses roster visibility for the transferred student.
- **Term completion (`status = 'completed'`):** Term transition (Main Admin transaction) marks prior term enrollments `completed` (`ends_on = now()`), sets the old term `is_active = false`, activates the new term, and creates new `active` enrollments. Students retain **read-only** access to their own historical enrollments, submissions, and archived records from completed terms, while write/submission policies require an `active` enrollment.

### Subjects and learning resources

| Table | Important fields | Purpose |
|---|---|---|
| `subjects` | `id`, `code`, `name`, `description`, `department_id` | Subject catalogue |
| `subject_offerings` | `id`, `subject_id`, `section_id`, `academic_term_id` | Subject offered to a section |
| `syllabus_versions` | `id`, `subject_offering_id`, `version`, `file_path`, `status` | Versioned syllabus |
| `modules` | `id`, `subject_id`, `title`, `module_number`, `description` | Unit/module structure |
| `materials` | `id`, `subject_id`, `academic_term_id`, `module_id`, `uploaded_by`, `title`, `file_path`, `visibility`, `version`, `status` | Material metadata (`UNIQUE (id, subject_id, academic_term_id)`) |
| `material_section_targets` | `material_id`, `subject_id`, `section_id`, `academic_term_id` | Explicit target sections (`PK (material_id, section_id)`) |
| `announcements` | `id`, `academic_term_id`, `created_by`, `title`, `body`, `status`, `published_at` | Announcements (`UNIQUE (id, academic_term_id)`) |
| `announcement_section_targets` | `announcement_id`, `section_id`, `academic_term_id` | Announcement audience (`PK (announcement_id, section_id)`) |

A common resource is stored once and targeted to all relevant sections. Avoid creating three copies of the same file. Keep file metadata in PostgreSQL and the actual file in private Supabase Storage (except `section-branding`, which is public read-only).

**Target, subject-offering & term consistency:**
- **Rule:** Subject-bound resources (`materials` and `assignments`) **may NOT** target a section where their `subject_id` is not offered in that `academic_term_id` (enforced even for `main_admin` writes).
- **Database constraints:**
  - `subject_offerings` has `UNIQUE (subject_id, section_id, academic_term_id)` and composite FK `(section_id, academic_term_id) -> sections(id, academic_term_id)`.
  - `materials` and `assignments` each carry `UNIQUE (id, subject_id, academic_term_id)`.
  - `material_section_targets` carries `(material_id, subject_id, section_id, academic_term_id)` with composite FKs `(material_id, subject_id, academic_term_id) -> materials(id, subject_id, academic_term_id)` and `(subject_id, section_id, academic_term_id) -> subject_offerings(subject_id, section_id, academic_term_id)`.
  - `assignment_section_targets` carries `(assignment_id, subject_id, section_id, academic_term_id)` with composite FKs `(assignment_id, subject_id, academic_term_id) -> assignments(id, subject_id, academic_term_id)` and `(subject_id, section_id, academic_term_id) -> subject_offerings(subject_id, section_id, academic_term_id)`.
  - `announcement_section_targets` carries `(announcement_id, section_id, academic_term_id)` with composite FKs `(announcement_id, academic_term_id) -> announcements(id, academic_term_id)` and `(section_id, academic_term_id) -> sections(id, academic_term_id)`.
- Subject/section assignment authorization (`is_assigned_faculty(subject_id, section_id)`) and audience authorization are enforced by RLS `WITH CHECK`.

### Assignments and submissions

| Table | Important fields | Purpose |
|---|---|---|
| `assignments` | `id`, `subject_id`, `academic_term_id`, `created_by`, `title`, `instructions`, `status`, `published_at` | Assignment parent record (`UNIQUE (id, subject_id, academic_term_id)`) |
| `assignment_section_targets` | `assignment_id`, `subject_id`, `section_id`, `academic_term_id`, `opens_at`, `due_at`, `late_until`, `allow_late`, `allow_resubmission`, `max_attempts`, `marks_release_policy`, `marks_released_at` | Per-section availability, deadlines, resubmission & mark-release policy (`PK (assignment_id, section_id)`) |
| `assignment_questions` | `id`, `assignment_id`, `question_type`, `prompt`, `marks`, `sort_order`, `options_json` | Questions (`UNIQUE (id, assignment_id)`; safe for student/CR reads) |
| `assignment_question_keys` | `question_id` (PK/FK), `answer_key`, `grading_rubric` | Restricted objective answer keys (never readable by students or CRs) |
| `submissions` | `id`, `assignment_id`, `student_id`, `section_id`, `status`, `submitted_at`, `attempt_number`, `total_marks`, `feedback`, `graded_by`, `graded_at` | Student submission record (`UNIQUE (id, assignment_id)`, `UNIQUE (assignment_id, student_id, attempt_number)`) |
| `submission_answers` | `id`, `submission_id`, `assignment_id`, `question_id`, `text_answer`, `file_path`, `awarded_marks`, `feedback` | Online answer/file response (composite FKs to `submissions(id, assignment_id)` and `assignment_questions(id, assignment_id)`) |
| `submission_events` | `id`, `submission_id`, `event_type`, `actor_id`, `created_at`, `metadata` | Immutable submission history |

Assignment status: `draft`, `published`, `closed`, `evaluated`, `archived`.

Submission status: `draft`, `submitted`, `late`, `returned_for_revision`, `resubmitted`, `evaluated`.

Faculty can choose one common deadline or different deadlines per section. Keep deadline, late submission, resubmission (`allow_resubmission`, `max_attempts`), and mark-release policies (`immediate`, `after_evaluation`, `manual_release`) in `assignment_section_targets`, not in one assignment-level field.

**Database-enforced submission rules, transitions & concurrency:**
- **Resubmission attempt model:** Editing a `draft` or a faculty-returned submission (`status = 'returned_for_revision'`) updates that **same** attempt row (`returned_for_revision` -> `resubmitted`, no new attempt consumed). Submitting again after `submitted`/`late`/`evaluated` (when `allow_resubmission = true` and `attempt_number < max_attempts`) creates a **new `submissions` row** with `attempt_number = max + 1`.
- **Valid status transitions:**
  - Student: `draft` -> `submitted` | `late` (computed server-side from `due_at`/`late_until`); `returned_for_revision` -> `resubmitted`.
  - Faculty: `submitted` | `late` | `resubmitted` -> `evaluated` | `returned_for_revision`.
- **PostgreSQL enforcement (column grants + role-aware triggers):**
  - Column-level `GRANT UPDATE` on `submissions` (`status`, `total_marks`, `feedback`, `graded_by`, `graded_at`, `submitted_at`) and `submission_answers` (`text_answer`, `file_path`, `awarded_marks`, `feedback`) locks down `id`, `assignment_id`, `student_id`, `section_id`, `attempt_number`, `question_id`, and `created_at` for all `authenticated` users.
  - Role-aware `BEFORE UPDATE` triggers enforce field-level separation: students cannot alter grading fields (`total_marks`, `feedback`, `graded_by`, `graded_at`, `awarded_marks`) or set protected statuses; faculty can alter **only** grading fields and grading statuses on submissions targeted by an assignment they are assigned to (`faculty_subject_assignments` + `assignment_section_targets`). Every status/grade change appends an immutable `submission_events` row.
- **Concurrent attempt limits:** Enforced via `UNIQUE (assignment_id, student_id, attempt_number)` and a `BEFORE INSERT` trigger acquiring `pg_advisory_xact_lock(hashtext(assignment_id::text || ':' || student_id::text))` to serialize concurrent inserts, validate `allow_resubmission`, and enforce `attempt_number <= max_attempts`.

**Grading recommendation:** support both objective auto-grading (server-side only) and faculty manual grading. Objective answer keys live in `assignment_question_keys` and must never be sent to student or CR clients. Written answers are manually evaluated. Record all submission attempts and timestamps.

### Timetables

| Table | Important fields | Purpose |
|---|---|---|
| `timetable_versions` | `id`, `section_id`, `academic_term_id`, `created_by`, `status`, `version` | Official timetable version |
| `timetable_entries` | `id`, `timetable_version_id`, `subject_id`, `faculty_id`, `day_of_week`, `starts_at`, `ends_at`, `room` | Timetable builder entries |
| `timetable_files` | `id`, `timetable_version_id`, `file_path`, `file_type` | Uploaded PDF/image |
| `timetable_requests` | `id`, `section_id`, `requested_by`, `assigned_faculty_id`, `instructions`, `due_at`, `status` | Admin request workflow |
| `personal_timetable_entries` | `id`, `student_id`, `title`, `day_of_week`, `starts_at`, `ends_at`, `reminder_minutes`, `timezone` | Student's own schedule |

Official timetable workflow: `requested` → `in_progress` → `submitted_for_review` → `approved` or `changes_requested` → `published`.

### Branding, notifications and audit

| Table | Important fields | Purpose |
|---|---|---|
| `section_branding` | `section_id`, `banner_path`, `logo_path`, `accent_color`, `welcome_message`, `updated_by` | CR-customisable section identity |
| `notifications` | `id`, `user_id`, `type`, `title`, `body`, `deep_link`, `read_at`, `created_at` | In-app notification inbox |
| `notification_outbox` | `id`, `event_type`, `payload`, `status`, `attempts`, `next_attempt_at` | Reliable async delivery |
| `device_tokens` | `id`, `user_id`, `platform`, `push_token`, `last_seen_at`, `is_active` | Android/browser device registration |
| `user_notification_preferences` | `user_id` (PK/FK), `push_enabled`, `email_enabled`, `muted_types` | Per-user notification preferences |
| `audit_logs` | `id`, `actor_id`, `action`, `entity_type`, `entity_id`, `section_id`, `before_json`, `after_json`, `created_at` | Admin/security audit trail |

Add indexes for roll number, section, subject, assignment deadline, student submission, notification user/date, and foreign keys used in RLS policies.

---

## 6. Core workflows

### Student registration and enrollment

1. Main Admin imports or enters authorised roll numbers, section/term mappings, institution-verified contact details (`expected_email` / `expected_phone_e164`), and optional single-use registration codes (stored hashed).
2. Student enters roll number and completes **either** verified identity (email/phone OTP matching `expected_email`/`expected_phone_e164`) **or** the admin-issued single-use registration code. Knowledge of a roll number alone is never accepted.
3. Server enforces pre-lock IP rate limits, then executes the two-phase atomic claim using a short-lived `claim_lock_token` (`30s` TTL, `status = 'claiming'`), immediately releasing the lock in a `finally` block on any proof mismatch, and returning uniform responses so roll-number existence is never leaked.
4. After Auth user creation/linking, a single PostgreSQL transaction marks `allowed_roll_numbers` `claimed` (requiring matching `claim_lock_token` and non-expired TTL) and links `profiles`, `students`, `student_section_enrollments` (`status = 'active'`), and `user_roles` (`student`). Compensating cleanup handles partial failures.
5. Student sets a password through Supabase Auth and sees their own section portal and common resources.
6. Section transfers are performed exclusively by Main Admin: the prior `student_section_enrollments` row is closed (`transferred_out`, `ends_on`), a new `active` row is inserted, and an audit log entry is recorded.

### CR administration

1. Main Admin creates/invites a CR account.
2. Main Admin assigns the CR to exactly the intended section.
3. Main Admin grants a permission set.
4. CR can manage only permitted records in that section.
5. Main Admin can revoke permissions or replace the CR.
6. Every privileged change is audited.

### Faculty and common materials

1. Main Admin assigns faculty to subject offerings and sections.
2. Faculty uploads a material and selects target sections.
3. The file is stored once in private storage.
4. Metadata and target sections are saved in PostgreSQL.
5. Students in targeted sections can view/download it.
6. An outbox event triggers in-app and push notifications.
7. Replacing a resource creates a new version; old versions can be retained/archived.

### Assignment lifecycle

1. Faculty creates a draft assignment and questions.
2. Faculty chooses target sections.
3. Faculty configures each section's open time, deadline, late policy and resubmission policy.
4. Faculty publishes; students receive notifications.
5. Student saves draft answers and/or uploads files.
6. Student submits; server records a timestamp and immutable submission event.
7. Objective questions are auto-graded server-side; written responses are evaluated by faculty.
8. Faculty returns marks and feedback.
9. Student sees status and feedback.
10. Assignment is closed/archived according to policy.

### Timetable lifecycle

1. Admin creates a request for faculty, or faculty independently prepares an official timetable.
2. Faculty uses the timetable builder or uploads a PDF/image.
3. Faculty submits for review.
4. Admin approves or requests changes.
5. Approved version is published to the correct section.
6. Students receive notification.
7. Students can create independent personal timetable entries.

### Section branding

1. CR opens section settings.
2. CR submits a banner/logo to the trusted server-side upload handler (implemented in Phase 6 / Task G; until then, asset uploads remain unavailable).
3. Server verifies the caller (`getUser()` + `is_main_admin()` or `has_section_permission`), validates image magic bytes, dimensions and size, and writes to `section-branding` via `service_role`.
4. CR previews and publishes (`section_branding` metadata change is audited automatically).
5. Only that section's branding changes.
6. Main Admin can override or restore defaults.

---

## 7. File storage design

Split storage into a **public, read-only** branding bucket and **private** academic/personal buckets:

- `section-branding` (**public bucket for known-URL downloads only:** served via `/storage/v1/object/public/section-branding/...` without requiring `anon` SQL grants on `public.*` tables or an `anon` `SELECT` policy on `storage.objects`. Anonymous object listing is **denied**. Authenticated `main_admin` and authorized `cr_admin` (`section.manage_branding`) may list (`SELECT`) objects for their permitted sections. Both `authenticated` and `anon` clients have **no direct `INSERT`, `UPDATE`, or `DELETE` policies** for this bucket; writes, replacements, and deletions use a future trusted server handler in Phase 6 / Task G that verifies the caller and validates image bytes and dimensions. Until that handler is implemented, asset uploads remain unavailable.)
- `learning-materials` (**private**)
- `assignment-submissions` (**private**)
- `official-timetables` (**private**)
- `profile-avatars` (**private**)

Storage object paths should be predictable but not treated as security. Example:

`section-id/subject-id/material-id/version-1.pdf`

**Database-relationship file authorization:** Never authorize file access solely from client-supplied path segments. `storage.objects` RLS policies and server-side signed-URL endpoints must join the object key (`name`) against authoritative database records (`section_branding`, `materials` + `material_section_targets`, `submissions` + `assignment_section_targets`, `timetable_versions`, `profiles`). Student submissions are private to the owning student and authorised faculty for that assignment's targeted section.

**Validation split:**
- **Bucket configuration:** Enforces public vs. private visibility, hard `file_size_limit`, and coarse `allowed_mime_types`.
- **Trusted server-side validator:** Enforces magic-byte inspection, extension-to-MIME matching, image dimension bounds (branding/avatars), filename sanitization, and DB record ownership before issuing signed upload/download URLs.

---

## 8. Notification architecture

Use an outbox pattern:

1. A database transaction creates/updates the academic record and inserts an outbox event.
2. An Edge Function or scheduled worker claims pending events.
3. It resolves the correct audience from section targets and user/device tokens.
4. It creates in-app notification records.
5. It sends push notifications to eligible devices.
6. It records success/failure and retries temporary failures with backoff.
7. The UI deep-links to the relevant assignment/material/timetable.

Notification delivery is best-effort; the in-app notification inbox is the durable record. Respect device permissions and provide per-user notification preferences. Do not send one notification per student from the browser client.

---

## 9. Monorepo structure

Use `pnpm` workspaces and Turborepo (or a simple pnpm workspace if the monorepo tooling becomes distracting).

```text
classhub/
├── apps/
│   ├── web/                       # Next.js web app
│   │   ├── app/
│   │   │   ├── (public)/
│   │   │   ├── (auth)/
│   │   │   ├── admin/
│   │   │   ├── faculty/
│   │   │   └── section/
│   │   ├── components/
│   │   ├── features/
│   │   └── middleware.ts          # Host/section resolution only, not authorization
│   └── mobile/                    # Expo React Native app
│       ├── app/
│       ├── components/
│       └── features/
├── packages/
│   ├── shared/                    # Domain logic, Zod schemas
│   ├── types/                     # Shared TypeScript types
│   ├── api/                       # Typed API/query helpers
│   └── config/                    # Shared lint/TS config
├── supabase/
│   ├── migrations/
│   ├── functions/
│   ├── tests/
│   └── seed/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── SECURITY.md
│   ├── PERMISSIONS.md
│   └── ROADMAP.md
├── .env.example
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

Keep feature modules separated: `auth`, `users`, `sections`, `subjects`, `materials`, `announcements`, `assignments`, `timetables`, `notifications`, `branding`, `audit`.

---

## 10. Web and mobile UI map

### Web

**Main Admin**
- Overview and activity
- Sections and student registry
- Faculty and subject assignments
- CR accounts and permissions
- Global announcements
- Timetable requests and approvals
- Audit log and system settings

**CR Admin**
- Section dashboard
- Student list (only if permitted)
- Section announcements
- Section materials coordination
- Assignment/timetable monitoring
- Branding editor
- Permission-limited settings

**Faculty**
- Assigned subjects
- Syllabus and modules
- Material library
- Assignment builder
- Submission review and grading
- Timetable builder/request tasks

**Student**
- Home dashboard
- Subjects and modules
- Materials
- Assignments and submissions
- Official timetable
- Personal timetable
- Notifications
- Profile/settings

### Android

Bottom navigation:
1. Home
2. Subjects
3. Assignments
4. Timetable
5. Profile

Notifications are accessible from the header. Faculty can switch to a faculty workspace if they also use the app. The Android app should not try to reproduce every admin-heavy web workflow in the first release.

### Design system

- Dark Premium and Light Minimal themes.
- Shared typography, spacing, components and status colours.
- Section branding affects banner, logo and accent colour only.
- CRs cannot replace global ClassHub navigation or security-related UI.
- Accessible contrast, keyboard support on web, responsive layouts and loading/empty/error states.
- Mobile-first student workflows.

---

## 11. Testing and quality gates

Do not accept an Antigravity task as complete merely because it generated code. Require test output and inspect diffs.

### Required tests

**Authentication & Registration**
- Student cannot register with an unauthorised roll number or without verified identity / single-use registration code.
- Duplicate roll number and concurrent race-condition claims are rejected atomically.
- Disabled users cannot sign in/use protected data.
- Registration and recovery endpoints return uniform responses and never leak whether a roll number exists.

**Section isolation & Privilege Escalation**
- Section A student cannot read/update Section B records (`student_section_enrollments` enforced).
- Section A CR cannot manage Section B branding, view Section B roster, or modify any student roll numbers/transfers/accounts/faculty assignments/own permissions.
- Forged IDs, manipulated `section_id` payloads, and unauthorised `UPDATE`s are rejected by `WITH CHECK` RLS.
- Faculty can access only assigned `faculty_subject_assignments` (subjects/sections) and grade only students targeted by the assignment.
- Main Admin can access all sections.
- Changing the hostname, using an unallowlisted hostname, or altering request payloads does not bypass RLS.
- Cross-subdomain cookie/session isolation is verified across all four hostnames.

**Assignments**
- Section-specific deadlines, late policies, resubmission limits (`max_attempts`), and mark-release policies are enforced at DB/server level.
- Students cannot submit for another student.
- Students and CR Admins cannot view objective answer keys (`assignment_question_keys`).
- Closed assignments reject submissions unless policy permits late work.

**Storage & Pre-Login Branding**
- `public.get_public_section_branding(p_slug)` returns only public branding fields (`section_id`, `section_name`, `section_slug`, `accent_color`, `welcome_message`, `banner_path`, `logo_path`) for allowlisted active slugs (`'a'`, `'b'`, `'c'`), returns 0 rows for unallowlisted/inactive slugs, and cannot be used by `anon` to query `public.sections`, `public.section_branding`, or any student/section data.
- A known `section-branding` public URL (`/storage/v1/object/public/section-branding/...`) is accessible without authentication.
- Anonymous object listing (Storage list API and `anon` `SELECT` on `storage.objects`) and anonymous upload/replace/delete on `section-branding` are denied.
- Private submissions cannot be fetched by unauthorised users.
- Material visibility matches target sections.
- Expired signed URLs stop working.

**Notifications**
- Correct audience receives notification.
- Duplicate events do not create duplicate notifications.
- Failed push delivery can be retried.
- Clicking notification opens the intended record.

**UI**
- All role dashboards work on mobile and desktop.
- Dark/light theme works.
- Subdomains resolve to the correct section.
- Accessible forms, validation, empty states and error handling.

### Tools & Authenticated JWT RLS Test Design

- **Unit/integration:** Vitest.
- **Web browser E2E:** Playwright.
- **Database/RLS (`pgTAP`):** Tests impersonate seeded authenticated identities (`main_admin_1`, `cr_admin_a`, `cr_admin_b`, `faculty_math_ab`, `student_a1`, `student_a2`, `student_b1`, `student_transferred`, `disabled_student`) using `ROLE authenticated` and realistic `request.jwt.claims` (`sub`, `role = 'authenticated'`, `email`, `app_metadata`)—never `postgres` or `service_role`—with positive and negative assertions across all 38 `public.*` tables and `storage.objects`. Unauthenticated CDN reads on `/storage/v1/object/public/section-branding/...` are tested separately from `anon` SQL privilege denial.
- **Mobile:** Expo development build and physical Android device testing.
- **CI:** lint, typecheck, unit tests, database tests and build.

---

## 12. Release plan

### Release 0 — Architecture and foundation
- Create repository and workspace.
- Add project rules and architecture docs.
- Create Supabase project and migration workflow.
- Define schema and RLS tests.
- Establish design tokens and route structure.

### Release 1 — Secure core
- Auth and profiles.
- Main Admin provisioning.
- Section registry and roll-number import.
- CR assignment and granular permissions.
- Section subdomain routing.
- Audit logs.

### Release 2 — Academic content
- Subjects and syllabus.
- Modules and materials.
- Shared/section-specific resource targeting.
- Announcements and in-app notifications.

### Release 3 — Assignments
- Assignment builder and section deadlines.
- Online answers and file uploads.
- Submission receipts and history.
- Manual and objective grading.
- Feedback and resubmission controls.

### Release 4 — Timetables and branding
- Official timetable builder and uploads.
- Faculty request/approval workflow.
- Personal timetable.
- Section banner/logo customisation.

### Release 5 — Android app
- Student login and dashboard.
- Subjects/materials.
- Assignments/submissions.
- Timetable.
- Push notifications.
- Faculty mobile features as needed.

### Release 6 — Hardening and launch
- Security tests and permission review.
- Backup/restore drill.
- Performance and accessibility checks.
- Pilot with a small group from each section.
- Fix issues before opening to all 240 students.

---

## 13. Antigravity working agreement

Use Antigravity as an engineering agent, not an unrestricted code generator.

1. Start each milestone by asking for a plan and affected files.
2. Ask it to inspect the current repository before editing.
3. Require approval before destructive commands, database resets, migrations against production, secret changes, deployments or external account actions.
4. Never paste production secrets into prompts or commit `.env` files.
5. Ask for small, reviewable changes.
6. Require tests and a summary of changed files after each task.
7. Review diffs before accepting.
8. Keep this document and the other architecture documents in the repository as the source of truth.
9. Do not allow agents to invent schema fields or bypass RLS to make a demo work.
10. Use local Supabase and test data before production.

---

## 14. First Antigravity prompt — planning only

Paste this into a new Antigravity workspace after opening the empty `classhub` project folder:

> You are the lead software architect for ClassHub, a real academic management platform. Read `docs/ARCHITECTURE.md` and treat it as the product and architecture source of truth.
>
> This task is **planning only**. Do not create application code, install dependencies, run migrations, create cloud resources or deploy anything.
>
> First inspect the repository. Then produce:
> 1. A proposed monorepo setup using pnpm workspaces, Next.js + TypeScript for web, and Expo + React Native + TypeScript for Android.
> 2. A dependency plan with reasons and compatibility checks. Do not guess package versions; identify current stable versions from official documentation when online research is available.
> 3. A phased implementation plan, broken into small tasks.
> 4. A database ER diagram and proposed Supabase migrations, including foreign keys, indexes, constraints and RLS policy strategy.
> 5. A role/permission matrix for Main Admin, CR Admin, faculty and student.
> 6. A threat model focused on cross-section data leakage, account provisioning, file storage and assignment submissions.
> 7. A testing plan for RLS and section isolation.
> 8. A list of unresolved decisions and risks.
>
> Important constraints:
> - One Supabase project and one database.
> - Three section subdomains; hostname routing is not authorization.
> - Every section-owned row and storage object must be protected by server-side authorization and RLS.
> - Never expose the service-role key to client applications.
> - Students have explicit section mappings; roll-number ranges are only an import convenience.
> - Faculty access is based on assigned subjects and sections.
> - CR permissions are granular and section-scoped.
> - Shared materials are stored once and targeted to sections.
> - Assignment deadlines are configured per section.
> - The Android and web clients share the backend and shared validation/domain logic.
>
> Return the plan and wait for my approval before making changes.

---

## 15. Subsequent Antigravity task prompts

Use one prompt at a time, only after approving the previous milestone.

### Task A — Repository foundation

> Implement only the approved monorepo foundation. Set up pnpm workspaces, shared TypeScript configuration, Next.js web app, Expo Android app, linting, formatting, environment templates and README. Do not create production database schema or auth flows yet. Run lint, typecheck and both app builds. Report all changed files and commands.

### Task B — Supabase schema and security

> Implement the approved Supabase schema as ordered migrations. Include constraints, indexes, helper functions and RLS policies. Add tests proving Section A users cannot access Section B data, CR permissions are section-scoped, faculty access is assignment-scoped, and Main Admin has global access. Do not use service-role credentials in client code. Run tests against a local Supabase instance. Do not reset or modify any remote/production database.

### Task C — Authentication and provisioning

> Implement authentication using Supabase Auth. Add secure student roll-number lookup/provisioning linked to verified identity, faculty invitation, Main Admin provisioning, section mapping, session handling and protected routes. Do not store passwords or recovery secrets in application tables. Add tests for unauthorised roll numbers, duplicate registration, disabled users and cross-section access.

### Task D — Web portal shell

> Implement the responsive web application shell and role-based navigation. Add Main Admin, CR Admin, faculty and student dashboard layouts. Resolve section context from the hostname, but enforce all access through backend/RLS. Add dark/light themes and section branding display. Use realistic loading, empty, error and permission-denied states. Do not implement all academic features in this task.

### Task E — Academic modules

> Implement subjects, syllabus, modules, materials and announcements according to the approved schema. Support common resources targeted to all sections and section-specific resources. Use private Storage buckets and matching Storage RLS. Add tests for upload permissions, target visibility and file access.

### Task F — Assignments

> Implement assignment drafts, publication, section-specific deadlines, late policies, online answers, file uploads, submission receipts, attempt history, objective auto-grading on the server, manual grading and faculty feedback. Never expose answer keys to students. Add tests for deadline enforcement, resubmission and student ownership.

### Task G — Timetables, notifications and branding

> Implement official timetable builder and file upload, request/approval workflow, student personal timetable, section branding editor, notification outbox, in-app inbox and push delivery integration. Ensure retries are idempotent and notification audiences are derived from authorised section targets.

### Task H — Android app

> Implement the Expo Android app using the same Supabase backend and shared domain/validation packages. Add student login, home, subjects, materials, assignments, submissions, timetable, profile and push notification handling. Add faculty features only where agreed. Test on an Android development build and document build steps.

### Task I — Pre-launch audit

> Perform a security and quality review. Attempt cross-section access using direct URL changes, altered IDs, storage paths and API calls. Verify RLS, role permissions, file privacy, notification audiences, auth recovery and audit logs. Run lint, typecheck, unit, database and E2E tests. Do not deploy or modify production resources. Report blockers separately from non-blocking improvements.

---

## 16. Decisions to confirm before production

These are not blockers for initial architecture, but they must be agreed before launch:

- Exact official domain and ownership.
- Actual roll-number list and section mappings.
- Verified identity/recovery method approved by the college.
- Who can create/edit subjects and academic terms.
- Whether CRs can manage student lists or only academic coordination.
- Late submission and resubmission defaults.
- Grading scale and whether marks are visible immediately.
- Data retention and backup policy.
- Whether faculty need full mobile app access or only selected features.
- College approval for student data and document hosting.

**Do not enter real student information until access policies, privacy expectations and recovery workflows have been reviewed.**

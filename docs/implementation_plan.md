# ClassHub — Reconciled Composite FKs, Public Bucket & Authenticated RLS Test Design

> [!NOTE]
> **Status:** Architecture Refinement Only (no code, migrations, commands, or cloud resources).  
> **Authoritative Source of Truth:** [architecture.md](file:///c:/Users/MAHESH/Downloads/classhub/docs/architecture.md)

---

## 1. Complete Composite Foreign Key Reconciliation

Every composite FK is backed by an explicit `UNIQUE` (or `PK`) constraint on the parent table and matching columns on the child table:

| Child Table & Columns | Parent Table & Referenced Unique Constraint | Consistency Mechanism |
|---|---|---|
| `student_section_enrollments (section_id, academic_term_id)` | `sections (id, academic_term_id)` via `UNIQUE (id, academic_term_id)` | `main_admin` supplies both; DB rejects cross-term section mismatches. |
| `allowed_roll_numbers (section_id, academic_term_id)` | `sections (id, academic_term_id)` via `UNIQUE (id, academic_term_id)` | `main_admin` import supplies both; `UNIQUE (roll_number, academic_term_id)` prevents term duplicates. |
| `subject_offerings (section_id, academic_term_id)` | `sections (id, academic_term_id)` via `UNIQUE (id, academic_term_id)` | `main_admin` supplies both; `UNIQUE (subject_id, section_id, academic_term_id)` prevents duplicate offerings. |
| `faculty_subject_assignments (subject_id, section_id, academic_term_id)` | `subject_offerings (subject_id, section_id, academic_term_id)` via `UNIQUE (subject_id, section_id, academic_term_id)` | Guarantees faculty can only be assigned to subjects actually offered to that section in that term. |
| `timetable_versions (section_id, academic_term_id)` | `sections (id, academic_term_id)` via `UNIQUE (id, academic_term_id)` | Guarantees timetable versions match the section's active term. |
| `material_section_targets (material_id, subject_id, academic_term_id)` | `materials (id, subject_id, academic_term_id)` via `UNIQUE (id, subject_id, academic_term_id)` | Binds the target row to the material's exact `subject_id` and `academic_term_id`. |
| `material_section_targets (subject_id, section_id, academic_term_id)` | `subject_offerings (subject_id, section_id, academic_term_id)` via `UNIQUE (subject_id, section_id, academic_term_id)` | **Prevents targeting sections where the subject is not offered** (even for `main_admin` writes) and enforces term consistency. |
| `announcement_section_targets (announcement_id, academic_term_id)` | `announcements (id, academic_term_id)` via `UNIQUE (id, academic_term_id)` | Both `announcements` and `announcement_section_targets` carry `academic_term_id`. |
| `announcement_section_targets (section_id, academic_term_id)` | `sections (id, academic_term_id)` via `UNIQUE (id, academic_term_id)` | Guarantees announcements only target sections in the same academic term. |
| `assignment_section_targets (assignment_id, subject_id, academic_term_id)` | `assignments (id, subject_id, academic_term_id)` via `UNIQUE (id, subject_id, academic_term_id)` | Binds the target row to the assignment's exact `subject_id` and `academic_term_id`. |
| `assignment_section_targets (subject_id, section_id, academic_term_id)` | `subject_offerings (subject_id, section_id, academic_term_id)` via `UNIQUE (subject_id, section_id, academic_term_id)` | **Prevents targeting sections where the subject is not offered** (even for `main_admin` writes) and enforces term consistency; `PK (assignment_id, section_id)`. |
| `submissions (assignment_id, section_id)` | `assignment_section_targets (assignment_id, section_id)` via `PK (assignment_id, section_id)` | Guarantees a student can only submit for a section explicitly targeted by that assignment. |
| `submission_answers (submission_id, assignment_id)` | `submissions (id, assignment_id)` via `UNIQUE (id, assignment_id)` | `submission_answers` carries `assignment_id` (populated/validated from parent `submissions` on insert; locked immutable by column `GRANT`). |
| `submission_answers (question_id, assignment_id)` | `assignment_questions (id, assignment_id)` via `UNIQUE (id, assignment_id)` | Guarantees an answer can never reference a question from a different assignment. |

---

## 2. Public `section-branding` Bucket vs. SQL Table Grants & Authenticated RLS

- **Public Known-URL Downloads (Zero `anon` SQL or `storage.objects` `SELECT` Grants):**
  - `section-branding` is configured as a Supabase Storage **public bucket** (`public = true`), allowing unauthenticated visitors on `a/b/c.classhub.in` to download known branding URLs via `/storage/v1/object/public/section-branding/...`.
  - All 38 `public.*` application tables retain `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;`. Unauthenticated visitors have **zero** SQL access to `public.*` tables.
  - **No `anon` `SELECT` policy on `storage.objects`:** Removing any `anon` `SELECT` policy ensures anonymous callers **cannot list** objects in `section-branding` (or any private bucket).
- **Restricted Listing, Upload, Replace & Delete:**
  - `SELECT` (listing), `INSERT` (upload), `UPDATE` (replace), and `DELETE` on `storage.objects` for `section-branding` require `role = 'authenticated'` AND `is_main_admin() OR has_section_permission(section_id, 'section.manage_branding')` verified against `public.section_branding` (with `SELECT` also permitted for authenticated portal members where needed, or handled via `section_branding` metadata).
- **Pre-Login Section Branding RPC (`public.get_public_section_branding`):**
  - **Signature:** `public.get_public_section_branding(p_slug text) RETURNS TABLE (section_id uuid, section_name text, section_slug text, accent_color text, welcome_message text, banner_path text, logo_path text)`
  - **Allowlist & Query:** Validates `p_slug IN ('a', 'b', 'c')` (returns 0 rows otherwise). Executes a `STABLE`, read-only, schema-qualified query against `public.sections s` (`s.slug = p_slug AND s.is_active = true`) joined to `public.academic_terms t` (`t.is_active = true`) and `LEFT JOIN public.section_branding sb ON sb.section_id = s.id`.
  - **Security:** `SECURITY DEFINER`, `OWNER TO postgres`, `SET search_path = public, pg_temp`, `REVOKE ALL ON FUNCTION public.get_public_section_branding(text) FROM PUBLIC`, `GRANT EXECUTE ON FUNCTION public.get_public_section_branding(text) TO anon, authenticated`. Never exposes `service_role` to the browser.
- **Test Separation:**
  - **Unauthenticated HTTP/Storage & RPC checks:**
    - Verify `anon` calling `public.get_public_section_branding('a')` returns only the 7 public branding fields for active Section A; calling with `'z'`, `NULL`, or inactive slug returns 0 rows; `anon` direct `SELECT` on `public.sections`, `public.section_branding`, `public.students`, `public.student_section_enrollments`, and `public.profiles` is denied (`permission denied`).
    - Verify `GET /storage/v1/object/public/section-branding/<known-path>` succeeds (`200`), while anonymous object listing (`POST /storage/v1/object/list/section-branding` and `anon` `SELECT` on `storage.objects`), anonymous upload/replace/delete, `anon` SQL queries on all 38 `public.*` tables, and private bucket reads are all **denied** (`401`/`403`/0 rows).
  - **Authenticated RLS tests (`pgTAP`):** Run exclusively with `authenticated` JWT claims across all 38 tables and `storage.objects`.

---

## 3. Authenticated JWT-Based RLS Test Architecture (38 Tables + `storage.objects`)

### Seeded Test Identities & Realistic JWT Claims
Each `pgTAP` test impersonates a real seeded user by setting `ROLE authenticated` and `SET LOCAL request.jwt.claims = '{"sub": "<uuid>", "role": "authenticated", "email": "...", "app_metadata": {"provider": "email"}}'` (never using `postgres` or `service_role` for policy assertions):

- `main_admin_1`: `user_roles.role = 'main_admin'`
- `cr_admin_a`: `user_roles.role = 'cr_admin'`, `scope_section_id = sec_a` (with `section.view_roster`, `section.manage_branding`, `section.manage_announcements`)
- `cr_admin_b`: `user_roles.role = 'cr_admin'`, `scope_section_id = sec_b`
- `faculty_math_ab`: `faculty_subject_assignments` for `Math` in `sec_a` & `sec_b` (NOT `sec_c`, NOT `Physics`)
- `student_a1`, `student_a2`: active `student_section_enrollments` in `sec_a`
- `student_b1`: active `student_section_enrollments` in `sec_b`
- `student_transferred`: `transferred_out` from `sec_a`, `active` in `sec_c`
- `disabled_student`: `profiles.status = 'disabled'`

### Positive & Negative Test Matrix Coverage (All 38 Tables + `storage.objects`)
For every one of the 38 `public.*` tables and `storage.objects`, the suite executes:
1. **Structural check:** `FORCE ROW LEVEL SECURITY` enabled; `anon`/`PUBLIC` have 0 privileges on `public.*`.
2. **Positive role checks:** Each authorised identity (`main_admin_1`, `cr_admin_a`, `faculty_math_ab`, `student_a1`) can perform its allowed `SELECT`/`INSERT`/`UPDATE`/`DELETE` on its own scoped rows.
3. **Negative cross-section & privilege checks:**
   - `student_a1` reading/mutating `sec_b` rows (`sections`, `materials`, `material_section_targets`, `announcements`, `announcement_section_targets`, `assignments`, `assignment_section_targets`, `timetable_*`, `student_section_enrollments`) -> 0 rows / RLS error.
   - `student_a1` reading `student_a2`'s `submissions`, `submission_answers`, `submission_events`, `personal_timetable_entries`, `notifications`, `device_tokens`, `user_notification_preferences` -> 0 rows.
   - `student_a1` & `cr_admin_a` reading `assignment_question_keys`, `allowed_roll_numbers`, `notification_outbox`, `audit_logs` -> 0 rows / permission denied.
   - `cr_admin_a` mutating `sec_b` branding/announcements, or mutating `user_roles`, `user_permission_overrides`, `student_section_enrollments`, `faculty_subject_assignments`, `submissions` -> denied.
   - `faculty_math_ab` reading/grading `sec_c` or `Physics` assignments/submissions -> 0 rows / denied.
   - `disabled_student` querying any protected table -> 0 rows (`is_active_user() = false`).
   - `student_transferred` querying `sec_a` live materials/assignments -> 0 rows; querying own historical `sec_a` `submissions` -> allowed (read-only).
   - `storage.objects` tests: `student_a1` cannot read `sec_b` `learning-materials` or `student_a2` `assignment-submissions`; `cr_admin_a` cannot write `sec_b` `section-branding`.

---

## 4. Remaining Schema Contradictions / Unresolved Decisions

1. **Primary Student Verification Channel:** Confirm institutional email OTP vs. SMS/phone OTP vs. admin-issued single-use registration codes (or supporting both).
2. **Grading Defaults:** Confirm grading scale (points vs. percentage/letter) and default `marks_release_policy` (`immediate`, `after_evaluation`, or `manual_release`).
3. **Faculty Mobile Scope:** Confirm whether faculty need grading/material upload on Android in Release 5 or read-only/announcement access.
4. **Cross-Subdomain Cookie Sharing:** Confirm independent per-subdomain sign-in for launch (recommended) vs. shared `.classhub.in` SSO.

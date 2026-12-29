# ClassHub — Current Progress & Next Steps (AI / ChatGPT Handoff)

**Date:** 2026-12-27  
**Workspace:** `c:\Users\MAHESH\Downloads\classhub`  
**Local Supabase Project ID:** `classhub` (Docker local stack only; **no hosted Supabase project has been linked or contacted**)  
**Authoritative Architecture Source of Truth:** `docs/architecture.md`

---

## 1. Project Overview & Core Constraints

ClassHub is a multi-section academic management platform for **3 CSE (AI & ML) sections (~240 students)**, CR Admins, faculty, and a Main Admin, sharing one backend:
- **Web (`apps/web` / `@classhub/web`):** Next.js 16 (App Router, TypeScript, Tailwind CSS) with 4 hostnames (`classhub.in` + `a/b/c.classhub.in`).
- **Android (`apps/mobile` / `@classhub/mobile`):** Expo SDK 58 (React Native `0.88.2`, React `19.3.0`, Expo Router, TypeScript).
- **Shared Packages:** `@classhub/config`, `@classhub/types`, `@classhub/shared` (Zod), `@classhub/api`.
- **Backend:** Supabase (Auth, PostgreSQL 17, Storage, Edge Functions).

### Hard Rules & Security Invariants
1. **Host-based routing is NOT authorization:** `a/b/c.classhub.in` only selects section context; PostgreSQL Row Level Security (`ENABLE` + `FORCE ROW LEVEL SECURITY`) enforces all access.
2. **Default-deny database privileges:** `REVOKE ALL` on `public` schema, tables, sequences, and functions; `ALTER DEFAULT PRIVILEGES FOR ROLE postgres` revokes future table/sequence/function privileges from `PUBLIC`, `anon`, and `authenticated`. `supabase/config.jsonc` sets `api.auto_expose_new_tables = false`.
3. **No `service_role` key in browser or mobile code:** Server-only `service_role` operations must first verify the caller with `supabase.auth.getUser()` and check `is_main_admin()` (or relevant permission) in the caller's authenticated context.
4. **No Turborepo, no `node-linker=hoisted`, no manual Metro `watchFolders`:** Uses `pnpm` workspaces (`pnpm@11.25.0`, Node `v24.21.0`) with default isolated dependencies and standard `expo/metro-config`.

---

## 2. What Is Completed & Verified

### Phase 0 — Monorepo Foundation (Complete & Verified)
- Root `package.json` (`classhub`), `pnpm-workspace.yaml`, `.gitignore` (ignores `.env*` except `!.env.example`, ignores `supabase/.temp/`), `.env.example`, `README.md`, `pnpm-lock.yaml`.
- Shared packages: `packages/config`, `packages/types`, `packages/shared`, `packages/api`.
- Buildable shells: `apps/web` (Next.js `16.5.3`) and `apps/mobile` (Expo `58.1.5`).
- Verified passing: `corepack pnpm install`, `expo-doctor` (20/20), `pnpm -r --if-present lint`, `pnpm -r --if-present typecheck`, `pnpm --filter @classhub/web build`, and `expo export --platform android`.

### Local Supabase CLI Setup (Complete)
- `supabase@3.8.0` installed as exact-version root `devDependency`.
- `supabase/config.jsonc` initialized (`project_id: "classhub"`, `api.auto_expose_new_tables: false`, `db.seed.enabled: false`).
- Ports: API `54321`, DB `54322`, Shadow DB `54320`, Studio `54323`, Local SMTP `54324`.

### Phase 1A — Identity, Terms, Sections, Roles & Enrollment Core (Applied & Validated Locally: 36/36 `pgTAP` tests passed)
- **Migrations:**
  - `supabase/migrations/20261226000100_phase1a_core_schema.sql`: `pgcrypto`, enums (`app_role`, `user_status`, `enrollment_status`), `set_updated_at()`, and 9 tables with `ENABLE` + `FORCE ROW LEVEL SECURITY` (`academic_terms`, `departments`, `sections`, `profiles`, `students`, `student_section_enrollments`, `user_roles`, `role_permissions`, `user_permission_overrides`).
  - `supabase/migrations/20261226000200_phase1a_helpers_grants_rls.sql`: Schema/default-privilege revocations, 7 `STABLE SECURITY DEFINER` helpers (`is_active_user`, `is_main_admin`, `is_cr_for_section`, `has_section_permission`, `current_student_id`, `current_active_section_id`, `has_historical_enrollment`), explicit `authenticated` and minimal `service_role` grants, column-level `UPDATE` lock on `profiles`, and RLS policies.
- **Tests:** `supabase/tests/0001_phase1a_rls_and_constraints.sql` (36 assertions — **passed locally**).

---

## 3. What Is Drafted & Pending Local Validation (Phase 1B)

The following Phase 1B migrations and `pgTAP` test files have been **drafted and reviewed**, and are **waiting to be applied and tested against the local Supabase Docker stack** (`supabase db reset` / `supabase test db` — **not** against any hosted database):

### Task 1B-1 — `allowed_roll_numbers` & `audit_logs`
- **Migration:** `supabase/migrations/20261226000300_phase1b1_roll_numbers_and_audit.sql`
  - Enums: `roll_claim_status` (`pending`, `claiming`, `claimed`, `revoked`), `audit_actor_type` (`user`, `system`, `anonymous`).
  - `allowed_roll_numbers`: Zero browser/mobile client grants or policies (server-only `service_role` access with no `DELETE` and column-scoped `UPDATE`). Enforces composite FK `(section_id, academic_term_id) -> sections(id, academic_term_id)`, `UNIQUE (roll_number, academic_term_id)`, verification factor `CHECK`, `claiming` lock `CHECK`, and `revoked` history preservation (`claimed_by`/`claimed_at` preserved on post-claim revocation).
  - `audit_logs`: Append-only (`prevent_audit_logs_mutation()` trigger blocking `UPDATE`/`DELETE`), nullable `actor_id` constrained by `actor_type`, `entity_id text`, defense-in-depth `CHECK` blocking 8 top-level secret keys (`registration_code_hash`, `expected_email`, `expected_phone_e164`, `claim_lock_token`, `password`, `otp`, `token`, `secret`), `service_role` `INSERT`-only, and `authenticated` `SELECT` gated by `is_main_admin()`.
- **Tests:** `supabase/tests/0002_phase1b1_roll_numbers_and_audit.sql` (48 assertions).

### Task 1B-2 — `faculty_profiles` & `current_faculty_id()`
- **Migration:** `supabase/migrations/20261226000400_phase1b2_faculty_profiles.sql`
  - `faculty_profiles` (`profile_id` `UNIQUE`, `employee_code` `UNIQUE`, `status`), `ENABLE` + `FORCE ROW LEVEL SECURITY`, `authenticated` grants (`SELECT`, `INSERT`, `UPDATE`, `DELETE` gated by RLS; zero `service_role` grant).
  - `current_faculty_id()` (`STABLE`, `SECURITY DEFINER`, `OWNER postgres`, `SET search_path = public, pg_temp`, `GRANT EXECUTE TO authenticated` only).
  - `SELECT` limited to `is_main_admin()` or active self (`profile_id = auth.uid() AND status = 'active' AND is_active_user()`); `INSERT`/`UPDATE`/`DELETE` limited to `is_main_admin()`.
- **Tests:** `supabase/tests/0003_phase1b2_faculty_profiles.sql` (27 assertions).

### Task 1B-3 — `section_branding`, Pre-Login RPC & `section-branding` Storage Bucket
- **Migration:** `supabase/migrations/20261226000500_phase1b3_section_branding.sql`
  - `section_branding`: Exact two-segment same-section path `CHECK` (`<section_uuid>/<filename>`), `set_section_branding_updated_by()` anti-forgery trigger (`NEW.updated_by := auth.uid()`), and fail-closed `audit_section_branding_changes()` `AFTER` trigger (`SECURITY DEFINER`, `OWNER postgres`, branching on `TG_OP`, logging only 5 allowlisted fields).
  - `get_public_section_branding(p_slug text)`: Allowlisted `'a' | 'b' | 'c'`, `LEFT JOIN` returning 7 public fields with `NULL` branding values when no `section_branding` row exists, `GRANT EXECUTE TO anon, authenticated`.
  - `section-branding` Storage bucket (`public = true`, 2 MiB, `image/png`, `image/jpeg`, `image/webp`), `storage_branding_section_id(text)` (`IMMUTABLE`, `SECURITY INVOKER`, canonical `8-4-4-4-12` UUID regex, `GRANT EXECUTE TO authenticated`), and `storage.objects` `SELECT` policy for `main_admin` + authorized CRs. **No `authenticated` or `anon` `INSERT`/`UPDATE`/`DELETE` policies** — asset writes/replaces/deletes are server-only and deferred to Phase 6 / Task G.
- **Tests:** `supabase/tests/0004_phase1b3_section_branding.sql` (43 assertions; HTTP delete authorization noted as an HTTP-level check because Supabase blocks direct SQL `DELETE` on `storage.objects`).

---

## 4. Exact Next Steps (In Order)

### Immediate Next Step: Validate Phase 1B Locally
1. Ensure Docker Desktop is running and local Supabase is started:
   ```bash
   corepack pnpm exec supabase start
   ```
2. Apply the Phase 1B migrations (`1B-1`, `1B-2`, `1B-3`) locally via reset and run all 4 `pgTAP` test suites:
   ```bash
   corepack pnpm exec supabase db reset
   corepack pnpm exec supabase test db
   ```
   Expected: **154 total assertions pass** (`36 + 48 + 27 + 43 = 154`) with 0 failures.
3. Separately verify the HTTP Storage rules against the local Storage API (`http://127.0.0.1:54321`):
   - `GET /storage/v1/object/public/section-branding/<known-path>` returns `200` without auth.
   - Anonymous `POST /storage/v1/object/list/section-branding` and unauthorized `DELETE` via Storage HTTP API are denied.

### Subsequent Phase 1 Milestones (Database & RLS)
- **Phase 1C — Subjects, Offerings, Faculty Assignments, Materials & Announcements:**
  - Tables: `subjects`, `subject_offerings`, `faculty_subject_assignments` (composite FK to `subject_offerings`), `syllabus_versions`, `modules`, `materials`, `material_section_targets` (composite FKs to `materials` and `subject_offerings` so materials cannot target sections where the subject is not offered), `announcements`, `announcement_section_targets`.
  - Helper: `is_assigned_faculty(p_subject_id, p_section_id)` + widening `faculty_profiles`/`students`/`student_section_enrollments` `SELECT` policies for assigned faculty.
- **Phase 1D — Assignments, Answer Keys & Submissions:**
  - Tables: `assignments`, `assignment_section_targets` (per-section deadlines, late/resubmission/marks-release policies, composite FK to `subject_offerings`), `assignment_questions`, `assignment_question_keys` (inaccessible to students & CRs), `submissions`, `submission_answers`, `submission_events`.
  - DB enforcement: column-level `GRANT UPDATE`, role-aware `BEFORE UPDATE` immutability triggers, and `pg_advisory_xact_lock` `BEFORE INSERT` trigger for concurrent attempt limits.
- **Phase 1E — Timetables, Notifications & Remaining Storage Buckets:**
  - Tables: `timetable_versions`, `timetable_entries`, `timetable_files`, `timetable_requests`, `personal_timetable_entries`, `notifications`, `notification_outbox`, `device_tokens`, `user_notification_preferences`.
  - Private Storage buckets & `storage.objects` RLS: `learning-materials`, `assignment-submissions`, `official-timetables`, `profile-avatars`.

### Remaining Product Phases (After Phase 1 Database & RLS)
- **Phase 2 (Task C):** Authentication, two-phase atomic roll-number claim endpoint (`/api/auth/claim-roll` with 30s `claim_lock_token`, pre-lock IP rate limits, OTP-to-`expected_email`/`phone` matching, and compensating cleanup), Main Admin / Faculty / CR provisioning.
- **Phase 3 (Task D):** Next.js web portal shell, allowlisted subdomain routing (`middleware.ts`), Dark Premium / Light Minimal themes, role dashboards.
- **Phase 4 (Task E):** Academic modules, multi-section materials, announcements, notification outbox Edge Function.
- **Phase 5 (Task F):** Assignment builder, submissions, server-side objective auto-grading, manual grading.
- **Phase 6 (Task G):** Timetables & trusted server-side `section-branding` upload/replace/delete handler (with magic-byte and dimension validation).
- **Phase 7 (Task H):** Expo Android app (5-tab student UI, EAS build, FCM push).
- **Phase 8 (Task I):** Security/cross-section penetration audit, backup/restore drill, pilot rollout before 240-student launch.

---

## 5. Remaining Unresolved Product Decisions (Confirm Before Phase 2+)

1. **Primary Student Verification Channel:** Institutional email OTP vs. SMS/phone OTP vs. admin-issued single-use registration codes (or supporting both).
2. **Grading Defaults:** Grading scale (points vs. percentage/letter) and default `marks_release_policy` (`immediate`, `after_evaluation`, or `manual_release`).
3. **Faculty Mobile Scope:** Full grading/material upload vs. read-only/announcements on Android in Phase 7.
4. **Cross-Subdomain Cookie Sharing:** Independent per-subdomain sign-in (recommended default) vs. shared `.classhub.in` SSO.

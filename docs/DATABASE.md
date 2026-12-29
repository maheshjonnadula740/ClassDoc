# ClassHub — Database Reference (`docs/DATABASE.md`)

This document tracks the implemented PostgreSQL schema, constraints, helper functions, and RLS security model across Phase 1 migrations.

---

## Implemented Migrations (Phases 1 & 2A — Locally Validated)

1. **`20261226000100_phase1a_core_schema.sql`** — `pgcrypto`, `app_role`, `user_status`, `enrollment_status`, `academic_terms`, `departments`, `sections`, `profiles`, `students`, `student_section_enrollments`, `user_roles`, `role_permissions`, `user_permission_overrides`.
2. **`20261226000200_phase1a_helpers_grants_rls.sql`** — Schema/default-privilege revocations (`FOR ROLE postgres`), 7 `SECURITY DEFINER` helpers, explicit `authenticated` & `service_role` grants, RLS policies.
3. **`20261226000300_phase1b1_roll_numbers_and_audit.sql`** — `roll_claim_status`, `audit_actor_type`, `allowed_roll_numbers` (server-only via `service_role`), `audit_logs` (append-only, Main Admin `SELECT`).
4. **`20261226000400_phase1b2_faculty_profiles.sql`** — `faculty_profiles`, `current_faculty_id()`.
5. **`20261226000500_phase1b3_section_branding.sql`** — `section_branding`, `set_section_branding_updated_by()`, `audit_section_branding_changes()`, `get_public_section_branding(text)`, `section-branding` public Storage bucket, `storage_branding_section_id(text)`.
6. **`20261228000100_phase1c_subjects_resources_announcements.sql`** — `publish_status`, `subjects`, `subject_offerings`, `faculty_subject_assignments`, `syllabus_versions`, `modules`, `materials`, `material_section_targets`, `announcements`, `announcement_section_targets`, faculty RLS helpers, and updated roster/section `SELECT` policies.
7. **`20261228000200_phase1d_assignments_and_submissions.sql`** — `assignment_status`, `submission_status`, `question_type`, `marks_release_policy` (reuses `public.audit_actor_type`), `assignments`, `assignment_section_targets`, `assignment_questions`, `assignment_question_keys`, `submissions`, `submission_answers`, `submission_grades`, `submission_answer_grades`, `submission_events`, submission lifecycle triggers, and RLS policies.
8. **`20261228000300_phase1e_timetables_notifications_storage.sql`** — `timetable_version_status`, `timetable_request_status`, `outbox_status`, `device_platform`, `timetable_versions`, `timetable_entries`, `timetable_files`, `timetable_requests`, `personal_timetable_entries`, `notifications`, `notification_outbox`, `device_tokens`, `user_notification_preferences`, `register_device_token()`, transactional request-version sync & cancellation triggers, outbox `claim_token` lease/retry triggers, and 4 private Storage buckets (`learning-materials`, `assignment-submissions`, `official-timetables`, `profile-avatars`) with DB-relationship-backed `SELECT` RLS.

9. **`20261228000400_phase2_auth_provisioning_rpcs.sql`** — Phase 2A authentication & provisioning: `classhub_bootstrap` / `classhub_ops_admin` (`NOINHERIT`) roles, `auth_rate_limits`, `auth_reconciliation_queue`, `auth_cleanup_fences`, `faculty_invitations`, `approved_institutional_domains`, and 15 `SECURITY DEFINER` (`OWNER postgres`, `SET search_path = ''`) RPCs including `reserve_roll_number_claim`, `extend_roll_number_claim_lock`, `release_roll_number_claim`, `finalize_roll_number_claim`, `check_and_increment_auth_rate_limit`, `cleanup_expired_auth_rate_limits`, `provision_faculty_account`, `assign_cr_admin`, `accept_faculty_invitation`, `enqueue_auth_reconciliation`, `attach_auth_user_to_claim_intent`, `process_auth_reconciliation_step`, `discover_orphaned_auth_users`, `bootstrap_main_admin`, and `resolve_dead_letter_reconciliation`.

---

## Phase 1C Tables & Relationships

| Table | Key Relationships & Constraints | Purpose |
|---|---|---|
| `subjects` | `department_id -> departments(id)`, `UNIQUE (code)` | Term-reusable subject catalogue |
| `subject_offerings` | `(section_id, academic_term_id) -> sections(id, academic_term_id)`, `UNIQUE (subject_id, section_id, academic_term_id)` | Binds a subject to a section and academic term without duplicates |
| `faculty_subject_assignments` | `(subject_id, section_id, academic_term_id) -> subject_offerings(subject_id, section_id, academic_term_id)`, `faculty_id -> faculty_profiles(id)`, `UNIQUE (faculty_id, subject_id, section_id, academic_term_id)` | Authorizes faculty for specific offered `(subject, section, term)` tuples |
| `syllabus_versions` | `subject_offering_id -> subject_offerings(id)`, `UNIQUE (subject_offering_id, version)`, partial unique `WHERE status = 'published'` | Versioned syllabi preserving historical versions (`draft`, `published`, `archived`) |
| `modules` | `subject_id -> subjects(id)`, `syllabus_version_id -> syllabus_versions(id)` (nullable), `UNIQUE (subject_id, module_number)`, `UNIQUE (id, subject_id)` | Course units/modules |
| `materials` | `subject_id -> subjects(id)`, `academic_term_id -> academic_terms(id)`, `(module_id, subject_id) -> modules(id, subject_id)`, `UNIQUE (id, subject_id, academic_term_id)` | Learning material metadata (`draft`, `published`, `archived`) |
| `material_section_targets` | `PK (material_id, section_id)`, `(material_id, subject_id, academic_term_id) -> materials(...)`, `(subject_id, section_id, academic_term_id) -> subject_offerings(...)` | Targets materials only to sections where the subject is offered in that term |
| `announcements` | `academic_term_id -> academic_terms(id)`, `created_by -> profiles(id)`, `UNIQUE (id, academic_term_id)` | Global (`is_global = true`, Main Admin only) or section-targeted announcements |
| `announcement_section_targets` | `PK (announcement_id, section_id)`, `(announcement_id, academic_term_id) -> announcements(...)`, `(section_id, academic_term_id) -> sections(...)` | Section-scoped announcement audience |

---

## Phase 1C Helper Functions

All Phase 1C `SECURITY DEFINER` helpers are `STABLE`, owned by `postgres`, use `SET search_path = public, pg_temp`, revoke `EXECUTE` from `PUBLIC, anon, service_role`, and grant `EXECUTE` only to `authenticated`:
- `public.is_assigned_faculty(p_subject_id uuid, p_section_id uuid) -> boolean`
- `public.is_assigned_faculty_for_subject(p_subject_id uuid) -> boolean`
- `public.is_assigned_faculty_in_section(p_section_id uuid) -> boolean`
- `public.has_faculty_permission(p_perm text) -> boolean`
- `public.is_material_published(p_material_id uuid) -> boolean`
- `public.is_material_uploader(p_material_id uuid) -> boolean`
- `public.is_announcement_published(p_announcement_id uuid) -> boolean`
- `public.is_announcement_editable_by_caller(p_announcement_id uuid) -> boolean`
- `public.is_announcement_author(p_announcement_id uuid) -> boolean`

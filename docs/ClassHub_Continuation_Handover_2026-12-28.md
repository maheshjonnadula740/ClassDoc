# ClassHub — Project Continuation Handover
**Prepared:** 28 December 2026  
**Purpose:** Give the next ChatGPT conversation enough context to continue reviewing and building ClassHub without repeating earlier decisions or accidentally skipping approval gates.

---

## 1. How to use this handover

This document is the continuation context for the next ChatGPT conversation. Read it before recommending or performing the next step.

### Working rules
- Work on **one bounded milestone at a time**.
- Antigravity is the coding/planning agent. The user brings its plans, reports, and source files to ChatGPT for independent review.
- ChatGPT must critically review plans, reports, and code; do not accept Antigravity's report as proof that the implementation is correct.
- Clearly distinguish:
  - what Antigravity **reports** it ran,
  - what ChatGPT actually inspected,
  - what has or has not been independently verified.
- Antigravity planning comes first; ChatGPT reviews; implementation starts only after the user's explicit approval.
- **Phase 1E implementation has been explicitly approved for implementation**, but its final review/approval is still pending.
- Do not connect to, reset, migrate, or deploy to any hosted Supabase project without explicit user approval. All database work so far is local only.
- Keep Antigravity prompts compact. Do not repeat all project rules unnecessarily.
- Explain decisions in beginner-friendly language. The user prefers small milestones and clear next steps.
- Never imply that a local test proves production readiness.
- Do not start Phase 2 until Phase 1E is reviewed and approved.
- Avoid addressing the user by name.

---

## 2. Product overview

**ClassHub** is a college academic-management platform for three CSE (AI & ML) sections: A, B, and C, with approximately 240 students total.

### Core architecture
- One product and one shared backend/database/auth/storage system.
- Three section portals/subdomains for A, B, and C.
- Hostname/subdomain routing is presentation/navigation only; it is **not authorization**.
- Database membership, role permissions, assignment scope, and PostgreSQL Row Level Security (RLS) determine access.
- Web application: Next.js App Router, TypeScript, Tailwind.
- Android application: Expo / React Native.
- Backend: Supabase Auth, PostgreSQL, Storage, and later Edge Functions.
- Monorepo managed with pnpm.

### Roles and access model
- **Main Admin:** global control across all sections.
- **CR Admin:** one per section, with granular permissions scoped to that section.
- **Faculty:** only assigned subjects, sections, and eligible operations.
- **Students:** access limited to their own identity, enrollment, submissions, grades, notifications, and personal data.

Important CR restrictions:
- Cannot transfer students.
- Cannot alter roll numbers.
- Cannot delete accounts.
- Cannot change faculty assignments.
- Cannot grant themselves permissions.
- Cannot access private submissions or answer keys by default.

Faculty restrictions:
- Only assigned subjects/sections.
- Can grade only eligible submissions from assigned sections.
- Sensitive grading actions require `faculty.evaluate_submissions`.

### Security principles
- RLS on every application table; use both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
- Default-deny grants and default privileges.
- Storage buckets private except the specifically public section-branding assets.
- Storage authorization must derive from database relationships, never merely from a supplied section ID or hostname.
- No service-role key in browser/mobile clients.
- Server-side service-role handlers must authenticate the caller with `supabase.auth.getUser()` and verify the required database permission/ownership before privileged operations.
- Do not store plaintext passwords, OTPs, or reusable secrets.
- Student roll-number claiming must be atomic and one-time, and must not reveal whether a roll number exists.
- Store timestamps in UTC; display in `Asia/Kolkata`.
- Signed URLs should be short-lived and issued only after a server-side database authorization check.

---

## 3. Stack and local development environment

Workspace path reported by the user:
`C:\Users\MAHESH\Downloads\classhub`

Known stack:
- Next.js 16 App Router, TypeScript, Tailwind.
- Expo SDK 58, React Native 0.88.2, React 19.3.
- Supabase PostgreSQL 17.
- pnpm monorepo.
- Local Supabase project ID: `classhub`.
- Local Supabase API: `http://127.0.0.1:54321`.
- Local Supabase DB: `127.0.0.1:54322`.

Project-specific constraints:
- `api.auto_expose_new_tables=false`.
- Do not introduce Turborepo, hoisted dependency changes, or manual Metro `watchFolders` workarounds.
- Preserve pnpm isolated dependency behavior.
- Existing migrations should be immutable; add new migrations rather than editing historical migrations.
- No hosted Supabase project has been contacted in the reported work.

---

## 4. Roadmap and status

| Phase | Scope | Status |
|---|---|---|
| Phase 0 | Repository/monorepo foundation | Complete |
| Phase 1A | Core identity, roles, sections, permissions | Complete |
| Phase 1B | Roll-number allowlist, audit, faculty profile, branding | Complete |
| Phase 1C | Subjects, offerings, faculty assignments, learning resources, announcements | Complete |
| Phase 1D | Assignments, answer keys, submissions, grading | Complete and approved |
| Phase 1E | Timetables, notifications/outbox, device tokens, private storage buckets | Implemented; correction report received; final source review pending |
| Phase 2 | Authentication and provisioning | Not started; planning required |
| Phase 3 | Web shell and section subdomains | Not started |
| Phase 4 | Learning content workflows | Not started |
| Phase 5 | Assignment workflows/UI | Not started |
| Phase 6 | Timetables and branding UI | Not started |
| Phase 7 | Android application | Not started |
| Phase 8 | Security hardening and pilot | Not started |

The progress document `PROGRESS_AND_NEXT_STEPS.md` (dated 27 Dec 2026) was the newer progress source compared with the earlier handover document. The architecture source of truth is `docs/architecture.md`.

---

## 5. Completed database phases

### Phase 0 — repository foundation
Reported complete and verified:
- pnpm workspace and shared packages/configuration.
- Web and mobile application shells.
- Lint, typecheck, build, Expo doctor, and Expo export checks passed.

### Phase 1A — core schema and security
Core tables:
- `academic_terms`
- `departments`
- `sections`
- `profiles`
- `students`
- `student_section_enrollments`
- `user_roles`
- `role_permissions`
- `user_permission_overrides`

Reported:
- Seven security-definer helper functions.
- RLS and explicit grants.
- pgTAP: 36/36 passed.

### Phase 1B — supporting identity and branding
Sub-milestones:
1. `allowed_roll_numbers`, `audit_logs` — 48 tests.
2. `faculty_profiles`, `current_faculty_id()` — 27 tests.
3. `section_branding`, pre-login branding RPC, public branding bucket — 43 tests after correction.

Reported aggregate Phase 1A–1B: 154/154 pgTAP assertions passed.

Storage HTTP checks reported for the public branding bucket:
- Service-role upload and public GET succeeded.
- Anonymous list was rejected/returned no objects.
- Anonymous upload and single delete denied.
- Anonymous batch delete returned HTTP 200 with an empty result; object remained intact.
- Cleanup succeeded.
- Cross-section CR/Main Admin JWT checks were deferred to a later security audit.

### Phase 1C — subjects, resources, announcements
Migration:
`20261228000100_phase1c_subjects_resources_announcements.sql`

Test:
`0005_phase1c_subjects_resources_announcements.sql`

Nine tables:
- `subjects`
- `subject_offerings`
- `faculty_subject_assignments`
- `syllabus_versions`
- `modules`
- `materials`
- `material_section_targets`
- `announcements`
- `announcement_section_targets`

Reported:
- RLS ENABLE + FORCE and explicit grants/revokes.
- Helper functions for assignment checks and parent lookups to avoid RLS recursion.
- A mutual RLS recursion error (`42P17`) between parent content and target tables was found and corrected with SECURITY DEFINER parent lookup helpers.
- Phase 1A/1B policies were extended through the new Phase 1C migration; historical migrations were not edited.
- Phase 1C tests: 45.
- Aggregate phases 1A–1C: 199/199 passed.

### Phase 1D — assignments, answer keys, submissions, grading
Migration:
`20261228000200_phase1d_assignments_and_submissions.sql`

Test:
`0006_phase1d_assignments_and_submissions.sql`

Nine tables:
- `assignments`
- `assignment_section_targets`
- `assignment_questions`
- `assignment_question_keys`
- `submissions`
- `submission_answers`
- `submission_grades`
- `submission_answer_grades`
- `submission_events`

Four enums:
- `assignment_status`
- `submission_status`
- `question_type`
- `marks_release_policy`

Important implementation features:
- Shared assignment ownership checks through `can_faculty_modify_shared_assignment(uuid)` and `can_faculty_modify_question(uuid)`.
- Per-section target controls and faculty assignment scoping.
- Answer keys hidden from students and CR Admins.
- Student-owned submissions and answer visibility restrictions.
- Students see grades only when the configured release policy permits.
- Draft submissions do not consume attempts; advisory transaction locking prevents duplicate active drafts.
- Returned-for-revision submissions can be resubmitted as the same attempt.
- Submission events are append-only.
- Column-scoped grants and triggers protect submission status, answers, grading, identity, transitions, actor stamps, and grading stamps.

A security gap was found during review: faculty status transitions to `evaluated` or `returned_for_revision` did not require `faculty.evaluate_submissions` in both the RLS policy and trigger. Antigravity corrected both. Source review confirmed the permission check in the trigger and both `USING` and `WITH CHECK` sides of the RLS policy. Grade insert/update policies also require the permission and assignment scope.

Reported final Phase 1D validation:
- Local database reset passed.
- Full pgTAP suite: 257/257 passed.
- Phase 1D: 58/58 passed.
- No hosted Supabase contact.
- Phase 1D was approved after source review and reported local tests.
- A minor test-report discrepancy was noted: a correction report's prose count of added assertions and one test-section comment did not precisely match the apparent assertion count. This did not change the reported passing total or approval decision.

---

## 6. Phase 1E — approved design and intended scope

Phase 1E was planned, reviewed through multiple corrections, and the user explicitly approved implementation. It covers:

### Timetables
- Official timetable versions.
- Builder entries.
- Uploaded PDF/image metadata.
- Main Admin-to-Faculty timetable requests explicitly linked to resulting timetable versions.
- Student personal timetable entries.

### Notifications
- Durable in-app notification inbox.
- Reliable asynchronous outbox queue.
- Claim-token lease ownership, retry, crash recovery, and dead-letter handling.
- Device tokens.
- User notification preferences.

### Private Storage buckets
Four private buckets:
1. `learning-materials`
2. `assignment-submissions`
3. `official-timetables`
4. `profile-avatars`

Out of scope for Phase 1E:
- Edge Function outbox worker.
- Next.js upload/signed-URL route handlers.
- Web or Android UI.
- Expo push delivery.

### Phase 1E migration and test
Migration:
`20261228000300_phase1e_timetables_notifications_storage.sql`

Test:
`0007_phase1e_timetables_notifications_storage.sql`

The initial implementation was reviewed and two corrections were requested:
1. Service-role device-token deactivation was blocked by the owner-stamping trigger.
2. Timetable synchronization used a caller-settable custom PostgreSQL GUC (`classhub.syncing_timetable`) as an internal authorization signal.

Antigravity has now reported that these corrections have been implemented and locally validated. The revised source files have **not yet been uploaded to ChatGPT for final source inspection**.

---

## 7. Phase 1E design details to preserve during review

### 7.1 Enums
- `timetable_version_status`: `draft`, `submitted_for_review`, `approved`, `changes_requested`, `published`, `archived`
- `timetable_request_status`: `requested`, `in_progress`, `submitted_for_review`, `approved`, `changes_requested`, `cancelled`
- `outbox_status`: `pending`, `processing`, `sent`, `failed`, `dead_letter`
- `device_platform`: `android`, `web`

### 7.2 Timetable tables and integrity
1. `timetable_versions`
   - Section and academic-term scope.
   - Creator stamped by trigger.
   - Positive version number.
   - Approval/publication metadata.
   - Composite FK to section/term.
   - Unique `(id, section_id, academic_term_id)`.
   - Unique section/term/version.
   - Partial unique index for one published timetable per section/term.

2. `timetable_entries`
   - References version, section, term, subject, optional faculty, day/time/room.
   - Composite FKs ensure the version and subject offering belong to the same section/term.
   - Faculty assignment must match subject/section/term when faculty is present.
   - Required NOT NULL fields include timetable version, section, term, subject, weekday, start, and end.

3. `timetable_files`
   - Links uploaded timetable file metadata to a timetable version.

4. `timetable_requests`
   - Section/term, requester, assigned faculty, optional unique resulting version, instructions, due date, status.
   - Requester stamped by trigger.
   - Composite FK guarantees linked resulting version belongs to the same section/term.
   - Faculty eligibility requires active faculty profile and at least one faculty subject assignment for that faculty/section/term.

5. `personal_timetable_entries`
   - Student, title, weekday, times, reminder, timezone.
   - Student ID unconditionally stamped using `current_student_id()`; NULL rejected.
   - Required fields NOT NULL, timezone defaults/uses `Asia/Kolkata`.
   - Student-only RLS.

### 7.3 Timetable version workflow
- `draft -> submitted_for_review`: Main Admin, CR Admin for own section with `section.manage_timetable`, or assigned faculty with `faculty.manage_timetable`.
- `submitted_for_review -> approved` or `changes_requested`: Main Admin only.
- `changes_requested -> draft` or `submitted_for_review`: Main Admin, scoped CR Admin, or assigned faculty.
- `approved -> published`: Main Admin only.
- `published -> archived`: Main Admin only.
- `archived` is terminal.
- Delete is permitted only for `draft` and `changes_requested`; submitted, approved, published, and archived versions cannot be deleted, including by Main Admin.
- Entries/files are mutable only while parent version is `draft` or `changes_requested`.

### 7.4 Timetable request workflow and synchronization
- `requested -> in_progress`: assigned faculty or Main Admin.
- `in_progress -> submitted_for_review`: assigned faculty or Main Admin; requires resulting version.
- `submitted_for_review -> approved` or `changes_requested`: Main Admin.
- `changes_requested -> in_progress` or `submitted_for_review`: assigned faculty or Main Admin; submission requires resulting version.
- `requested`, `in_progress`, `submitted_for_review`, or `changes_requested -> cancelled`: Main Admin only.
- `approved` and `cancelled` are terminal.
- CR Admin can only read requests in their own section.
- Linked version must match request section and term. It need not have been created by the same faculty member.

Required consistency:
- Request `submitted_for_review` ↔ version `submitted_for_review`.
- Request `changes_requested` ↔ version `changes_requested`.
- Request `approved` ↔ version `approved`.
- When request is cancelled:
  - If linked version is `submitted_for_review`, atomically move it to `changes_requested` to unlock entries.
  - If linked version is `draft` or `changes_requested`, leave it unchanged.
- Request/version synchronization is transactional.
- Deferred constraint triggers validate the relationship at commit.
- Recursion must be prevented safely.
- Tests should cover sync transitions, approval metadata, cancellation unlocking, draft preservation, unauthorized cancellation, and deferred mismatch failure.

### 7.5 Notifications and outbox
`notifications`:
- Authenticated users can SELECT their own rows and update only read state.
- Service role inserts.

`notification_outbox`:
- No authenticated user privileges.
- Service role SELECT/INSERT/UPDATE.
- `idempotency_key` is NOT NULL and unique.
- Payload must be a JSON object.
- Attempt counters and max-attempt constraints.
- `processing` state requires claim token and lock expiry.
- Pending/failed rows can be claimed; expired processing rows can be reclaimed with a new token.
- Claim uses `FOR UPDATE SKIP LOCKED`.
- Lease duration was designed as five minutes.
- Attempts increment on claim.
- Expired rows at max attempts move to `dead_letter`.
- A stale worker must not complete/fail a row after another worker has reclaimed it; worker UPDATE must include row ID and matching claim token.
- The actual worker is out of scope for Phase 1E, so token-conditional completion must be honored by the future worker implementation.

`device_tokens`:
- User, platform, push token, last seen, active.
- Unique platform/token globally.
- Authenticated user can SELECT/INSERT/UPDATE allowed fields/DELETE own token rows under RLS.
- Ownership and platform/token are immutable to authenticated users.
- `register_device_token(p_platform, p_push_token)` is SECURITY DEFINER with fixed search path, executable by authenticated only; verifies active user and upserts/rebinds token to `auth.uid()`.
- Service role has SELECT and UPDATE only on `is_active` to deactivate dead tokens.

`user_notification_preferences`:
- User ID primary key, push/email toggles, muted types.
- Trigger stamps user ID from authenticated identity.
- Authenticated user accesses own row.
- Service role is SELECT-only, so the future worker can respect preferences.

### 7.6 Storage configuration and authorization
All four buckets are private.

| Bucket | Max size | Allowed types | Intended object path |
|---|---:|---|---|
| `learning-materials` | 25 MiB | PDF, DOCX, PPTX, PNG, JPEG, WebP | `<section_id>/<subject_id>/<material_id>/v<version>-<uuid>.<ext>` |
| `assignment-submissions` | 20 MiB | PDF, DOCX, ZIP, PNG, JPEG, WebP | `<section_id>/<assignment_id>/<student_id>/<submission_id>/<question_id>-<uuid>.<ext>` |
| `official-timetables` | 10 MiB | PDF, PNG, JPEG | `<section_id>/<academic_term_id>/<timetable_version_id>/<uuid>.<ext>` |
| `profile-avatars` | 2 MiB | PNG, JPEG, WebP | `<user_id>/<uuid>.<ext>` |

Storage policy design:
- `storage.objects` authenticated SELECT only; no authenticated direct writes.
- Service role handles server-side writes/deletes.
- SELECT authorization derives from database joins:
  - learning materials through material and section-target relationships,
  - assignment submissions through submission/answer ownership and assignment scope,
  - official timetables through timetable files/versions and section membership,
  - avatars through profile avatar path,
  - section-branding objects through branding records.
- Server upload handlers (future phase) must verify `getUser()`, DB permission/ownership, size, magic bytes, extension/MIME, sanitize filename, generate UUID path, and use `upsert:false`.
- Signed URLs should be 60–300 seconds and issued only after DB authorization.
- If upload succeeds but DB insert fails, compensate by deleting the uploaded object.
- After commit, old files can be deleted.
- Scheduled service-role reconciler should remove objects older than one hour without DB references from the four new buckets plus `section-branding`.
- Signed URLs already issued remain valid until expiration even if the underlying DB relationship changes; keep TTL short and authorize before signing.

---

## 8. Latest Phase 1E correction report from Antigravity

The user pasted this report on 28 Dec 2026. Treat the following as **reported results**, not independently verified ChatGPT results.

### Files modified
- `supabase/migrations/20261228000300_phase1e_timetables_notifications_storage.sql`
- `supabase/tests/0007_phase1e_timetables_notifications_storage.sql`

No Phase 1A–1D migrations/tests were modified. Phase 2 was not started.

### Correction A — service-role device-token deactivation
Antigravity reports:
- `stamp_notification_user_id()` now allows `current_user = 'service_role'` on UPDATE of `public.device_tokens` when updating `is_active`.
- It preserves `OLD.user_id`.
- It rejects user reassignment and `platform`/`push_token` changes.
- Authenticated callers still require non-NULL `auth.uid()`, have `NEW.user_id := auth.uid()`, and cannot mutate platform/token.
- Added tests for authenticated push-token immutability and service-role deactivation with user ownership preserved.

**Important review caveat:** Check whether `stamp_notification_user_id()` is `SECURITY DEFINER`. If it is, `current_user` inside the trigger function may be the function owner rather than the invoking `service_role`. Verify the exact function security mode and runtime identity assumptions. Do not assume this report's `current_user = 'service_role'` branch works without inspecting it. Consider `session_user`, `current_setting('role')`, or another correctly reasoned mechanism, but do not suggest a shortcut without analyzing Supabase role/JWT execution semantics and the trigger's security context. The intended outcome is narrow: service-role UPDATE of `is_active` only, preserve existing owner, no service-role INSERT or owner mutation.

### Correction B — remove caller-controlled timetable GUC
Antigravity reports:
- Removed `current_setting('classhub.syncing_timetable', ...)`.
- Removed `set_config('classhub.syncing_timetable', ...)`.
- `enforce_timetable_version_before_update()` now treats `pg_trigger_depth() > 1` as internal request-to-version synchronization.
- Direct user UPDATE executes at trigger depth 1.
- Added tests that non-admin callers setting `SET LOCAL classhub.syncing_timetable = 'true'` cannot approve a submitted version or archive a published version.

**Important review caveat:** Verify that `pg_trigger_depth() > 1` identifies only the intended internal sync path, and cannot be reached through another caller-triggerable nested trigger path. Confirm request sync still works, deferred consistency remains sound, and direct non-admin transitions remain denied. The old custom GUC should be completely absent from authorization logic and migration text except possibly negative regression test setup.

### Reported validation
- Local `supabase db reset`: exit 0; all 8 migrations applied.
- Full pgTAP: exit 0; `Files=7, Tests=319, Result: PASS`.
  - Phase 1A–1D: 257 tests.
  - Phase 1E: 62 tests.
- Workspace lint and typecheck: exit 0 across 6 packages:
  - `packages/config`
  - `packages/types`
  - `packages/shared`
  - `packages/api`
  - `apps/mobile`
  - `apps/web`
- Local Storage HTTP API checks: 32/32 passed across four private buckets.
  - Anonymous reads to public/authenticated object endpoints denied (`400`).
  - Authenticated direct uploads denied (`400`).
  - Authenticated unauthorized reads denied (`400`).
  - Service-role signed URL issuance and download succeeded (`200`).
  - Cleanup succeeded.
- Local endpoints: `127.0.0.1:54321` / `127.0.0.1:54322`.
- No hosted Supabase project contacted.
- A temporary script `verify_storage_http.mjs` was created to run Storage HTTP checks; check whether it was retained in the workspace and whether it should remain or be removed after review.
- Remaining limitations acknowledged by Antigravity:
  - Trusted server-side upload handlers, magic-byte/size validators, and authorized signed-URL issuance endpoints are deferred.
  - Existing signed URLs remain valid until TTL expiration after DB authorization changes.

---

## 9. Immediate next step — finish Phase 1E source review

The last ChatGPT response asked the user to upload the **revised** versions of these two files:
1. `20261228000300_phase1e_timetables_notifications_storage.sql`
2. `0007_phase1e_timetables_notifications_storage.sql`

The correction report has been received, but the revised files have not yet been uploaded in the latest conversation. Do not approve Phase 1E based only on the report.

### What to inspect when the user uploads them

#### A. Device token trigger
- Locate `stamp_notification_user_id()`.
- Check `SECURITY DEFINER` vs `SECURITY INVOKER`.
- Analyze whether `current_user = 'service_role'` is actually true inside the trigger function.
- Verify service role can update `is_active` only.
- Verify service role cannot insert through this exception or change `user_id`, `platform`, or `push_token`.
- Verify authenticated users cannot change ownership or immutable token fields.
- Verify authenticated inserts/updates stamp `user_id` from `auth.uid()`.
- Verify test actually sets service-role context correctly and checks persisted state.

#### B. Timetable synchronization trigger
- Verify custom GUC is not trusted as authorization.
- Inspect `pg_trigger_depth()` logic in context of the full trigger graph.
- Ensure nested trigger context is only accepted for the intended `timetable_requests` → `timetable_versions` synchronization.
- Verify direct updates by non-admin users cannot approve, publish, or archive, including attempts to set the old GUC.
- Verify valid request transitions still sync the linked version.
- Verify cancellation of a submitted request moves the linked version to `changes_requested` in the same transaction.
- Verify cancellation with draft/changes_requested version leaves it appropriately unchanged.
- Verify deferred consistency triggers still enforce alignment at commit.
- Check approval/published metadata is trigger-stamped and cannot be forged.

#### C. Regression tests
- Check actual pgTAP plan and assertion count.
- Check tests for service-role deactivation and ownership preservation.
- Check tests for authenticated immutability.
- Check tests for non-admin approve/archive spoof attempts.
- Consider whether a non-admin publish attempt is also directly tested (the report mentions approve and archive only; the correction request asked approve/publish/archive).
- Ensure tests don't pass merely because the test role lacks table privileges when they are intended to exercise the trigger branch.
- Check no existing tests were removed or weakened.

#### D. Whole migration integrity
- Ensure all 1E tables retain RLS ENABLE + FORCE and explicit grants/revokes.
- Check private bucket definitions and policies.
- Check timetable status/consistency logic, outbox claim/lease logic, and notification/device-token preferences remain intact.
- Check migration is additive; no Phase 1A–1D historical migration/test changes.
- Review the Storage policies and helper functions for authorization by database relationships.

#### E. Storage HTTP checks
- Antigravity reports 32/32 passed. Treat as local reported checks.
- Confirm the test covered all four buckets and relevant roles.
- Be precise about what it proves: anonymous read denied, authenticated direct upload denied, authenticated unauthorized read denied, and service-role signed URL issuance/download succeeded.
- It does not prove future application upload handlers, magic-byte validation, or every authorized user role/path combination because those handlers are not implemented yet.

### Approval decision
- If code and tests are sound, approve Phase 1E based on source review plus Antigravity's reported local validation. State that tests were reported by Antigravity, not independently run by ChatGPT.
- If not sound, issue a compact targeted Antigravity correction prompt. Do not redesign Phase 1E unnecessarily.
- Do not start Phase 2 until Phase 1E approval is explicit.

---

## 10. After Phase 1E approval — Phase 2 planning

Next milestone is **Phase 2: Authentication and Provisioning**. Start with planning only; do not immediately implement.

Topics to plan and resolve:
- Student roll-number claim workflow using the existing `allowed_roll_numbers` foundation.
- Atomic one-time roll-number claiming.
- Email/phone verification strategy.
- OTP vs. admin-issued one-time claim codes — this is an unresolved product decision.
- Avoid account/roll-number enumeration.
- Provisioning of Main Admin, CR Admins, faculty, and students.
- Secure role assignment and initial account creation.
- Faculty onboarding and assignment relationship.
- Recovery and duplicate-account handling.
- Auth lifecycle and profile/student/faculty linkage.
- Rate limiting, abuse protection, audit logging, and safe error messages.
- Whether faculty need mobile access — unresolved.
- Cross-subdomain cookie/session behavior — unresolved.
- No service-role use in clients; privileged provisioning must be server-side and verify the caller/permission.
- Keep section host routing separate from authorization.

Suggested workflow:
1. Ask Antigravity for a Phase 2 planning-only proposal.
2. User shares plan with ChatGPT.
3. ChatGPT reviews security, edge cases, data model, UX, and compatibility with Phase 1A–1E.
4. Resolve product questions before approval.
5. Only after explicit user approval, give a compact implementation prompt for a bounded Phase 2 milestone.

---

## 11. Antigravity model / credit guidance previously discussed

The user asked whether Hydrogen Medium consumes more credits and which model to use. Earlier guidance was approximate, not an official pricing guarantee:

- **Hydrogen High:** complex architecture planning, security reviews, difficult debugging.
- **Hydrogen Medium:** substantial reasoning and plan/code review at a balanced level.
- **Helium Medium:** normal implementation work.
- **Helium Low:** simple edits, documentation, routine fixes.
- **Hydrogen Extra:** reserve for unusually difficult problems.

Actual model names, availability, and credit consumption can change by plan/app. Do not present the above as verified current pricing. Keep Antigravity prompts concise to reduce unnecessary usage.

---

## 12. Communication preferences

- The user is relatively new to some of the database/security work; explain technical findings in plain language.
- Give a clear decision: approved / not approved / needs one correction.
- Do not bury the next action in a long list.
- For Antigravity, prompts should be short and specific, with clear scope and stop conditions.
- User values independent review, especially around RLS, triggers, service-role privileges, and cross-section isolation.
- Do not ask the user to repeat details already captured here.
- When producing a reusable Antigravity prompt, put the complete prompt in a writing block.
- For this continuation task, this Markdown document is the project handover.

---

## 13. Current state in one paragraph

ClassHub's repository foundation and database Phases 1A–1D are complete, with Phase 1D approved after source review and reported local tests. Phase 1E (timetables, notification inbox/outbox, device tokens, and four private Storage buckets) was planned and approved for implementation. Its first implementation was reviewed and two issues were found: service-role device-token deactivation could be blocked by the owner-stamping trigger, and timetable synchronization relied on a caller-settable custom GUC. Antigravity now reports both corrections, 319/319 pgTAP tests, six-package lint/typecheck, and 32/32 local Storage HTTP checks passing. The revised migration and test files still need to be uploaded and inspected before Phase 1E can be approved. Once approved, proceed to Phase 2 planning only.

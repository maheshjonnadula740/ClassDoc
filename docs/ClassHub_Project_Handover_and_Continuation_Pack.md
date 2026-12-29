# ClassHub — Project Handover & Continuation Pack

**Handover date:** 26 December 2026  
**Project status:** Architecture planning / refinement. Implementation has NOT been approved or started.  
**Purpose:** Use this document to continue ClassHub in a new ChatGPT conversation or hand the project context to another assistant/developer without losing decisions.

---

## 1. Project overview

ClassHub is a college academic-management platform for **three CSE (AI & ML) sections**, approximately **240 students total** (roughly 80 per section).

The goal is one integrated platform with:
- A responsive website.
- An Android application.
- One shared backend, database, authentication system and file-storage system.
- Three section-specific portals/subdomains.
- A Main Admin with global control.
- One independently scoped CR Admin per section.
- Faculty accounts and student accounts.

This is not three separate applications or databases. It is one product with section-aware interfaces and strict database-enforced permissions.

Example domains (not purchased or confirmed):
- `classhub.in` — platform landing page, Main Admin and faculty entry points.
- `a.classhub.in` — Section A.
- `b.classhub.in` — Section B.
- `c.classhub.in` — Section C.

The actual domain and hosting account are not yet confirmed.

## 2. User/developer working preferences

- The project owner is a beginner-to-intermediate programmer and is learning while building.
- Explain technical steps in clear, beginner-friendly language. Avoid unexplained jargon.
- Work in small milestones. Do not generate the entire application at once.
- Before a milestone, explain its purpose and what will change.
- Ask the owner to run/test the work, then review errors before moving on.
- Prefer secure, maintainable implementation over shortcuts.
- Do not assume the owner has approved a plan merely because an AI coding tool generated it.
- Antigravity is being used as the coding/planning agent. ChatGPT should review its plans, prompts, code decisions and test results.

## 3. Confirmed product requirements

### 3.1 Platform and sections
- Three sections: A, B and C.
- Approximately 240 students in total.
- The three sections are taught the same subjects/content in common, but faculty may decide whether materials are shared across all sections or targeted to one section.
- Faculty should be able to publish one common material item to all three sections or target selected sections.
- Faculty can publish one assignment to multiple sections while configuring different deadlines/policies for each section.
- Each section has its own CR Admin.
- Main Admin can grant and revoke CR Admin permissions.
- CRs can customise their own section's banner, logo and permitted accent colour.
- A CR must never be able to change another section's branding or global ClassHub navigation/security interface.

### 3.2 Roles
1. **Main Admin**
   - One initial global administrator.
   - Global access and control.
   - Provisions faculty and CR accounts.
   - Imports/authorises student roll numbers.
   - Assigns/revokes CR permissions.
   - Controls section membership/transfers, faculty assignments, global settings and audit access.

2. **CR Admin**
   - One per section, with permissions scoped to that section only.
   - Permissions should be granular and configurable by Main Admin.
   - Can coordinate approved academic operations for their section.
   - Cannot grant themselves permissions or affect other sections.

3. **Faculty**
   - Accounts created/invited by Main Admin; no public faculty signup.
   - Access only to assigned subjects and sections.
   - Can upload materials, publish announcements, create assignments, evaluate permitted submissions and participate in timetable workflows.

4. **Student**
   - Account associated with an authorised roll number and an explicit section/term enrollment.
   - Can access only their own section's academic resources and their own private submissions/profile/personal timetable.

### 3.3 Authentication and account provisioning
- Student enters roll number for first registration.
- Main Admin controls the list/ranges of allowed roll numbers and their section mapping.
- Students create their own password through Supabase Auth.
- Never store plaintext passwords or recovery secrets in application tables.
- Do not rely on a recovery keyword as the sole recovery mechanism.
- Use verified email/phone OTP or an institution-approved identity process. If students do not have verified channels, consider admin-issued single-use registration codes.
- Registration must use an **atomic one-time roll-number claim** to prevent two people claiming the same roll number concurrently.
- Do not reveal whether a roll number exists through distinguishable public error responses.
- Faculty and CR accounts are provisioned by Main Admin.
- Never hardcode admin credentials or expose Supabase service-role keys in browser/mobile code.

### 3.4 Subjects, syllabus and learning materials
- Subject-wise pages.
- Syllabus uploaded by Main Admin or assigned faculty.
- Syllabus organised by units/modules.
- Faculty can upload PDFs, notes and other study materials.
- Materials can be shared across all sections or targeted to selected sections.
- Keep versions and archive outdated materials.
- Notify students when new materials/modules are published.
- Students should have a clear subject page with syllabus, units, materials and announcements.

### 3.5 Announcements and notifications
- Central in-app notification inbox/history.
- Notifications for new materials/modules, assignments, deadline changes, announcements, timetable publications and personal reminders.
- Notifications should deep-link to the relevant content.
- In-app notifications are the durable source of truth.
- Use an outbox/worker pattern for push delivery, retries and idempotency.
- Browser push and Android push depend on platform/device permissions.
- Android push may use Expo Push Service/FCM; web can use Web Push where supported.

### 3.6 Assignments and submissions
- Faculty creates assignment title, instructions and questions.
- Assignment can target all sections or selected sections.
- Per-section settings include open time, due date, late deadline, late policy and resubmission policy.
- Students can write answers online and/or upload files.
- Save drafts.
- Provide submission receipt/status and timestamps.
- Faculty can view and evaluate submissions for students targeted by the assignment.
- Support manual grading and objective/auto-graded questions.
- Objective answer keys must never be exposed to student or CR clients.
- Faculty controls when objective marks/solutions are released.
- Suggested assignment lifecycle: draft, published, closed, evaluated, archived.
- Suggested submission lifecycle: draft, submitted, late, returned for revision, resubmitted, evaluated.
- Late submission and resubmission rules are configurable per assignment/section, not hardcoded globally.

### 3.7 Timetables
- Personal timetable: students can create, edit and delete their own entries and set reminders.
- Official timetable must support both:
  - Interactive timetable builder.
  - PDF/image upload.
- Main Admin can request a faculty member to prepare a timetable, set instructions/due date, review the result, approve or request changes, then publish.
- Browser alarms cannot be guaranteed when a browser is closed or a device is offline. Use in-app reminders, browser push where supported, and Android notifications with permissions.
- Calendar export may be considered later.

### 3.8 Branding and themes
- Dark Premium and Light Minimal themes.
- Theme switch/toggle and saved preference.
- Each CR can customise only their section's banner, logo and approved accent colour.
- Main Admin retains global control.

## 4. Proposed technology architecture (not yet implemented)

The Antigravity plan and previous architecture proposal recommend:

- **Monorepo:** `pnpm` workspaces.
- **Web:** Next.js App Router + TypeScript + Tailwind CSS.
- **Android:** Expo + React Native + Expo Router + TypeScript.
- **Backend:** Supabase Auth, PostgreSQL, Storage and Edge Functions.
- **Shared packages:** types, validation, domain rules, permission keys and API helpers.
- **Web hosting:** Vercel is a proposal, not yet selected/created.
- **Android builds:** Expo EAS is a proposal.
- **Testing:** Vitest, Playwright, Supabase local CLI, pgTAP RLS tests.
- Turborepo is optional and should be deferred until build caching is actually useful.

Proposed repository shape:

```text
classhub/
  apps/
    web/                 # Next.js website
    mobile/              # Expo Android app
  packages/
    config/              # ESLint, Prettier, shared TS config
    types/               # shared and generated DB types
    shared/              # domain rules, Zod schemas, permissions
    api/                 # typed Supabase client wrappers
  supabase/
    migrations/
    functions/
    tests/
    seed/
  docs/
    ARCHITECTURE.md
    DATABASE.md
    SECURITY.md
    PERMISSIONS.md
    ROADMAP.md
  pnpm-workspace.yaml
  package.json
```

Use a single Supabase project/database for all sections.

### Critical architecture principles
- Host/subdomain routing is presentation/routing, **not authorization**.
- Database membership and permissions determine access.
- PostgreSQL RLS must enforce section isolation.
- Storage policies must independently enforce access to files.
- Never put Supabase service-role credentials in client bundles.
- Student section membership must be explicit in database records, never inferred solely from roll-number ranges or URL.
- Faculty access must be limited to actual subject/section assignments.
- CR permissions must be scoped to one section.
- Use UTC `timestamptz` for storage; display in `Asia/Kolkata` for the initial India deployment.
- Use private buckets for sensitive files and submissions.
- Use short-lived signed URLs for private file access.
- Audit privileged actions.

## 5. Antigravity's first architecture plan — review status

The user ran a planning-only prompt in Antigravity and pasted its summary into ChatGPT. The plan covered:

1. Monorepo folder structure and technology stack.
2. Database tables and relationships.
3. Roles and permissions.
4. Section isolation.
5. Authentication and registration.
6. Subdomain routing.
7. Web and Android architecture.
8. Security risks and RLS.
9. Implementation phases.
10. Unresolved questions.

**Review result:** Overall architecture is strong and was described as “architecture approved with corrections.” This is approval of the overall direction only, NOT approval to begin implementation or run migrations.

### Good decisions to retain
- One Supabase project.
- One web app and one Android app.
- Three subdomains.
- PostgreSQL RLS and Storage RLS.
- Granular scoped CR permissions.
- Shared materials with section targeting.
- Per-section assignment deadlines.
- Separate objective answer keys.
- Private submission storage.
- In-app notifications and outbox processing.
- Section branding and theme switching.
- Audit logs and immutable submission events.
- Cross-section isolation tests.
- Phased delivery and pilot before 240-student launch.

### Required architecture corrections already sent to Antigravity
A correction prompt was prepared and given to the user to paste into Antigravity. It asks Antigravity to update the architecture only, without coding, installing packages, running migrations, creating cloud resources or deploying.

The correction prompt requires:

1. **Atomic roll-number claim**
   - Prevent duplicate claims and race conditions.
   - Require verified identity or admin-issued single-use code.
   - Do not use roll-number knowledge as identity verification.
   - Avoid revealing roll-number existence through public responses.

2. **Student enrollment history**
   - Add `student_section_enrollments`.
   - Track student, section, academic term, start/end dates and status.
   - Preserve history when students change section or term.
   - Define the authoritative active-enrollment rule.
   - `students.current_section_id` may remain as a convenience field, but enrollment history should be authoritative.

3. **Database security**
   - Default-deny RLS on every table.
   - Correct `USING` and `WITH CHECK` conditions.
   - Secure `SECURITY DEFINER` functions: ownership, fixed search path, execution privileges.
   - RLS for join tables and storage objects.
   - Explicit GRANT/REVOKE rules.
   - Tests for forged IDs, manipulated section IDs, unauthorised updates, privilege escalation and cross-section access.

4. **CR permissions**
   - CR can view own section roster and perform approved academic coordination.
   - CR cannot change roll numbers, transfer students, delete accounts, change faculty assignments or grant themselves permissions.
   - Main Admin controls permissions.

5. **Storage**
   - Public read-only bucket for public logos/banners.
   - Private buckets for submissions, private documents and sensitive files.
   - Restrict uploads/modifications to authorised users.
   - Validate MIME type, extension, size and permissions.

6. **Faculty permissions**
   - Access scoped to faculty-subject-section assignments.
   - Common material publishing across selected sections.
   - Grading restricted to students targeted by the assignment.
   - No access to unrelated subjects/sections.

7. **Assignment rules**
   - Late submission, resubmission and mark-release settings configurable per assignment and section.
   - Answer keys inaccessible to student/CR clients.
   - Enforce submission ownership and attempt limits at database level.

8. **Subdomains**
   - Host routing separate from authorization.
   - Explicit hostname allowlist.
   - Never trust client-supplied section IDs.
   - Document/test cross-subdomain authentication and cookie behaviour.

9. **Deliverables**
   - Updated ER diagram.
   - Updated role-permission matrix.
   - Detailed RLS and Storage security design.
   - Registration and enrollment workflows.
   - Threat model and security tests.
   - Remaining unresolved decisions.
   - Dependency-aware implementation sequence.
   - Wait for user approval before implementation.

**Current next action:** The user should paste Antigravity's revised architecture response into the continuation chat for review. If file uploads do not work, ask Antigravity to produce a detailed summary and paste it in multiple messages.

## 6. First Antigravity plan's proposed database entities

These are proposed design entities, not final schema. Review and refine them before migrations:

### Identity and organisation
- `profiles` (1:1 with `auth.users`)
- `students`
- `faculty_profiles`
- `departments`
- `academic_terms`
- `sections`
- `allowed_roll_numbers`
- `section_transfers` (may be replaced/augmented by enrollment history)
- `student_section_enrollments` (required correction)
- `user_roles`
- `role_permissions`
- `user_permission_overrides`
- `faculty_subject_assignments`

### Subjects and resources
- `subjects`
- `subject_offerings`
- `syllabus_versions`
- `modules`
- `materials`
- `material_section_targets`
- `announcements`
- `announcement_section_targets`

### Assignments
- `assignments`
- `assignment_section_targets`
- `assignment_questions`
- `assignment_question_keys` (restricted answer key storage)
- `submissions`
- `submission_answers`
- `submission_events`

### Timetables
- `timetable_versions`
- `timetable_entries`
- `timetable_files`
- `timetable_requests`
- `personal_timetable_entries`

### Branding, notifications and audit
- `section_branding`
- `notifications`
- `notification_outbox`
- `device_tokens`
- `user_notification_preferences`
- `audit_logs`

Every table, join and storage object needs a documented access policy. Do not blindly create this list without checking relationships, constraints, indexes and RLS.

## 7. Role and permission guidance

### Main Admin
Global access, including:
- Student roll-number imports and authorised registration.
- Student account status and section transfers.
- Faculty provisioning and faculty-subject assignments.
- CR provisioning, permission grants/revocations and overrides.
- Global announcements and platform settings.
- Timetable approval/publication.
- Branding reset/oversight.
- Audit-log access.

### CR Admin
Section-scoped permissions, potentially:
- `section.view_roster`
- `section.manage_announcements`
- `section.manage_branding`
- `section.coordinate_materials`
- `section.manage_timetable`
- `section.view_reports`
- Other narrowly defined academic coordination permissions if approved.

CR should not:
- Change roll numbers.
- Transfer students.
- Delete accounts.
- Change faculty assignments.
- Grant/revoke their own permissions.
- Access private submissions or answer keys by default.
- Access another section's data.

### Faculty
- Only assigned subject and section scope.
- Publish materials to all or selected sections when assigned appropriately.
- Create assignments for permitted target sections.
- Grade only targeted students' submissions.
- Manage their own permitted timetable tasks.
- Access objective answer keys only for their own assignments and only through authorised server/database paths.

### Student
- Read own profile and active section's published resources.
- Read published assignments and official timetable.
- Create/update own personal timetable.
- Create/update own draft submissions and answers within allowed deadline/attempt rules.
- Read own submission receipt, marks and feedback when released.
- Never read answer keys or other students' private work.

## 8. Implementation roadmap

Do not skip milestones. Each phase needs acceptance criteria and tests.

- **Phase 0 — Repository foundation:** pnpm workspace, Next.js shell, Expo shell, shared packages, lint/typecheck/test scripts and CI.
- **Phase 1 — Database and security:** schema, migrations, RLS helper functions, Storage policies, pgTAP tests, section-isolation tests.
- **Phase 2 — Authentication and provisioning:** Main Admin setup, roll-number imports/claims, student registration, faculty provisioning, CR roles/permissions, audit.
- **Phase 3 — Web shell and subdomains:** host routing, auth/session handling, role dashboards, themes, 403/empty/loading/error states.
- **Phase 4 — Academic content:** subjects, syllabus, modules, materials, announcements, in-app notification inbox/outbox.
- **Phase 5 — Assignments:** creation/publishing, per-section rules, student answers/files, receipts, grading, feedback and mark release.
- **Phase 6 — Timetables and branding:** official timetable builder/upload, faculty request/review workflow, personal timetable, CR branding.
- **Phase 7 — Android:** student app, deep links, push notifications, physical device testing; faculty mobile features can be added later if needed.
- **Phase 8 — Hardening and launch:** security review, cross-section penetration tests, backups/restore drill, accessibility/performance checks, pilot with a small group from each section, then wider rollout.

## 9. Decisions still unresolved

These need owner input or a documented proposal before the relevant feature is implemented:

1. **Identity verification:** Institutional email OTP, verified phone OTP, or admin-issued single-use registration codes? Could support more than one.
2. **CR roster access:** Recommendation is view-only roster plus approved coordination, no account/roll/transfer powers.
3. **File restrictions:** Maximum file sizes and allowed file types for each category.
4. **Grading:** College grading scale, objective mark release timing, manual grading/feedback rules.
5. **Late and resubmission:** Faculty-configurable per assignment/section is recommended.
6. **Faculty Android features:** Start with student app; decide later whether faculty needs mobile grading/upload.
7. **Domain and hosting:** Actual domain, DNS provider, Vercel or alternative hosting are not yet selected.
8. **Student contact data:** Whether reliable verified email/phone data exists for the cohort.
9. **Academic structure:** Confirm department, academic term/year, subject catalogue and section naming conventions.
10. **File policy:** Storage quotas, allowed MIME types and retention/archive policy.
11. **Timetable reminders:** Which reminders need Android notifications versus browser notifications.
12. **CR permissions:** Final permission keys and whether any academic operations require Main Admin approval.

Do not block all repository setup on decisions that can safely be deferred, but do not invent institution-specific facts.

## 10. Security and quality gates

Before a feature is considered complete:
- Test a Section A student against Section B and C records.
- Test a Section B student against Section A and C records.
- Test a Section C student against Section A and B records.
- Test faculty with and without the relevant subject/section assignment.
- Test CRs against their own section and other sections.
- Test Main Admin global actions.
- Test unauthorised role/permission escalation.
- Test guessed/altered record IDs.
- Test Storage object path manipulation and signed URL expiry.
- Test student ownership of submissions and answers.
- Test objective answer key confidentiality.
- Test disabled/suspended account behaviour.
- Test registration race conditions and duplicate claims.
- Test notification retries and duplicate event handling.
- Test audit logging for privileged actions.

Use automated tests, not just manual assurances in documentation.

## 11. Working agreement for ChatGPT and Antigravity

- Treat this handover document as the current project context, but prefer newer explicit decisions from the owner.
- Distinguish confirmed requirements from proposals and unresolved questions.
- Do not claim a feature is implemented just because it is in a plan.
- Never ask Antigravity to implement multiple major phases in one prompt.
- Give Antigravity one bounded task at a time with acceptance criteria.
- Ask it to explain changed files, commands run, tests and test results.
- Review migrations and RLS policies before applying them to any hosted database.
- Use local development first. Do not create production cloud resources or deploy without explicit owner approval.
- Never paste secrets, service-role keys, passwords or private tokens into chat.
- If an upload is unavailable, the owner can paste summaries or code in chunks.

## 12. Immediate next-step prompt for the new ChatGPT conversation

Paste this message after attaching this handover document:

> We are continuing the ClassHub project. Read the attached ClassHub Project Handover & Continuation Pack completely and treat it as the current project brief. We are still at architecture refinement; implementation has not been approved or started.
>
> The previous Antigravity architecture plan was reviewed and found strong, but a correction prompt has already been sent requesting atomic roll-number claims, student enrollment history, stronger RLS/Storage security, restricted CR permissions, public branding assets/private sensitive files, precise faculty scoping, assignment security and explicit subdomain allowlisting.
>
> First, confirm the current project status and summarise the next action. Then wait for me to paste Antigravity's revised architecture response. Review it against this handover, identify any remaining problems, and prepare the next small, safe Antigravity prompt. Do not jump ahead to implementation.

---

**End of handover pack.**

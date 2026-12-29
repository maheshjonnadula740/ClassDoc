# ClassHub — Phase 3A Domain Data Layer, Storage & Outbox Worker

Phase 3A provides the client-safe shared validation schemas (`@classhub/shared`), typed RLS-backed repository helpers and private Storage utilities (`@classhub/api`), and the scheduled `notification-outbox-worker` Edge Function.

---

## 1. Client-Safe Domain Repositories (`@classhub/api`)

All repository functions accept a caller-scoped `SupabaseClient` (never `server-only` or `SUPABASE_SERVICE_ROLE_KEY`), rely on PostgreSQL RLS for authorization, and return `ApiResult<T>` (`{ ok: true, data } | { ok: false, error: { code, message } }`) with normalized error codes (`unauthorized`, `forbidden`, `not_found`, `conflict`, `validation_error`, `internal_error`).

- **`curriculum.ts`**: `listSubjects`, `createSubject`, `createSubjectOffering`, `assignFacultyToSubject`, `createSyllabusVersion`, `createModule`, `listMaterials`, `createMaterial`, `addMaterialSectionTarget`.
- **`announcements.ts`**: `listAnnouncements`, `createAnnouncement`, `addAnnouncementSectionTarget`.
- **`assignments.ts`**: `listAssignments`, `createAssignment`, `addAssignmentSectionTarget`, `createAssignmentQuestion`, `upsertQuestionKey`, `listQuestionKeys`, `createSubmissionDraft`, `upsertSubmissionAnswer`, `upsertSubmissionGrade`, `upsertSubmissionAnswerGrade`, `listSubmissionEvents`.
- **`timetables.ts`**: `listTimetableVersions`, `createTimetableVersion`, `createTimetableEntry`, `createTimetableFile`, `createTimetableRequest`, `listPersonalTimetableEntries`, `createPersonalTimetableEntry`.
- **`notifications.ts`**: `listNotifications`, `markNotificationRead`, `getNotificationPreferences`, `upsertNotificationPreferences`, `registerDeviceToken`.

---

## 2. Storage Path Conventions & Limits (`packages/api/src/storage.ts`)

| Bucket | Visibility | Max Size | Path Convention |
|---|---|---|---|
| `learning-materials` | Private | 25 MiB | `<subject_id>/<academic_term_id>/<material_id>/<filename>` |
| `assignment-submissions` | Private | 20 MiB | `<section_id>/<assignment_id>/<submission_id>/<filename>` |
| `official-timetables` | Private | 10 MiB | `<section_id>/<timetable_version_id>/<filename>` |
| `profile-avatars` | Private | 2 MiB | `<profile_id>/<filename>` |
| `section-branding` | Public | 5 MiB | `<section_id>/<filename>` |

`createSignedDownloadUrl(client, bucket, path, expiresInSeconds)` clamps signed URLs to `1–300` seconds (default `120s`).

---

## 3. Notification Outbox Worker (`supabase/functions/notification-outbox-worker/index.ts`)

- Configured in [config.jsonc](file:///c:/Users/MAHESH/Downloads/classhub/supabase/config.jsonc) with `"verify_jwt": false` and authenticated in-code via constant-time `x-worker-secret` (`CLASSHUB_WORKER_SECRET`) or `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>`.
- Sweeps expired max-attempt jobs with `dead_letter_expired_outbox_jobs()`, claims pending/retryable jobs with `claim_notification_outbox_jobs()`, respects `user_notification_preferences`, delivers via a pluggable `PushTransport` (`dry_run` adapter locally), and transitions rows via `complete_notification_outbox_job()` or `fail_notification_outbox_job()`.

---

## 4. Phase 3B-1 Web Routes & Upload Endpoints (`apps/web`)

- **Admin (`main_admin`):** `/admin` (Overview & Users), `/admin/academics` (terms, departments, sections, subjects, offerings, faculty assignments), `/admin/branding` (section branding + `POST /api/storage/branding-upload`), `/admin/announcements` (global announcements).
- **Faculty (`faculty`):** `/faculty` (assigned courses), `/faculty/subjects/[subjectId]` (syllabi, modules, learning materials + `POST /api/storage/material-upload`), `/faculty/announcements` (section-targeted announcements).
- **Student / CR Admin (`student`, `cr_admin`):** `/student` (enrolled section/subjects + CR badge), `/student/subjects` (published syllabus, modules, materials + 120s signed download URLs), `/student/announcements` (published global + section announcements).
- **Added `@classhub/api` helpers (`packages/api/src/admin.ts`):** `listAcademicTerms`, `createAcademicTerm`, `listDepartments`, `createDepartment`, `listSections`, `createSection`, `listFacultyProfiles`, `listFacultySubjectAssignments`, `createFacultySubjectAssignment`, `listSectionBranding`, `upsertSectionBranding`, `getStudentActiveEnrollment`, plus `listSubjectOfferings`, `listSyllabusVersions`, `updateSyllabusVersionStatus`, `listModules`, `updateMaterialStatus`, and `updateAnnouncementStatus`.

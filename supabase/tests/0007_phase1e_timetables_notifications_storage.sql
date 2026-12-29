-- Phase 1E pgTAP Tests: Timetables, Notifications, Outbox, Device Tokens & Private Storage Buckets
-- Run against local Supabase stack only.

BEGIN;

SELECT plan(104);

-- ---------------------------------------------------------------------------
-- 1. Seed fixtures covering Sections A & B
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('16000000-0000-0000-0000-000000000001', 'admin1e@classhub.test'),
  ('16000000-0000-0000-0000-000000000002', 'fac1e_a@classhub.test'),
  ('16000000-0000-0000-0000-000000000003', 'fac1e_b@classhub.test'),
  ('16000000-0000-0000-0000-000000000004', 'cra1e@classhub.test'),
  ('16000000-0000-0000-0000-000000000005', 'stu1e_a1@classhub.test'),
  ('16000000-0000-0000-0000-000000000006', 'stu1e_b1@classhub.test');

INSERT INTO public.profiles (id, display_name, avatar_path, status) VALUES
  ('16000000-0000-0000-0000-000000000001', 'Main Admin 1E', NULL, 'active'),
  ('16000000-0000-0000-0000-000000000002', 'Faculty A 1E', NULL, 'active'),
  ('16000000-0000-0000-0000-000000000003', 'Faculty B 1E', NULL, 'active'),
  ('16000000-0000-0000-0000-000000000004', 'CR A 1E', NULL, 'active'),
  ('16000000-0000-0000-0000-000000000005', 'Student A1 1E', '16000000-0000-0000-0000-000000000005/avatar.png', 'active'),
  ('16000000-0000-0000-0000-000000000006', 'Student B1 1E', '16000000-0000-0000-0000-000000000006/avatar.png', 'active');

INSERT INTO public.departments (id, name, code) VALUES
  ('26000000-0000-0000-0000-000000000001', 'CSE (AI & ML) 1E', 'CSE-AIML-1E');

UPDATE public.academic_terms SET is_active = false WHERE is_active = true;
INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active) VALUES
  ('36000000-0000-0000-0000-000000000001', '2026-Sem1-1E', '2026-01-01', '2026-06-30', true),
  ('36000000-0000-0000-0000-000000000002', '2025-Sem2-1E', '2025-07-01', '2025-12-31', false);

INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
  ('46000000-0000-0000-0000-000000000001', '26000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', 'Section A 1E', 'a', true),
  ('46000000-0000-0000-0000-000000000002', '26000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', 'Section B 1E', 'b', true);

INSERT INTO public.students (id, profile_id, roll_number, status) VALUES
  ('56000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000005', '1E-A-001', 'active'),
  ('56000000-0000-0000-0000-000000000002', '16000000-0000-0000-0000-000000000006', '1E-B-001', 'active');

INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, status, created_by) VALUES
  ('56000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', 'active', '16000000-0000-0000-0000-000000000001'),
  ('56000000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001', 'active', '16000000-0000-0000-0000-000000000001');

INSERT INTO public.faculty_profiles (id, profile_id, employee_code, status) VALUES
  ('66000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000002', 'FAC-1E-A', 'active'),
  ('66000000-0000-0000-0000-000000000002', '16000000-0000-0000-0000-000000000003', 'FAC-1E-B', 'active');

INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
  ('16000000-0000-0000-0000-000000000001', 'main_admin', NULL),
  ('16000000-0000-0000-0000-000000000002', 'faculty', NULL),
  ('16000000-0000-0000-0000-000000000003', 'faculty', NULL),
  ('16000000-0000-0000-0000-000000000004', 'cr_admin', '46000000-0000-0000-0000-000000000001'),
  ('16000000-0000-0000-0000-000000000005', 'student', NULL),
  ('16000000-0000-0000-0000-000000000006', 'student', NULL);

INSERT INTO public.role_permissions (role, permission_key) VALUES
  ('cr_admin', 'section.manage_timetable'),
  ('faculty', 'faculty.manage_timetable')
ON CONFLICT DO NOTHING;

INSERT INTO public.subjects (id, department_id, code, name) VALUES
  ('76100000-0000-0000-0000-000000000001', '26000000-0000-0000-0000-000000000001', 'NLP501', 'Natural Language Processing'),
  ('76100000-0000-0000-0000-000000000002', '26000000-0000-0000-0000-000000000001', 'CV502', 'Computer Vision');

-- NLP501 offered to Section A only; CV502 offered to Section B only
INSERT INTO public.subject_offerings (subject_id, section_id, academic_term_id) VALUES
  ('76100000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001'),
  ('76100000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001');

INSERT INTO public.faculty_subject_assignments (faculty_id, subject_id, section_id, academic_term_id) VALUES
  ('66000000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001'),
  ('66000000-0000-0000-0000-000000000002', '76100000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001');

-- ---------------------------------------------------------------------------
-- 2. Structural, RLS & Privilege Matrix Checks (7 tests)
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN (
       'timetable_versions', 'timetable_entries', 'timetable_files', 'timetable_requests',
       'personal_timetable_entries', 'notifications', 'notification_outbox',
       'device_tokens', 'user_notification_preferences'
     )
     AND c.relrowsecurity AND c.relforcerowsecurity),
  9,
  'All 9 Phase 1E tables have ENABLE and FORCE ROW LEVEL SECURITY'
);

SELECT is(
  (SELECT count(*)::int FROM information_schema.table_privileges
   WHERE table_schema = 'public'
     AND table_name IN (
       'timetable_versions', 'timetable_entries', 'timetable_files', 'timetable_requests',
       'personal_timetable_entries', 'notifications', 'notification_outbox',
       'device_tokens', 'user_notification_preferences'
     )
     AND grantee IN ('anon', 'PUBLIC')),
  0,
  'anon and PUBLIC have zero privileges on all 9 Phase 1E tables'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.notification_outbox', 'SELECT, INSERT, UPDATE, DELETE'),
  'authenticated has zero privileges on notification_outbox'
);

SELECT ok(
  has_table_privilege('service_role', 'public.user_notification_preferences', 'SELECT')
  AND NOT has_table_privilege('service_role', 'public.user_notification_preferences', 'INSERT, UPDATE, DELETE'),
  'service_role has SELECT only on user_notification_preferences'
);

SELECT ok(
  has_column_privilege('authenticated', 'public.notifications', 'read_at', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.notifications', 'user_id', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.notifications', 'INSERT, DELETE'),
  'notifications allows UPDATE (read_at) only for authenticated'
);

SELECT is(
  (SELECT count(*)::int FROM storage.buckets
   WHERE id IN ('learning-materials', 'assignment-submissions', 'official-timetables', 'profile-avatars')
     AND public = false),
  4,
  'All 4 private Storage buckets exist with public = false'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.register_device_token(public.device_platform, text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.register_device_token(public.device_platform, text)', 'EXECUTE'),
  'register_device_token is executable by authenticated only'
);

-- ---------------------------------------------------------------------------
-- 3. Timetable Integrity, CR Drafts, Deletion & Request-Version Sync (19 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000004","role":"authenticated","email":"cra1e@classhub.test"}';

-- CR Admin A can create Section A draft & entries, cannot create Section B draft
SELECT lives_ok(
  $$INSERT INTO public.timetable_versions (id, section_id, academic_term_id, created_by, version, status)
    VALUES ('96000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000004', 1, 'draft')$$,
  'CR Admin A can create Section A draft timetable'
);

SELECT throws_ok(
  $$INSERT INTO public.timetable_versions (section_id, academic_term_id, created_by, version)
    VALUES ('46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000004', 1)$$,
  '42501', NULL,
  'CR Admin A cannot create Section B timetable'
);

SELECT lives_ok(
  $$INSERT INTO public.timetable_entries (id, timetable_version_id, section_id, academic_term_id, subject_id, faculty_id, day_of_week, starts_at, ends_at, room)
    VALUES ('96100000-0000-0000-0000-000000000001', '96000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000001', '66000000-0000-0000-0000-000000000001', 1, '09:00', '10:00', 'Room 101')$$,
  'CR Admin A can add valid Section A timetable entry'
);

SELECT throws_ok(
  $$INSERT INTO public.timetable_entries (timetable_version_id, section_id, academic_term_id, subject_id, day_of_week, starts_at, ends_at)
    VALUES ('96000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000002', 1, '10:00', '11:00')$$,
  '23503', NULL,
  'timetable_entries rejects subject not offered to Section A (composite FK)'
);

SELECT throws_ok(
  $$INSERT INTO public.timetable_entries (timetable_version_id, section_id, academic_term_id, subject_id, faculty_id, day_of_week, starts_at, ends_at)
    VALUES ('96000000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000001', '66000000-0000-0000-0000-000000000002', 2, '10:00', '11:00')$$,
  '23503', NULL,
  'timetable_entries rejects unassigned faculty for subject/section/term (composite FK)'
);

-- CR Admin A cannot approve or publish own timetable
SELECT throws_ok(
  $$UPDATE public.timetable_versions SET status = 'published' WHERE id = '96000000-0000-0000-0000-000000000001'$$,
  '42501', NULL,
  'CR Admin A cannot publish timetable'
);

-- Main Admin creates timetable_request for Section A (rejects Faculty B who does not teach Section A)
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1e@classhub.test"}';

SELECT throws_ok(
  $$INSERT INTO public.timetable_requests (section_id, academic_term_id, requested_by, assigned_faculty_id)
    VALUES ('46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', '66000000-0000-0000-0000-000000000002')$$,
  '23503', NULL,
  'timetable_requests rejects ineligible faculty not assigned to Section A'
);

SELECT lives_ok(
  $$INSERT INTO public.timetable_requests (id, section_id, academic_term_id, requested_by, assigned_faculty_id)
    VALUES ('96200000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', '66000000-0000-0000-0000-000000000001')$$,
  'Main Admin can create timetable_request for eligible Faculty A'
);

-- Faculty A transitions request -> in_progress -> submitted_for_review (must provide resulting_version_id)
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1e_a@classhub.test"}';

SELECT lives_ok(
  $$UPDATE public.timetable_requests SET status = 'in_progress' WHERE id = '96200000-0000-0000-0000-000000000001'$$,
  'Assigned Faculty A can start timetable request'
);

SELECT throws_ok(
  $$UPDATE public.timetable_requests SET status = 'submitted_for_review' WHERE id = '96200000-0000-0000-0000-000000000001'$$,
  '23514', NULL,
  'Request transition to submitted_for_review requires non-NULL resulting_version_id'
);

SELECT lives_ok(
  $$UPDATE public.timetable_requests SET status = 'submitted_for_review', resulting_version_id = '96000000-0000-0000-0000-000000000001'
    WHERE id = '96200000-0000-0000-0000-000000000001'$$,
  'Faculty A can submit request with linked Section A version'
);

SELECT is(
  (SELECT status FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000001'),
  'submitted_for_review'::public.timetable_version_status,
  'Sync trigger atomically transitioned linked timetable_version to submitted_for_review'
);

-- Spoofing classhub.syncing_timetable session setting cannot authorize direct approval
SET LOCAL classhub.syncing_timetable = 'true';
UPDATE public.timetable_versions SET status = 'approved' WHERE id = '96000000-0000-0000-0000-000000000001';
SELECT is(
  (SELECT status FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000001'),
  'submitted_for_review'::public.timetable_version_status,
  'Non-admin cannot approve submitted timetable_version by spoofing classhub.syncing_timetable'
);
RESET classhub.syncing_timetable;

-- Non-postgres roles cannot access _internal_timetable_sync_tokens, and unrelated nested triggers cannot bypass sync check
SELECT throws_ok(
  $$INSERT INTO public._internal_timetable_sync_tokens (version_id, expected_status) VALUES ('96000000-0000-0000-0000-000000000001', 'approved')$$,
  '42501', NULL,
  'Authenticated user cannot write _internal_timetable_sync_tokens'
);

RESET ROLE;
RESET request.jwt.claims;
CREATE TEMP TABLE _unrelated_nested_trigger_probe (id int) ON COMMIT DROP;
CREATE OR REPLACE FUNCTION pg_temp.try_nested_tv_approve()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE public.timetable_versions
  SET status = 'approved'
  WHERE id = '96000000-0000-0000-0000-000000000001';
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_probe_nested_tv
  AFTER INSERT ON _unrelated_nested_trigger_probe
  FOR EACH ROW EXECUTE FUNCTION pg_temp.try_nested_tv_approve();

-- Probe with a draft version where CR Admin A passes tv_update USING, so execution reaches enforce_timetable_version_before_update at pg_trigger_depth() = 2
INSERT INTO public.timetable_versions (id, section_id, academic_term_id, created_by, version, status)
VALUES ('96000000-0000-0000-0000-000000000099', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', 99, 'draft');

CREATE OR REPLACE FUNCTION pg_temp.try_nested_tv_draft_approve()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE public.timetable_versions
  SET status = 'approved'
  WHERE id = '96000000-0000-0000-0000-000000000099';
  RETURN NEW;
END;
$$;
DROP TRIGGER trg_probe_nested_tv ON _unrelated_nested_trigger_probe;
CREATE TRIGGER trg_probe_nested_tv
  AFTER INSERT ON _unrelated_nested_trigger_probe
  FOR EACH ROW EXECUTE FUNCTION pg_temp.try_nested_tv_draft_approve();

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000004","role":"authenticated","email":"cra1e@classhub.test"}';
SELECT throws_ok(
  $$INSERT INTO _unrelated_nested_trigger_probe VALUES (1)$$,
  '42501', NULL,
  'Unrelated nested trigger (pg_trigger_depth > 1) cannot approve timetable_version without _internal_timetable_sync_tokens'
);
RESET ROLE;
DELETE FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000099';
SET LOCAL ROLE authenticated;

-- Main Admin cannot delete submitted_for_review version; cancelling request unlocks it to changes_requested!
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1e@classhub.test"}';

DELETE FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000001';
SELECT is((SELECT count(*)::int FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000001'), 1, 'submitted_for_review timetable_version cannot be deleted even by Main Admin');

SELECT lives_ok(
  $$UPDATE public.timetable_requests SET status = 'cancelled' WHERE id = '96200000-0000-0000-0000-000000000001'$$,
  'Main Admin can cancel submitted_for_review timetable request'
);

SELECT is(
  (SELECT status FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000001'),
  'changes_requested'::public.timetable_version_status,
  'Cancelling submitted_for_review request transitions linked version to changes_requested'
);

-- Cancelled request cannot be reopened; unlocked version CAN now be edited by Faculty A
SELECT throws_ok(
  $$UPDATE public.timetable_requests SET status = 'in_progress' WHERE id = '96200000-0000-0000-0000-000000000001'$$,
  '42501', NULL,
  'Cancelled timetable request cannot be reopened'
);

SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1e_a@classhub.test"}';
SELECT lives_ok(
  $$UPDATE public.timetable_entries SET room = 'Room 202' WHERE id = '96100000-0000-0000-0000-000000000001'$$,
  'Unlocked changes_requested version entries can be edited after request cancellation'
);

-- Create Request 2 -> submit -> approve -> publish -> verify immutability & approved request cannot reopen
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1e@classhub.test"}';
INSERT INTO public.timetable_versions (id, section_id, academic_term_id, created_by, version, status)
VALUES ('96000000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', 2, 'draft');

RESET ROLE;
RESET request.jwt.claims;
INSERT INTO public.timetable_files (timetable_version_id, file_path, file_type)
VALUES ('96000000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000001/2026/tt.pdf', 'application/pdf');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1e@classhub.test"}';

INSERT INTO public.timetable_requests (id, section_id, academic_term_id, requested_by, assigned_faculty_id, resulting_version_id, status)
VALUES ('96200000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', '66000000-0000-0000-0000-000000000001', '96000000-0000-0000-0000-000000000002', 'in_progress');

UPDATE public.timetable_requests SET status = 'submitted_for_review' WHERE id = '96200000-0000-0000-0000-000000000002';
UPDATE public.timetable_requests SET status = 'approved' WHERE id = '96200000-0000-0000-0000-000000000002';

SELECT ok(
  (SELECT status = 'approved' AND approved_by = '16000000-0000-0000-0000-000000000001'::uuid AND approved_at IS NOT NULL
   FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000002'),
  'Approving request stamps approved status, approved_by, and approved_at on linked version'
);

SELECT lives_ok(
  $$UPDATE public.timetable_versions SET status = 'published' WHERE id = '96000000-0000-0000-0000-000000000002'$$,
  'Main Admin can publish approved timetable version'
);

SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000004","role":"authenticated","email":"cra1e@classhub.test"}';
SET LOCAL classhub.syncing_timetable = 'true';
UPDATE public.timetable_versions SET status = 'archived' WHERE id = '96000000-0000-0000-0000-000000000002';
SELECT is(
  (SELECT status FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000002'),
  'published'::public.timetable_version_status,
  'CR Admin cannot archive published timetable_version by spoofing classhub.syncing_timetable'
);
RESET classhub.syncing_timetable;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1e@classhub.test"}';

-- ---------------------------------------------------------------------------
-- 4. Published Immutability, Draft Deletion & Personal Timetable Ownership (8 tests)
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$INSERT INTO public.timetable_entries (timetable_version_id, section_id, academic_term_id, subject_id, day_of_week, starts_at, ends_at)
    VALUES ('96000000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000001', 3, '11:00', '12:00')$$,
  '42501', NULL,
  'Cannot add entries to a published timetable version'
);

DELETE FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000002';
SELECT is((SELECT count(*)::int FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000002'), 1, 'Published timetable version cannot be deleted');

-- Main Admin cannot create personal timetable entry (no Main Admin exception)
SELECT throws_ok(
  $$INSERT INTO public.personal_timetable_entries (student_id, title, day_of_week, starts_at, ends_at)
    VALUES ('56000000-0000-0000-0000-000000000001', 'Admin Forged', 1, '08:00', '09:00')$$,
  '42501', NULL,
  'Main Admin cannot create personal_timetable_entries on behalf of a student'
);

-- Student A1 sees only published Section A timetable (not changes_requested v1) and owns personal entry
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1e_a1@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.timetable_versions), 1, 'Student A1 sees only published Section A timetable version');

SELECT lives_ok(
  $$INSERT INTO public.personal_timetable_entries (id, student_id, title, day_of_week, starts_at, ends_at)
    VALUES ('96300000-0000-0000-0000-000000000001', '56000000-0000-0000-0000-000000000002', 'Study Block', 1, '18:00', '19:00')$$,
  'Student A1 can create personal timetable entry (forged student_id overwritten)'
);

SELECT is(
  (SELECT student_id FROM public.personal_timetable_entries WHERE id = '96300000-0000-0000-0000-000000000001'),
  '56000000-0000-0000-0000-000000000001'::uuid,
  'Personal timetable trigger stamps student_id from current_student_id()'
);

-- Student B1 sees 0 Section A timetables and 0 Student A1 personal entries
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000006","role":"authenticated","email":"stu1e_b1@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.timetable_versions) + (SELECT count(*)::int FROM public.personal_timetable_entries), 0, 'Student B1 isolated from Section A timetables and Student A1 personal entries');

-- Draft/changes_requested version CAN be deleted and unlinks resulting_version_id via ON DELETE SET NULL
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1e@classhub.test"}';
SELECT lives_ok(
  $$DELETE FROM public.timetable_versions WHERE id = '96000000-0000-0000-0000-000000000001'$$,
  'changes_requested timetable_version can be deleted and unlinks resulting_version_id'
);

-- ---------------------------------------------------------------------------
-- 5. Notifications, Device Tokens & Outbox Lease / Retry Protection (15 tests)
-- ---------------------------------------------------------------------------
RESET ROLE;

-- Invalid deep_link & invalid outbox payload/attempts rejected
SELECT throws_ok(
  $$INSERT INTO public.notifications (user_id, type, title, body, deep_link)
    VALUES ('16000000-0000-0000-0000-000000000005', 'info', 'Bad', 'Link', 'https://evil.com')$$,
  '23514', NULL, 'External deep_link rejected by CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.notification_outbox (event_type, idempotency_key, payload)
    VALUES ('test', 'key-arr', '[]'::jsonb)$$,
  '23514', NULL, 'Non-object outbox payload rejected by CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.notification_outbox (event_type, idempotency_key, payload, attempts, max_attempts)
    VALUES ('test', 'key-max', '{}'::jsonb, 6, 5)$$,
  '23514', NULL, 'attempts > max_attempts rejected by CHECK'
);

INSERT INTO public.notification_outbox (id, event_type, idempotency_key, payload, max_attempts)
VALUES
  ('96400000-0000-0000-0000-000000000001', 'assignment.published', 'assign-1', '{"id":"1"}'::jsonb, 2);

-- Exercise outbox claiming, lease expiry, token rotation, completion, and dead_letter under service_role
SET LOCAL ROLE service_role;

-- Direct unguarded UPDATE by service_role is revoked (must use claim_token-checked RPCs)
SELECT throws_ok(
  $$UPDATE public.notification_outbox SET status = 'sent' WHERE id = '96400000-0000-0000-0000-000000000001'$$,
  '42501', NULL,
  'service_role cannot bypass outbox RPCs with direct UPDATE on notification_outbox'
);

-- 1) First claim via RPC & capture original claim_token
SELECT set_config(
  'test.old_claim_token',
  (SELECT claim_token::text FROM public.claim_notification_outbox_jobs(1, 300) WHERE id = '96400000-0000-0000-0000-000000000001'),
  true
);

-- 2) Expire lease (as postgres test harness); before reclaim, completion/failure with the still-current token MUST return false
RESET ROLE;
UPDATE public.notification_outbox
SET locked_until = now() - interval '1 minute'
WHERE id = '96400000-0000-0000-0000-000000000001';

SET LOCAL ROLE service_role;
SELECT is(
  public.complete_notification_outbox_job('96400000-0000-0000-0000-000000000001', current_setting('test.old_claim_token')::uuid),
  false,
  'complete_notification_outbox_job with valid token after lease expiration (before reclaim) returns false'
);

SELECT is(
  public.fail_notification_outbox_job('96400000-0000-0000-0000-000000000001', current_setting('test.old_claim_token')::uuid, 'late fail', 60),
  false,
  'fail_notification_outbox_job with valid token after lease expiration (before reclaim) returns false'
);

SELECT is(
  (SELECT status FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000001'),
  'processing'::public.outbox_status,
  'Expired lease rejection before reclaim leaves job in processing'
);

-- Reclaim via RPC as service_role
SELECT set_config(
  'test.new_claim_token',
  (SELECT claim_token::text FROM public.claim_notification_outbox_jobs(10, 300) WHERE id = '96400000-0000-0000-0000-000000000001'),
  true
);

SELECT isnt(
  current_setting('test.new_claim_token')::uuid,
  current_setting('test.old_claim_token')::uuid,
  'Reclaiming expired job generates a new claim_token distinct from the original'
);

SELECT is((SELECT attempts FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000001'), 2, 'Expired lease reclaim incremented attempts to max_attempts (2)');

-- 3) Stale worker with original claim_token cannot complete, fail, or renew
SELECT is(
  public.complete_notification_outbox_job('96400000-0000-0000-0000-000000000001', current_setting('test.old_claim_token')::uuid),
  false,
  'complete_notification_outbox_job with original claim_token returns false'
);

SELECT is(
  public.fail_notification_outbox_job('96400000-0000-0000-0000-000000000001', current_setting('test.old_claim_token')::uuid, 'stale error', 60),
  false,
  'fail_notification_outbox_job with original claim_token returns false'
);

SELECT is(
  public.renew_notification_outbox_lease('96400000-0000-0000-0000-000000000001', current_setting('test.old_claim_token')::uuid, 300),
  false,
  'renew_notification_outbox_lease with original claim_token returns false'
);

SELECT is((SELECT status FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000001'), 'processing'::public.outbox_status, 'Stale worker with old claim_token leaves job in processing');

-- 4) Completion using the new claim_token succeeds
SELECT is(
  public.complete_notification_outbox_job('96400000-0000-0000-0000-000000000001', current_setting('test.new_claim_token')::uuid),
  true,
  'complete_notification_outbox_job with new claim_token returns true'
);

SELECT is((SELECT status FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000001'), 'sent'::public.outbox_status, 'Completion using new claim_token transitions job to sent');

-- 5) Expired job at attempts = max_attempts is not reclaimed by claim RPC and transitions via dead_letter_expired_outbox_jobs()
RESET ROLE;
INSERT INTO public.notification_outbox (id, event_type, idempotency_key, payload, max_attempts)
VALUES ('96400000-0000-0000-0000-000000000002', 'assignment.published', 'assign-2', '{"id":"2"}'::jsonb, 1);

SET LOCAL ROLE service_role;
SELECT is(
  (SELECT count(*)::int FROM public.claim_notification_outbox_jobs(10, 300) WHERE id = '96400000-0000-0000-0000-000000000002'),
  1,
  'service_role claims second outbox job (max_attempts = 1)'
);

RESET ROLE;
UPDATE public.notification_outbox
SET locked_until = now() - interval '1 minute'
WHERE id = '96400000-0000-0000-0000-000000000002';

SET LOCAL ROLE service_role;
SELECT is(
  (SELECT count(*)::int FROM public.claim_notification_outbox_jobs(10, 300)),
  0,
  'Expired processing job at max_attempts is not reclaimed by claim_notification_outbox_jobs'
);

SELECT is(
  public.dead_letter_expired_outbox_jobs(),
  1,
  'dead_letter_expired_outbox_jobs transitions expired max_attempts job to dead_letter'
);

SELECT is((SELECT status FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000002'), 'dead_letter'::public.outbox_status, 'Job 2 status is dead_letter');

-- 6) Valid fail_notification_outbox_job with unexpired lease transitions to failed
RESET ROLE;
INSERT INTO public.notification_outbox (id, event_type, idempotency_key, payload, max_attempts)
VALUES ('96400000-0000-0000-0000-000000000003', 'assignment.published', 'assign-3', '{"id":"3"}'::jsonb, 2);

SET LOCAL ROLE service_role;
SELECT set_config(
  'test.job3_token',
  (SELECT claim_token::text FROM public.claim_notification_outbox_jobs(10, 300) WHERE id = '96400000-0000-0000-0000-000000000003'),
  true
);

SELECT is(
  public.fail_notification_outbox_job('96400000-0000-0000-0000-000000000003', current_setting('test.job3_token')::uuid, 'transient error', 0),
  true,
  'fail_notification_outbox_job with active lease returns true'
);

SELECT is((SELECT status FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000003'), 'failed'::public.outbox_status, 'Valid failure with active lease transitions job to failed');

-- 7) Wall-clock clock_timestamp() check rejects completion, failure, and renewal once wall-clock passes locked_until even when transaction-start now() is earlier
RESET ROLE;
INSERT INTO public.notification_outbox (id, event_type, idempotency_key, payload, max_attempts)
VALUES ('96400000-0000-0000-0000-000000000004', 'assignment.published', 'assign-4', '{"id":"4"}'::jsonb, 2);

SET LOCAL ROLE service_role;
SELECT set_config(
  'test.job4_token',
  (SELECT claim_token::text FROM public.claim_notification_outbox_jobs(10, 300) WHERE id = '96400000-0000-0000-0000-000000000004'),
  true
);

RESET ROLE;
UPDATE public.notification_outbox
SET locked_until = clock_timestamp() + interval '150 milliseconds'
WHERE id = '96400000-0000-0000-0000-000000000004';

SELECT pg_sleep(0.25);

SET LOCAL ROLE service_role;
SELECT is(
  public.renew_notification_outbox_lease('96400000-0000-0000-0000-000000000004', current_setting('test.job4_token')::uuid, 300),
  false,
  'renew_notification_outbox_lease rejects when wall-clock clock_timestamp() passes locked_until despite earlier now()'
);

SELECT is(
  public.complete_notification_outbox_job('96400000-0000-0000-0000-000000000004', current_setting('test.job4_token')::uuid),
  false,
  'complete_notification_outbox_job rejects when wall-clock clock_timestamp() passes locked_until despite earlier now()'
);

SELECT is(
  public.fail_notification_outbox_job('96400000-0000-0000-0000-000000000004', current_setting('test.job4_token')::uuid, 'late', 60),
  false,
  'fail_notification_outbox_job rejects when wall-clock clock_timestamp() passes locked_until despite earlier now()'
);

SELECT is(
  (SELECT status FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000004'),
  'processing'::public.outbox_status,
  'Wall-clock expired lease rejection leaves job in processing'
);

-- 8) Active-lease renewal succeeds, and trigger rejects expired renewal without silent reclaim
RESET ROLE;
INSERT INTO public.notification_outbox (id, event_type, idempotency_key, payload, max_attempts)
VALUES ('96400000-0000-0000-0000-000000000005', 'assignment.published', 'assign-5', '{"id":"5"}'::jsonb, 2);

SET LOCAL ROLE service_role;
SELECT set_config(
  'test.job5_token',
  (SELECT claim_token::text FROM public.claim_notification_outbox_jobs(10, 300) WHERE id = '96400000-0000-0000-0000-000000000005'),
  true
);

SELECT is(
  public.renew_notification_outbox_lease('96400000-0000-0000-0000-000000000005', current_setting('test.job5_token')::uuid, 300),
  true,
  'renew_notification_outbox_lease succeeds while lease is active'
);

-- Deterministically expire lease between UPDATE WHERE evaluation and trg_outbox_before_update
RESET ROLE;
UPDATE public.notification_outbox
SET locked_until = clock_timestamp() + interval '30 milliseconds'
WHERE id = '96400000-0000-0000-0000-000000000005';

CREATE OR REPLACE FUNCTION pg_temp.stall_before_outbox_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pg_sleep(0.08);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_aaa_stall_lease
  BEFORE UPDATE ON public.notification_outbox
  FOR EACH ROW
  WHEN (
    NEW.id = '96400000-0000-0000-0000-000000000005'
    AND (NEW.status IN ('sent', 'failed') OR NEW.locked_until > clock_timestamp() + interval '1 second')
  )
  EXECUTE FUNCTION pg_temp.stall_before_outbox_update();

SET LOCAL ROLE service_role;
SELECT set_config(
  'test.job5_locked_until',
  (SELECT locked_until::text FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000005'),
  true
);
SELECT is(
  public.renew_notification_outbox_lease('96400000-0000-0000-0000-000000000005', current_setting('test.job5_token')::uuid, 300),
  false,
  'Expired renewal reaching trigger returns false instead of silently reclaiming'
);
SELECT ok(
  (SELECT status = 'processing' AND attempts = 1 AND claim_token = current_setting('test.job5_token')::uuid
          AND locked_until = current_setting('test.job5_locked_until')::timestamptz
   FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000005'),
  'Rejected expired renewal left status, attempts, claim_token, and locked_until unchanged'
);

RESET ROLE;
UPDATE public.notification_outbox
SET locked_until = clock_timestamp() + interval '30 milliseconds'
WHERE id = '96400000-0000-0000-0000-000000000005';

SET LOCAL ROLE service_role;
SELECT set_config(
  'test.job5_locked_until',
  (SELECT locked_until::text FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000005'),
  true
);
SELECT is(
  public.complete_notification_outbox_job('96400000-0000-0000-0000-000000000005', current_setting('test.job5_token')::uuid),
  false,
  'Expired completion reaching trigger returns false and leaves job untouched'
);
SELECT ok(
  (SELECT status = 'processing' AND attempts = 1 AND claim_token = current_setting('test.job5_token')::uuid
          AND locked_until = current_setting('test.job5_locked_until')::timestamptz
   FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000005'),
  'Rejected expired completion left status, attempts, claim_token, and locked_until unchanged'
);

RESET ROLE;
UPDATE public.notification_outbox
SET locked_until = clock_timestamp() + interval '30 milliseconds'
WHERE id = '96400000-0000-0000-0000-000000000005';

SET LOCAL ROLE service_role;
SELECT set_config(
  'test.job5_locked_until',
  (SELECT locked_until::text FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000005'),
  true
);
SELECT is(
  public.fail_notification_outbox_job('96400000-0000-0000-0000-000000000005', current_setting('test.job5_token')::uuid, 'late stall', 60),
  false,
  'Expired failure reaching trigger returns false and leaves job untouched'
);
SELECT ok(
  (SELECT status = 'processing' AND attempts = 1 AND claim_token = current_setting('test.job5_token')::uuid
          AND locked_until = current_setting('test.job5_locked_until')::timestamptz
   FROM public.notification_outbox WHERE id = '96400000-0000-0000-0000-000000000005'),
  'Rejected expired failure left status, attempts, claim_token, and locked_until unchanged'
);

RESET ROLE;
DROP TRIGGER trg_aaa_stall_lease ON public.notification_outbox;

-- Device token cross-account protection & register_device_token rebinding
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1e_a1@classhub.test"}';
SELECT lives_ok(
  $$SELECT public.register_device_token('android', 'fcm-device-token-123')$$,
  'Student A1 can register device token via register_device_token RPC'
);

SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000006","role":"authenticated","email":"stu1e_b1@classhub.test"}';
SELECT throws_ok(
  $$INSERT INTO public.device_tokens (user_id, platform, push_token) VALUES ('16000000-0000-0000-0000-000000000006', 'android', 'fcm-device-token-123')$$,
  '23505', NULL,
  'Direct duplicate device token insert by another user rejected'
);

SELECT lives_ok(
  $$SELECT public.register_device_token('android', 'fcm-device-token-123')$$,
  'Student B1 can safely rebind shared device token via register_device_token RPC'
);

SELECT throws_ok(
  $$UPDATE public.device_tokens SET push_token = 'tampered-token' WHERE push_token = 'fcm-device-token-123'$$,
  '42501', NULL,
  'Authenticated user cannot mutate device_tokens.push_token'
);

-- service_role can deactivate device token while preserving existing user_id
SET LOCAL ROLE service_role;
RESET request.jwt.claims;
SELECT lives_ok(
  $$UPDATE public.device_tokens SET is_active = false WHERE push_token = 'fcm-device-token-123'$$,
  'service_role can deactivate device_tokens.is_active'
);
SELECT ok(
  (SELECT NOT is_active AND user_id = '16000000-0000-0000-0000-000000000006'::uuid
   FROM public.device_tokens WHERE push_token = 'fcm-device-token-123'),
  'service_role deactivation preserves existing device_tokens.user_id'
);
SET LOCAL ROLE authenticated;

-- Student A1 no longer owns rebound token and cannot read Student B1 preferences
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1e_a1@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.device_tokens), 0, 'Student A1 no longer sees rebound device token');
SELECT throws_ok($$SELECT * FROM public.notification_outbox$$, '42501', NULL, 'Authenticated student cannot read notification_outbox');

-- Deferred consistency test: leaving request approved while version is draft fails on SET CONSTRAINTS ALL IMMEDIATE
RESET ROLE;
RESET request.jwt.claims;
INSERT INTO public.timetable_versions (id, section_id, academic_term_id, created_by, version, status)
VALUES ('96000000-0000-0000-0000-000000000003', '46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', 1, 'draft');

INSERT INTO public.timetable_requests (id, section_id, academic_term_id, requested_by, assigned_faculty_id, resulting_version_id, status)
VALUES ('96200000-0000-0000-0000-000000000003', '46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', '66000000-0000-0000-0000-000000000002', '96000000-0000-0000-0000-000000000003', 'approved');

SELECT throws_ok(
  $$SET CONSTRAINTS ALL IMMEDIATE$$,
  'P0001', NULL,
  'Deferred consistency constraint rejects mismatched request/version status'
);

-- Align version to approved so transaction can continue cleanly
UPDATE public.timetable_versions SET status = 'submitted_for_review' WHERE id = '96000000-0000-0000-0000-000000000003';
UPDATE public.timetable_versions SET status = 'approved' WHERE id = '96000000-0000-0000-0000-000000000003';
SELECT lives_ok($$SET CONSTRAINTS ALL IMMEDIATE$$, 'Deferred consistency constraint passes once request and version match');

-- ---------------------------------------------------------------------------
-- 6. Private Storage DB-Relationship Authorization & Server-Only Writes (9 tests)
-- ---------------------------------------------------------------------------
-- Seed Section B material, Section A timetable file, and avatars as postgres
INSERT INTO public.materials (id, subject_id, academic_term_id, uploaded_by, title, file_path, status, published_at)
VALUES ('96500000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000003', 'Sec B CV Notes', '46000000-0000-0000-0000-000000000002/cv/notes.pdf', 'published', now());
INSERT INTO public.material_section_targets (material_id, subject_id, section_id, academic_term_id)
VALUES ('96500000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001');

INSERT INTO storage.objects (id, bucket_id, name, owner) VALUES
  ('96600000-0000-0000-0000-000000000001', 'learning-materials', '46000000-0000-0000-0000-000000000002/cv/notes.pdf', '16000000-0000-0000-0000-000000000003'),
  ('96600000-0000-0000-0000-000000000002', 'official-timetables', '46000000-0000-0000-0000-000000000001/2026/tt.pdf', '16000000-0000-0000-0000-000000000001'),
  ('96600000-0000-0000-0000-000000000003', 'profile-avatars', '16000000-0000-0000-0000-000000000005/avatar.png', '16000000-0000-0000-0000-000000000005'),
  ('96600000-0000-0000-0000-000000000004', 'profile-avatars', '16000000-0000-0000-0000-000000000006/avatar.png', '16000000-0000-0000-0000-000000000006');

-- Audit: zero non-SELECT policies exist on storage.objects across all migrations
SELECT is(
  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND cmd <> 'SELECT'),
  0,
  'Zero non-SELECT policies exist on storage.objects (server-only writes)'
);

-- anon sees 0 private objects
SET LOCAL ROLE anon;
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id IN ('learning-materials', 'assignment-submissions', 'official-timetables', 'profile-avatars')), 0, 'anon sees 0 objects across all 4 private buckets');

-- Student A1 sees Section A published timetable & own avatar, but NOT Section B material or Student B1 avatar
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1e_a1@classhub.test"}';

SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'learning-materials'), 0, 'Student A1 cannot read Section B learning-materials object');
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'official-timetables'), 1, 'Student A1 can read published Section A official-timetables object');
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'profile-avatars'), 1, 'Student A1 can read only own profile-avatars object');

-- Direct client INSERT into private buckets is denied
SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name) VALUES ('learning-materials', '46000000-0000-0000-0000-000000000001/evil.pdf')$$,
  '42501', NULL, 'Student A1 cannot directly INSERT into learning-materials'
);

SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name) VALUES ('profile-avatars', '16000000-0000-0000-0000-000000000005/evil.png')$$,
  '42501', NULL, 'Student A1 cannot directly INSERT into profile-avatars (server-only writes)'
);

SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name) VALUES ('assignment-submissions', '46000000-0000-0000-0000-000000000001/evil.pdf')$$,
  '42501', NULL, 'Student A1 cannot directly INSERT into assignment-submissions (server-only writes)'
);

-- Student B1 CAN read Section B material, then loses access immediately when material is archived/unpublished
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000006","role":"authenticated","email":"stu1e_b1@classhub.test"}';
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'learning-materials'), 1, 'Student B1 can read published Section B learning-materials object');

RESET ROLE;
UPDATE public.materials SET status = 'archived' WHERE id = '96500000-0000-0000-0000-000000000001';

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000006","role":"authenticated","email":"stu1e_b1@classhub.test"}';
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'learning-materials'), 0, 'Student B1 loses Storage access immediately when DB material is unpublished/archived');

-- Faculty A cannot directly INSERT into official-timetables
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1e_a@classhub.test"}';
SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name) VALUES ('official-timetables', '46000000-0000-0000-0000-000000000001/2026/fac-evil.pdf')$$,
  '42501', NULL, 'Faculty A cannot directly INSERT into official-timetables (server-only writes)'
);

-- A. Official timetable files: prevent cross-section reference forgery
RESET ROLE;
RESET request.jwt.claims;
INSERT INTO public.timetable_versions (id, section_id, academic_term_id, created_by, version, status)
VALUES
  ('96000000-0000-0000-0000-000000000010', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', 10, 'draft'),
  ('96000000-0000-0000-0000-000000000011', '46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', 11, 'draft');
INSERT INTO public.timetable_files (timetable_version_id, file_path, file_type)
VALUES ('96000000-0000-0000-0000-000000000011', '46000000-0000-0000-0000-000000000002/2026/sec-b-tt.pdf', 'application/pdf');
UPDATE public.timetable_versions SET status = 'submitted_for_review' WHERE id = '96000000-0000-0000-0000-000000000011';
UPDATE public.timetable_versions SET status = 'approved' WHERE id = '96000000-0000-0000-0000-000000000011';
UPDATE public.timetable_versions SET status = 'published' WHERE id = '96000000-0000-0000-0000-000000000011';
INSERT INTO storage.objects (id, bucket_id, name, owner)
VALUES ('96600000-0000-0000-0000-000000000011', 'official-timetables', '46000000-0000-0000-0000-000000000002/2026/sec-b-tt.pdf', '16000000-0000-0000-0000-000000000001');

-- Student B1 cannot read Section A timetable even knowing exact path
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000006","role":"authenticated","email":"stu1e_b1@classhub.test"}';
SELECT is(
  (SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'official-timetables' AND name = '46000000-0000-0000-0000-000000000001/2026/tt.pdf'),
  0,
  'Student B1 cannot access Section A official-timetables object even by exact path'
);

-- CR Admin A cannot insert or update timetable_files to reference Section B file
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000004","role":"authenticated","email":"cra1e@classhub.test"}';
SELECT throws_ok(
  $$INSERT INTO public.timetable_files (timetable_version_id, file_path, file_type)
    VALUES ('96000000-0000-0000-0000-000000000010', '46000000-0000-0000-0000-000000000002/2026/sec-b-tt.pdf', 'application/pdf')$$,
  '42501', NULL,
  'CR Admin A cannot insert timetable_files referencing Section B object'
);

SELECT throws_ok(
  $$UPDATE public.timetable_files SET file_path = '46000000-0000-0000-0000-000000000002/2026/sec-b-tt.pdf' WHERE timetable_version_id = '96000000-0000-0000-0000-000000000002'$$,
  '42501', NULL,
  'CR Admin A cannot update timetable_files to reference Section B object'
);

-- Faculty A cannot insert timetable_files referencing Section B file
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1e_a@classhub.test"}';
SELECT throws_ok(
  $$INSERT INTO public.timetable_files (timetable_version_id, file_path, file_type)
    VALUES ('96000000-0000-0000-0000-000000000010', '46000000-0000-0000-0000-000000000002/2026/sec-b-tt.pdf', 'application/pdf')$$,
  '42501', NULL,
  'Faculty A cannot insert timetable_files referencing Section B object'
);

-- CR Admin A still cannot read Section B timetable object
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000004","role":"authenticated","email":"cra1e@classhub.test"}';
SELECT is(
  public.can_read_official_timetable_object('46000000-0000-0000-0000-000000000002/2026/sec-b-tt.pdf'),
  false,
  'CR Admin A denied read access to Section B official-timetables object'
);

-- Even service_role cannot insert a cross-section file_path into timetable_files
SET LOCAL ROLE service_role;
RESET request.jwt.claims;
SELECT throws_ok(
  $$INSERT INTO public.timetable_files (timetable_version_id, file_path, file_type)
    VALUES ('96000000-0000-0000-0000-000000000010', '46000000-0000-0000-0000-000000000002/2026/sec-b-tt.pdf', 'application/pdf')$$,
  '42501', NULL,
  'enforce_timetable_file_path rejects cross-section file_path even under service_role'
);

-- B. Assignment submission files: prevent cross-student & cross-section reference forgery
RESET ROLE;
INSERT INTO public.assignments (id, subject_id, academic_term_id, created_by, title, status, published_at)
VALUES
  ('96700000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000002', 'Sec A HW', 'published', now()),
  ('96700000-0000-0000-0000-000000000002', '76100000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000003', 'Sec B HW', 'published', now());

INSERT INTO public.assignment_section_targets (assignment_id, subject_id, section_id, academic_term_id)
VALUES
  ('96700000-0000-0000-0000-000000000001', '76100000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '36000000-0000-0000-0000-000000000001'),
  ('96700000-0000-0000-0000-000000000002', '76100000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000002', '36000000-0000-0000-0000-000000000001');

INSERT INTO public.assignment_questions (id, assignment_id, prompt, question_type, marks, sort_order)
VALUES
  ('96800000-0000-0000-0000-000000000001', '96700000-0000-0000-0000-000000000001', 'Upload A', 'file_upload', 10, 1),
  ('96800000-0000-0000-0000-000000000002', '96700000-0000-0000-0000-000000000002', 'Upload B', 'file_upload', 10, 1);

INSERT INTO public.submissions (id, assignment_id, section_id, student_id, attempt_number, status)
VALUES
  ('96900000-0000-0000-0000-000000000001', '96700000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001', '56000000-0000-0000-0000-000000000001', 1, 'draft'),
  ('96900000-0000-0000-0000-000000000002', '96700000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000002', '56000000-0000-0000-0000-000000000002', 1, 'draft');

INSERT INTO public.submission_answers (id, submission_id, assignment_id, question_id, file_path)
VALUES
  ('96a00000-0000-0000-0000-000000000001', '96900000-0000-0000-0000-000000000001', '96700000-0000-0000-0000-000000000001', '96800000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000001/96700000-0000-0000-0000-000000000001/96900000-0000-0000-0000-000000000001/a1.pdf'),
  ('96a00000-0000-0000-0000-000000000002', '96900000-0000-0000-0000-000000000002', '96700000-0000-0000-0000-000000000002', '96800000-0000-0000-0000-000000000002', '46000000-0000-0000-0000-000000000002/96700000-0000-0000-0000-000000000002/96900000-0000-0000-0000-000000000002/b1.pdf');

INSERT INTO storage.objects (id, bucket_id, name, owner)
VALUES
  ('96600000-0000-0000-0000-000000000021', 'assignment-submissions', '46000000-0000-0000-0000-000000000001/96700000-0000-0000-0000-000000000001/96900000-0000-0000-0000-000000000001/a1.pdf', '16000000-0000-0000-0000-000000000005'),
  ('96600000-0000-0000-0000-000000000022', 'assignment-submissions', '46000000-0000-0000-0000-000000000002/96700000-0000-0000-0000-000000000002/96900000-0000-0000-0000-000000000002/b1.pdf', '16000000-0000-0000-0000-000000000006');

-- Student A1 sees only own submission object, not Student B1's
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1e_a1@classhub.test"}';
SELECT is(
  (SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'assignment-submissions'),
  1,
  'Student A1 can read only own assignment-submissions object'
);

SELECT is(
  public.can_read_assignment_submission_object('46000000-0000-0000-0000-000000000002/96700000-0000-0000-0000-000000000002/96900000-0000-0000-0000-000000000002/b1.pdf'),
  false,
  'Student A1 cannot read Student B1 assignment-submissions object'
);

SELECT ok(
  NOT has_column_privilege(
    'authenticated',
    'public.submission_answers',
    'file_path',
    'UPDATE'
  ),
  'authenticated cannot update submission_answers.file_path'
);

-- Student A1 cannot manufacture access via submission_answers.file_path UPDATE or INSERT
SELECT throws_ok(
  $$UPDATE public.submission_answers SET file_path = '46000000-0000-0000-0000-000000000002/96700000-0000-0000-0000-000000000002/96900000-0000-0000-0000-000000000002/b1.pdf' WHERE id = '96a00000-0000-0000-0000-000000000001'$$,
  '42501', NULL,
  'Student A1 cannot update submission_answers.file_path to another student file'
);

DELETE FROM public.submission_answers WHERE id = '96a00000-0000-0000-0000-000000000001';
SELECT throws_ok(
  $$INSERT INTO public.submission_answers (submission_id, assignment_id, question_id, file_path)
    VALUES ('96900000-0000-0000-0000-000000000001', '96700000-0000-0000-0000-000000000001', '96800000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000002/96700000-0000-0000-0000-000000000002/96900000-0000-0000-0000-000000000002/b1.pdf')$$,
  '42501', NULL,
  'Student A1 cannot insert submission_answers with client-supplied file_path'
);

-- Student B1 sees only own submission object, not Student A1's
SET LOCAL request.jwt.claims = '{"sub":"16000000-0000-0000-0000-000000000006","role":"authenticated","email":"stu1e_b1@classhub.test"}';
SELECT is(
  (SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'assignment-submissions'),
  1,
  'Student B1 can read only own assignment-submissions object'
);

-- Even as postgres, guard_submission_answer_file_path rejects a cross-submission file_path
RESET ROLE;
RESET request.jwt.claims;
SELECT throws_ok(
  $$INSERT INTO public.submission_answers (submission_id, assignment_id, question_id, file_path)
    VALUES ('96900000-0000-0000-0000-000000000001', '96700000-0000-0000-0000-000000000001', '96800000-0000-0000-0000-000000000001', '46000000-0000-0000-0000-000000000002/96700000-0000-0000-0000-000000000002/96900000-0000-0000-0000-000000000002/b1.pdf')$$,
  '42501', NULL,
  'guard_submission_answer_file_path rejects cross-submission file_path even under postgres'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;

-- Phase 1C pgTAP Tests: Subjects, Offerings, Faculty Assignments, Syllabus, Modules, Materials & Announcements
-- Run against local Supabase stack only.

BEGIN;

SELECT plan(45);

-- ---------------------------------------------------------------------------
-- 1. Seed fixtures covering Sections A, B, and C
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('14000000-0000-0000-0000-000000000001', 'admin1c@classhub.test'),
  ('14000000-0000-0000-0000-000000000002', 'fac1@classhub.test'),
  ('14000000-0000-0000-0000-000000000003', 'fac2@classhub.test'),
  ('14000000-0000-0000-0000-000000000004', 'cra1c@classhub.test'),
  ('14000000-0000-0000-0000-000000000005', 'crb1c@classhub.test'),
  ('14000000-0000-0000-0000-000000000006', 'stu_a@classhub.test'),
  ('14000000-0000-0000-0000-000000000007', 'stu_b@classhub.test'),
  ('14000000-0000-0000-0000-000000000008', 'stu_c@classhub.test');

INSERT INTO public.profiles (id, display_name, status) VALUES
  ('14000000-0000-0000-0000-000000000001', 'Main Admin 1C', 'active'),
  ('14000000-0000-0000-0000-000000000002', 'Faculty One 1C', 'active'),
  ('14000000-0000-0000-0000-000000000003', 'Faculty Two 1C', 'active'),
  ('14000000-0000-0000-0000-000000000004', 'CR Section A 1C', 'active'),
  ('14000000-0000-0000-0000-000000000005', 'CR Section B 1C', 'active'),
  ('14000000-0000-0000-0000-000000000006', 'Student A 1C', 'active'),
  ('14000000-0000-0000-0000-000000000007', 'Student B 1C', 'active'),
  ('14000000-0000-0000-0000-000000000008', 'Student C 1C', 'active');

INSERT INTO public.departments (id, name, code) VALUES
  ('24000000-0000-0000-0000-000000000001', 'CSE (AI & ML) 1C', 'CSE-AIML-1C');

UPDATE public.academic_terms SET is_active = false WHERE is_active = true;
INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active) VALUES
  ('34000000-0000-0000-0000-000000000001', '2026-Sem1-1C', '2026-01-01', '2026-06-30', true),
  ('34000000-0000-0000-0000-000000000002', '2025-Sem2-1C', '2025-07-01', '2025-12-31', false);

INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
  ('44000000-0000-0000-0000-000000000001', '24000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', 'Section A 1C', 'a', true),
  ('44000000-0000-0000-0000-000000000002', '24000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', 'Section B 1C', 'b', true),
  ('44000000-0000-0000-0000-000000000003', '24000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', 'Section C 1C', 'c', true);

INSERT INTO public.students (id, profile_id, roll_number, status) VALUES
  ('54000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000006', '1C-A-001', 'active'),
  ('54000000-0000-0000-0000-000000000002', '14000000-0000-0000-0000-000000000007', '1C-B-001', 'active'),
  ('54000000-0000-0000-0000-000000000003', '14000000-0000-0000-0000-000000000008', '1C-C-001', 'active');

INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, status, created_by) VALUES
  ('54000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', 'active', '14000000-0000-0000-0000-000000000001'),
  ('54000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000002', '34000000-0000-0000-0000-000000000001', 'active', '14000000-0000-0000-0000-000000000001'),
  ('54000000-0000-0000-0000-000000000003', '44000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001', 'active', '14000000-0000-0000-0000-000000000001');

INSERT INTO public.faculty_profiles (id, profile_id, employee_code, status) VALUES
  ('64000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000002', 'FAC-1C-01', 'active'),
  ('64000000-0000-0000-0000-000000000002', '14000000-0000-0000-0000-000000000003', 'FAC-1C-02', 'active');

INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
  ('14000000-0000-0000-0000-000000000001', 'main_admin', NULL),
  ('14000000-0000-0000-0000-000000000002', 'faculty', NULL),
  ('14000000-0000-0000-0000-000000000003', 'faculty', NULL),
  ('14000000-0000-0000-0000-000000000004', 'cr_admin', '44000000-0000-0000-0000-000000000001'),
  ('14000000-0000-0000-0000-000000000005', 'cr_admin', '44000000-0000-0000-0000-000000000002'),
  ('14000000-0000-0000-0000-000000000006', 'student', NULL),
  ('14000000-0000-0000-0000-000000000007', 'student', NULL),
  ('14000000-0000-0000-0000-000000000008', 'student', NULL);

INSERT INTO public.role_permissions (role, permission_key) VALUES
  ('faculty', 'faculty.manage_subjects'),
  ('faculty', 'faculty.publish_materials'),
  ('cr_admin', 'section.manage_announcements')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Structural, Privilege & Helper Security Checks (4 tests)
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN (
       'subjects', 'subject_offerings', 'faculty_subject_assignments',
       'syllabus_versions', 'modules', 'materials', 'material_section_targets',
       'announcements', 'announcement_section_targets'
     )
     AND c.relrowsecurity AND c.relforcerowsecurity),
  9,
  'All 9 Phase 1C tables have ENABLE and FORCE ROW LEVEL SECURITY'
);

SELECT is(
  (SELECT count(*)::int FROM information_schema.table_privileges
   WHERE table_schema = 'public'
     AND table_name IN (
       'subjects', 'subject_offerings', 'faculty_subject_assignments',
       'syllabus_versions', 'modules', 'materials', 'material_section_targets',
       'announcements', 'announcement_section_targets'
     )
     AND grantee IN ('anon', 'PUBLIC', 'service_role')),
  0,
  'anon, PUBLIC, and service_role have zero privileges on all 9 Phase 1C tables'
);

SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN (
       'is_assigned_faculty', 'is_assigned_faculty_for_subject',
       'is_assigned_faculty_in_section', 'has_faculty_permission'
     )
     AND p.prosecdef = true
     AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = 'postgres')
     AND 'search_path=public, pg_temp' = ANY(p.proconfig)),
  4,
  'All 4 Phase 1C helpers are SECURITY DEFINER, owned by postgres, with fixed search_path'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.is_assigned_faculty(uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.is_assigned_faculty(uuid, uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.is_assigned_faculty(uuid, uuid)', 'EXECUTE'),
  'is_assigned_faculty is executable only by authenticated'
);

-- ---------------------------------------------------------------------------
-- 3. Main Admin Subject Management, Offerings & Assignments (8 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"14000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1c@classhub.test"}';

SELECT lives_ok(
  $$INSERT INTO public.subjects (id, department_id, code, name)
    VALUES
      ('74000000-0000-0000-0000-000000000001', '24000000-0000-0000-0000-000000000001', 'AI301', 'Machine Learning'),
      ('74000000-0000-0000-0000-000000000002', '24000000-0000-0000-0000-000000000001', 'AI302', 'Deep Learning')$$,
  'Main Admin can create reusable subjects'
);

-- Offer AI301 to Sections A and B (NOT Section C), and AI302 to Section C
SELECT lives_ok(
  $$INSERT INTO public.subject_offerings (id, subject_id, section_id, academic_term_id)
    VALUES
      ('75000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001'),
      ('75000000-0000-0000-0000-000000000002', '74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000002', '34000000-0000-0000-0000-000000000001'),
      ('75000000-0000-0000-0000-000000000003', '74000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001')$$,
  'Main Admin can create subject_offerings'
);

SELECT throws_ok(
  $$INSERT INTO public.subject_offerings (subject_id, section_id, academic_term_id)
    VALUES ('74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001')$$,
  '23505', NULL,
  'Duplicate subject_offerings for same subject, section, and term rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.subject_offerings (subject_id, section_id, academic_term_id)
    VALUES ('74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000002')$$,
  '23503', NULL,
  'subject_offerings with mismatched (section_id, academic_term_id) rejected by composite FK'
);

-- Assign Faculty 1 to AI301 in Section A & Section B; Faculty 2 to AI302 in Section C
SELECT lives_ok(
  $$INSERT INTO public.faculty_subject_assignments (faculty_id, subject_id, section_id, academic_term_id)
    VALUES
      ('64000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001'),
      ('64000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000002', '34000000-0000-0000-0000-000000000001'),
      ('64000000-0000-0000-0000-000000000002', '74000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001')$$,
  'Main Admin can assign faculty to offered subjects and sections'
);

SELECT throws_ok(
  $$INSERT INTO public.faculty_subject_assignments (faculty_id, subject_id, section_id, academic_term_id)
    VALUES ('64000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001')$$,
  '23503', NULL,
  'Cannot assign faculty to a section where subject is not offered (composite FK)'
);

-- Main Admin creates a published global announcement
SELECT lives_ok(
  $$INSERT INTO public.announcements (id, academic_term_id, created_by, title, body, is_global, status, published_at)
    VALUES ('94000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000001', 'Global Notice', 'Welcome all sections', true, 'published', now())$$,
  'Main Admin can publish a global announcement'
);

-- Even Main Admin cannot target a material to Section C where AI301 is not offered
INSERT INTO public.materials (id, subject_id, academic_term_id, uploaded_by, title, status)
VALUES ('84000000-0000-0000-0000-000000000099', '74000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000001', 'Admin Test Material', 'draft');

SELECT throws_ok(
  $$INSERT INTO public.material_section_targets (material_id, subject_id, section_id, academic_term_id)
    VALUES ('84000000-0000-0000-0000-000000000099', '74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001')$$,
  '23503', NULL,
  'Main Admin cannot target material to Section C where AI301 is not offered (composite FK)'
);

-- ---------------------------------------------------------------------------
-- 4. Faculty 1: Assigned vs Unassigned, Syllabus History, Modules & Materials (13 tests)
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"14000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1@classhub.test"}';

SELECT is((SELECT count(*)::int FROM public.subjects), 1, 'Faculty 1 sees only assigned subject AI301 (not AI302)');

SELECT throws_ok(
  $$INSERT INTO public.faculty_subject_assignments (faculty_id, subject_id, section_id, academic_term_id)
    VALUES ('64000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001')$$,
  '42501', NULL,
  'Faculty 1 cannot self-assign to AI302'
);

-- Historical syllabus version preservation (v1 archived, v2 published)
SELECT lives_ok(
  $$INSERT INTO public.syllabus_versions (id, subject_offering_id, version, file_path, status, created_by)
    VALUES
      ('76000000-0000-0000-0000-000000000001', '75000000-0000-0000-0000-000000000001', 1, 'sec-a/ai301/syl-v1.pdf', 'archived', '14000000-0000-0000-0000-000000000002'),
      ('76000000-0000-0000-0000-000000000002', '75000000-0000-0000-0000-000000000001', 2, 'sec-a/ai301/syl-v2.pdf', 'published', '14000000-0000-0000-0000-000000000002')$$,
  'Faculty 1 can maintain archived v1 and published v2 syllabus versions'
);

SELECT throws_ok(
  $$INSERT INTO public.syllabus_versions (subject_offering_id, version, status, created_by)
    VALUES ('75000000-0000-0000-0000-000000000003', 1, 'published', '14000000-0000-0000-0000-000000000002')$$,
  '42501', NULL,
  'Faculty 1 cannot create syllabus for unassigned AI302'
);

-- Modules under assigned AI301
SELECT lives_ok(
  $$INSERT INTO public.modules (id, subject_id, syllabus_version_id, module_number, title)
    VALUES ('77000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000001', '76000000-0000-0000-0000-000000000002', 1, 'Unit 1: Supervised Learning')$$,
  'Faculty 1 can create module under assigned AI301'
);

SELECT throws_ok(
  $$INSERT INTO public.modules (subject_id, module_number, title)
    VALUES ('74000000-0000-0000-0000-000000000002', 1, 'Unassigned Module')$$,
  '42501', NULL,
  'Faculty 1 cannot create module under unassigned AI302'
);

-- Materials: 1 published for Section A only, 1 draft for Section B
SELECT lives_ok(
  $$INSERT INTO public.materials (id, subject_id, academic_term_id, module_id, uploaded_by, title, status, published_at)
    VALUES
      ('84000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000002', 'AI301 Lecture 1', 'published', now()),
      ('84000000-0000-0000-0000-000000000002', '74000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000002', 'AI301 Draft Notes', 'draft', NULL)$$,
  'Faculty 1 can create published and draft materials for assigned AI301'
);

SELECT lives_ok(
  $$INSERT INTO public.material_section_targets (material_id, subject_id, section_id, academic_term_id)
    VALUES
      ('84000000-0000-0000-0000-000000000001', '74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001'),
      ('84000000-0000-0000-0000-000000000002', '74000000-0000-0000-0000-000000000001', '44000000-0000-0000-0000-000000000002', '34000000-0000-0000-0000-000000000001')$$,
  'Faculty 1 can target assigned Sections A and B'
);

SELECT throws_ok(
  $$INSERT INTO public.materials (subject_id, academic_term_id, uploaded_by, title, status)
    VALUES ('74000000-0000-0000-0000-000000000002', '34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000002', 'Evil Material', 'published')$$,
  '42501', NULL,
  'Faculty 1 cannot create material for unassigned AI302'
);

-- Faculty 1 announcement targeting: allowed for A, denied for C (unassigned), cannot create global
SELECT lives_ok(
  $$INSERT INTO public.announcements (id, academic_term_id, created_by, title, body, is_global, status, published_at)
    VALUES ('94000000-0000-0000-0000-000000000002', '34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000002', 'Section A Quiz', 'Next week', false, 'published', now())$$,
  'Faculty 1 can publish section announcement'
);

SELECT lives_ok(
  $$INSERT INTO public.announcement_section_targets (announcement_id, section_id, academic_term_id)
    VALUES ('94000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001')$$,
  'Faculty 1 can target announcement to assigned Section A'
);

SELECT throws_ok(
  $$INSERT INTO public.announcement_section_targets (announcement_id, section_id, academic_term_id)
    VALUES ('94000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001')$$,
  '42501', NULL,
  'Faculty 1 cannot target announcement to unassigned Section C'
);

SELECT throws_ok(
  $$INSERT INTO public.announcements (academic_term_id, created_by, title, body, is_global, status)
    VALUES ('34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000002', 'Fake Global', 'Nope', true, 'published')$$,
  '42501', NULL,
  'Faculty 1 cannot create global announcement'
);

-- ---------------------------------------------------------------------------
-- 5. Faculty 2: Cannot hijack Faculty 1 materials/announcements (3 tests)
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"14000000-0000-0000-0000-000000000003","role":"authenticated","email":"fac2@classhub.test"}';

UPDATE public.materials SET title = 'Hijacked' WHERE id = '84000000-0000-0000-0000-000000000001';
DELETE FROM public.materials WHERE id = '84000000-0000-0000-0000-000000000001';
UPDATE public.announcements SET title = 'Hijacked' WHERE id = '94000000-0000-0000-0000-000000000002';

RESET ROLE;
SELECT is((SELECT title FROM public.materials WHERE id = '84000000-0000-0000-0000-000000000001'), 'AI301 Lecture 1', 'Faculty 2 cannot update or delete Faculty 1 material');
SELECT is((SELECT title FROM public.announcements WHERE id = '94000000-0000-0000-0000-000000000002'), 'Section A Quiz', 'Faculty 2 cannot update Faculty 1 announcement');

-- Seed Section C published material via postgres (by Faculty 2) for Student isolation tests
INSERT INTO public.materials (id, subject_id, academic_term_id, uploaded_by, title, status, published_at)
VALUES ('84000000-0000-0000-0000-000000000003', '74000000-0000-0000-0000-000000000002', '34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000003', 'AI302 Sec C Only', 'published', now());
INSERT INTO public.material_section_targets (material_id, subject_id, section_id, academic_term_id)
VALUES ('84000000-0000-0000-0000-000000000003', '74000000-0000-0000-0000-000000000002', '44000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001');

SELECT is((SELECT count(*)::int FROM public.syllabus_versions WHERE subject_offering_id = '75000000-0000-0000-0000-000000000001'), 2, 'Both archived v1 and published v2 syllabus versions are preserved');

-- ---------------------------------------------------------------------------
-- 6. Student Section Isolation (A, B, C) & Forged IDs (11 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

-- Student A: sees AI301, published v2 syllabus (not archived v1), AI301 Lecture 1 (not B draft, not C material), Global Notice + Section A Quiz
SET LOCAL request.jwt.claims = '{"sub":"14000000-0000-0000-0000-000000000006","role":"authenticated","email":"stu_a@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.subjects), 1, 'Student A sees only Section A offered subject AI301');
SELECT is((SELECT count(*)::int FROM public.syllabus_versions), 1, 'Student A sees only published syllabus v2 (not archived v1)');
SELECT is((SELECT count(*)::int FROM public.materials), 1, 'Student A sees only published Section A material');
SELECT is((SELECT count(*)::int FROM public.announcements), 2, 'Student A sees Global Notice and Section A Quiz');

-- Student B: sees AI301, 0 materials (B target is draft), 1 announcement (Global Notice only, not Section A Quiz)
SET LOCAL request.jwt.claims = '{"sub":"14000000-0000-0000-0000-000000000007","role":"authenticated","email":"stu_b@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.subjects), 1, 'Student B sees only Section B offered subject AI301');
SELECT is((SELECT count(*)::int FROM public.materials), 0, 'Student B cannot see unpublished draft material targeted to Section B');
SELECT is((SELECT count(*)::int FROM public.announcements), 1, 'Student B sees Global Notice only (not Section A Quiz)');

-- Student C: sees AI302 only, AI302 Sec C Only material, Global Notice only
SET LOCAL request.jwt.claims = '{"sub":"14000000-0000-0000-0000-000000000008","role":"authenticated","email":"stu_c@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.subjects), 1, 'Student C sees only Section C offered subject AI302');
SELECT is((SELECT count(*)::int FROM public.materials), 1, 'Student C sees only Section C published material');
SELECT is((SELECT count(*)::int FROM public.announcements), 1, 'Student C sees Global Notice only');

-- Student C attempting to forge material/announcement into Section A
SELECT throws_ok(
  $$INSERT INTO public.materials (subject_id, academic_term_id, uploaded_by, title, status)
    VALUES ('74000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000008', 'Forged', 'published')$$,
  '42501', NULL,
  'Student cannot insert materials'
);

-- ---------------------------------------------------------------------------
-- 7. CR Admin Isolation & Material/Announcement Boundaries (7 tests)
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"14000000-0000-0000-0000-000000000004","role":"authenticated","email":"cra1c@classhub.test"}';

-- CR A cannot modify faculty-owned material without section.manage_materials
UPDATE public.materials SET title = 'CR Hijacked' WHERE id = '84000000-0000-0000-0000-000000000001';

-- CR A can create section announcement and target Section A, but NOT Section B
SELECT lives_ok(
  $$INSERT INTO public.announcements (id, academic_term_id, created_by, title, body, is_global, status, published_at)
    VALUES ('94000000-0000-0000-0000-000000000003', '34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000004', 'CR A Notice', 'Section A only', false, 'published', now())$$,
  'CR Admin A can create section announcement'
);

SELECT lives_ok(
  $$INSERT INTO public.announcement_section_targets (announcement_id, section_id, academic_term_id)
    VALUES ('94000000-0000-0000-0000-000000000003', '44000000-0000-0000-0000-000000000001', '34000000-0000-0000-0000-000000000001')$$,
  'CR Admin A can target announcement to Section A'
);

SELECT throws_ok(
  $$INSERT INTO public.announcement_section_targets (announcement_id, section_id, academic_term_id)
    VALUES ('94000000-0000-0000-0000-000000000003', '44000000-0000-0000-0000-000000000002', '34000000-0000-0000-0000-000000000001')$$,
  '42501', NULL,
  'CR Admin A cannot target announcement to Section B'
);

SELECT throws_ok(
  $$INSERT INTO public.announcements (academic_term_id, created_by, title, body, is_global, status)
    VALUES ('34000000-0000-0000-0000-000000000001', '14000000-0000-0000-0000-000000000004', 'CR Global', 'Nope', true, 'published')$$,
  '42501', NULL,
  'CR Admin A cannot create global announcement'
);

-- CR A cannot update Main Admin's published global announcement
UPDATE public.announcements SET title = 'CR Global Hijack' WHERE id = '94000000-0000-0000-0000-000000000001';

RESET ROLE;
SELECT is((SELECT title FROM public.materials WHERE id = '84000000-0000-0000-0000-000000000001'), 'AI301 Lecture 1', 'CR Admin A cannot modify faculty material without section.manage_materials');
SELECT is((SELECT title FROM public.announcements WHERE id = '94000000-0000-0000-0000-000000000001'), 'Global Notice', 'CR Admin A cannot modify Main Admin global announcement');

SELECT * FROM finish();
ROLLBACK;

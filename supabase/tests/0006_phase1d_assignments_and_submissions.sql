-- Phase 1D pgTAP Tests: Assignments, Answer Keys, Submissions, Grades & Submission Events
-- Run against local Supabase stack only.

BEGIN;

SELECT plan(58);

-- ---------------------------------------------------------------------------
-- 1. Seed fixtures covering Sections A, B, and C
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('15000000-0000-0000-0000-000000000001', 'admin1d@classhub.test'),
  ('15000000-0000-0000-0000-000000000002', 'fac1d_a@classhub.test'),
  ('15000000-0000-0000-0000-000000000003', 'fac1d_b@classhub.test'),
  ('15000000-0000-0000-0000-000000000004', 'cra1d@classhub.test'),
  ('15000000-0000-0000-0000-000000000005', 'stu1d_a1@classhub.test'),
  ('15000000-0000-0000-0000-000000000006', 'stu1d_a2@classhub.test'),
  ('15000000-0000-0000-0000-000000000007', 'stu1d_b1@classhub.test');

INSERT INTO public.profiles (id, display_name, status) VALUES
  ('15000000-0000-0000-0000-000000000001', 'Main Admin 1D', 'active'),
  ('15000000-0000-0000-0000-000000000002', 'Faculty A 1D', 'active'),
  ('15000000-0000-0000-0000-000000000003', 'Faculty B 1D', 'active'),
  ('15000000-0000-0000-0000-000000000004', 'CR A 1D', 'active'),
  ('15000000-0000-0000-0000-000000000005', 'Student A1 1D', 'active'),
  ('15000000-0000-0000-0000-000000000006', 'Student A2 1D', 'active'),
  ('15000000-0000-0000-0000-000000000007', 'Student B1 1D', 'active');

INSERT INTO public.departments (id, name, code) VALUES
  ('25000000-0000-0000-0000-000000000001', 'CSE (AI & ML) 1D', 'CSE-AIML-1D');

UPDATE public.academic_terms SET is_active = false WHERE is_active = true;
INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active) VALUES
  ('35000000-0000-0000-0000-000000000001', '2026-Sem1-1D', '2026-01-01', '2026-06-30', true);

INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
  ('45000000-0000-0000-0000-000000000001', '25000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', 'Section A 1D', 'a', true),
  ('45000000-0000-0000-0000-000000000002', '25000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', 'Section B 1D', 'b', true),
  ('45000000-0000-0000-0000-000000000003', '25000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', 'Section C 1D', 'c', true);

INSERT INTO public.students (id, profile_id, roll_number, status) VALUES
  ('55000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000005', '1D-A-001', 'active'),
  ('55000000-0000-0000-0000-000000000002', '15000000-0000-0000-0000-000000000006', '1D-A-002', 'active'),
  ('55000000-0000-0000-0000-000000000003', '15000000-0000-0000-0000-000000000007', '1D-B-001', 'active');

INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, status, created_by) VALUES
  ('55000000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', 'active', '15000000-0000-0000-0000-000000000001'),
  ('55000000-0000-0000-0000-000000000002', '45000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', 'active', '15000000-0000-0000-0000-000000000001'),
  ('55000000-0000-0000-0000-000000000003', '45000000-0000-0000-0000-000000000002', '35000000-0000-0000-0000-000000000001', 'active', '15000000-0000-0000-0000-000000000001');

INSERT INTO public.faculty_profiles (id, profile_id, employee_code, status) VALUES
  ('65000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000002', 'FAC-1D-A', 'active'),
  ('65000000-0000-0000-0000-000000000002', '15000000-0000-0000-0000-000000000003', 'FAC-1D-B', 'active');

INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
  ('15000000-0000-0000-0000-000000000001', 'main_admin', NULL),
  ('15000000-0000-0000-0000-000000000002', 'faculty', NULL),
  ('15000000-0000-0000-0000-000000000003', 'faculty', NULL),
  ('15000000-0000-0000-0000-000000000004', 'cr_admin', '45000000-0000-0000-0000-000000000001'),
  ('15000000-0000-0000-0000-000000000005', 'student', NULL),
  ('15000000-0000-0000-0000-000000000006', 'student', NULL),
  ('15000000-0000-0000-0000-000000000007', 'student', NULL);

INSERT INTO public.role_permissions (role, permission_key) VALUES
  ('faculty', 'faculty.create_assignments'),
  ('faculty', 'faculty.evaluate_submissions'),
  ('cr_admin', 'section.review_assignments')
ON CONFLICT DO NOTHING;

INSERT INTO public.subjects (id, department_id, code, name) VALUES
  ('75100000-0000-0000-0000-000000000001', '25000000-0000-0000-0000-000000000001', 'ML401', 'Applied ML');

-- ML401 offered to Sections A and B (NOT C)
INSERT INTO public.subject_offerings (subject_id, section_id, academic_term_id) VALUES
  ('75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001'),
  ('75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000002', '35000000-0000-0000-0000-000000000001');

-- Faculty A teaches ML401 in Section A; Faculty B teaches ML401 in Section B
INSERT INTO public.faculty_subject_assignments (faculty_id, subject_id, section_id, academic_term_id) VALUES
  ('65000000-0000-0000-0000-000000000001', '75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001'),
  ('65000000-0000-0000-0000-000000000002', '75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000002', '35000000-0000-0000-0000-000000000001');

-- ---------------------------------------------------------------------------
-- 2. Structural, RLS & Privilege Checks (4 tests)
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN (
       'assignments', 'assignment_section_targets', 'assignment_questions',
       'assignment_question_keys', 'submissions', 'submission_answers',
       'submission_grades', 'submission_answer_grades', 'submission_events'
     )
     AND c.relrowsecurity AND c.relforcerowsecurity),
  9,
  'All 9 Phase 1D tables have ENABLE and FORCE ROW LEVEL SECURITY'
);

SELECT is(
  (SELECT count(*)::int FROM information_schema.table_privileges
   WHERE table_schema = 'public'
     AND table_name IN (
       'assignments', 'assignment_section_targets', 'assignment_questions',
       'assignment_question_keys', 'submissions', 'submission_answers',
       'submission_grades', 'submission_answer_grades', 'submission_events'
     )
     AND grantee IN ('anon', 'PUBLIC', 'service_role')),
  0,
  'anon, PUBLIC, and service_role have zero privileges on all 9 Phase 1D tables'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.submission_events', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.submission_events', 'INSERT, UPDATE, DELETE'),
  'authenticated has SELECT only on submission_events'
);

SELECT ok(
  has_column_privilege('authenticated', 'public.submissions', 'status', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.submissions', 'student_id', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.submissions', 'section_id', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.submissions', 'attempt_number', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.submissions', 'submitted_at', 'UPDATE'),
  'Column-level GRANT UPDATE on submissions locks immutable identity fields'
);

-- ---------------------------------------------------------------------------
-- 3. Main Admin creates shared Assignment (A & B) + Question + Answer Key (3 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1d@classhub.test"}';

SELECT lives_ok(
  $$INSERT INTO public.assignments (id, subject_id, academic_term_id, created_by, title, status, published_at)
    VALUES ('85000000-0000-0000-0000-000000000001', '75100000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000001', 'Shared Homework 1', 'published', now())$$,
  'Main Admin can create published shared assignment'
);

SELECT lives_ok(
  $$INSERT INTO public.assignment_section_targets (assignment_id, subject_id, section_id, academic_term_id, due_at, allow_late, allow_resubmission, max_attempts, marks_release_policy)
    VALUES
      ('85000000-0000-0000-0000-000000000001', '75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', now() + interval '7 days', false, false, 1, 'manual_release'),
      ('85000000-0000-0000-0000-000000000001', '75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000002', '35000000-0000-0000-0000-000000000001', now() + interval '5 days', true, true, 2, 'immediate')$$,
  'Main Admin can target Sections A and B with different per-section policies'
);

SELECT throws_ok(
  $$INSERT INTO public.assignment_section_targets (assignment_id, subject_id, section_id, academic_term_id)
    VALUES ('85000000-0000-0000-0000-000000000001', '75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000003', '35000000-0000-0000-0000-000000000001')$$,
  '23503', NULL,
  'Cannot target assignment to Section C where ML401 is not offered (composite FK)'
);

INSERT INTO public.assignment_questions (id, assignment_id, question_type, prompt, marks, sort_order)
VALUES ('86000000-0000-0000-0000-000000000001', '85000000-0000-0000-0000-000000000001', 'mcq', 'What is gradient descent?', 10, 1);

INSERT INTO public.assignment_question_keys (question_id, answer_key, grading_rubric)
VALUES ('86000000-0000-0000-0000-000000000001', '{"correct":"B"}'::jsonb, 'Exact match');

-- ---------------------------------------------------------------------------
-- 4. Shared Assignment Ownership & Faculty Section Isolation (8 tests)
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1d_a@classhub.test"}';

-- Faculty A owns Section A target only; cannot alter shared content, questions, keys, or Section B target
UPDATE public.assignments SET title = 'Tampered' WHERE id = '85000000-0000-0000-0000-000000000001';
UPDATE public.assignment_questions SET prompt = 'Tampered' WHERE id = '86000000-0000-0000-0000-000000000001';
DELETE FROM public.assignment_questions WHERE id = '86000000-0000-0000-0000-000000000001';
UPDATE public.assignment_question_keys SET answer_key = '{"correct":"A"}'::jsonb WHERE question_id = '86000000-0000-0000-0000-000000000001';
DELETE FROM public.assignment_question_keys WHERE question_id = '86000000-0000-0000-0000-000000000001';
UPDATE public.assignment_section_targets SET allow_late = true WHERE assignment_id = '85000000-0000-0000-0000-000000000001' AND section_id = '45000000-0000-0000-0000-000000000002';

SELECT throws_ok(
  $$INSERT INTO public.assignment_questions (assignment_id, question_type, prompt, marks)
    VALUES ('85000000-0000-0000-0000-000000000001', 'short_answer', 'Injected', 5)$$,
  '42501', NULL,
  'Faculty A cannot inject question into multi-faculty shared assignment'
);

SELECT throws_ok(
  $$INSERT INTO public.assignment_question_keys (question_id, answer_key)
    VALUES ('86000000-0000-0000-0000-000000000001', '{"correct":"Z"}'::jsonb)$$,
  '42501', NULL,
  'Faculty A cannot insert answer key into multi-faculty shared assignment'
);

SELECT lives_ok(
  $$UPDATE public.assignment_section_targets SET due_at = now() + interval '10 days'
    WHERE assignment_id = '85000000-0000-0000-0000-000000000001' AND section_id = '45000000-0000-0000-0000-000000000001'$$,
  'Faculty A can independently update Section A target deadline'
);

SELECT is((SELECT count(*)::int FROM public.assignment_question_keys), 1, 'Faculty A can read answer key for assigned assignment');

-- Verify Faculty A creates own single-section assignment and CAN modify its questions/keys
SELECT lives_ok(
  $$INSERT INTO public.assignments (id, subject_id, academic_term_id, created_by, title, status, published_at)
    VALUES ('85000000-0000-0000-0000-000000000002', '75100000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000002', 'Section A Only Quiz', 'published', now())$$,
  'Faculty A can create own assignment'
);

INSERT INTO public.assignment_section_targets (assignment_id, subject_id, section_id, academic_term_id, due_at, allow_late, allow_resubmission, max_attempts, marks_release_policy)
VALUES ('85000000-0000-0000-0000-000000000002', '75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', now() - interval '1 hour', false, false, 1, 'immediate');

RESET ROLE;
SELECT is((SELECT title FROM public.assignments WHERE id = '85000000-0000-0000-0000-000000000001'), 'Shared Homework 1', 'Shared assignment title unchanged after Faculty A update');
SELECT is((SELECT prompt FROM public.assignment_questions WHERE id = '86000000-0000-0000-0000-000000000001'), 'What is gradient descent?', 'Shared question prompt unchanged after Faculty A update');
SELECT is((SELECT count(*)::int FROM public.assignment_questions WHERE id = '86000000-0000-0000-0000-000000000001'), 1, 'Shared question not deleted by Faculty A');
SELECT is((SELECT answer_key->>'correct' FROM public.assignment_question_keys WHERE question_id = '86000000-0000-0000-0000-000000000001'), 'B', 'Shared answer key unchanged after Faculty A update');
SELECT is((SELECT count(*)::int FROM public.assignment_question_keys WHERE question_id = '86000000-0000-0000-0000-000000000001'), 1, 'Shared answer key not deleted by Faculty A');
SELECT is((SELECT allow_late FROM public.assignment_section_targets WHERE assignment_id = '85000000-0000-0000-0000-000000000001' AND section_id = '45000000-0000-0000-0000-000000000002'), true, 'Section B target untouched by Faculty A');

-- ---------------------------------------------------------------------------
-- 5. Student Submission Ownership, Forged IDs, Drafts, Deadlines & Answers (11 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1d_a1@classhub.test"}';

-- Answer key protection
SELECT is((SELECT count(*)::int FROM public.assignment_question_keys), 0, 'Student A1 cannot read assignment_question_keys');

-- Create draft (trigger overwrites forged student_id/section_id/attempt_number)
SELECT lives_ok(
  $$INSERT INTO public.submissions (id, assignment_id, student_id, section_id, attempt_number)
    VALUES ('87000000-0000-0000-0000-000000000001', '85000000-0000-0000-0000-000000000001', '55000000-0000-0000-0000-000000000003', '45000000-0000-0000-0000-000000000002', 99)$$,
  'Student A1 draft creation succeeds with server-derived ownership'
);

SELECT ok(
  (SELECT student_id = '55000000-0000-0000-0000-000000000001'::uuid
     AND section_id = '45000000-0000-0000-0000-000000000001'::uuid
     AND attempt_number = 1
     AND status = 'draft'
   FROM public.submissions WHERE id = '87000000-0000-0000-0000-000000000001'),
  'Forged student_id, section_id, and attempt_number overwritten by trigger'
);

-- Single active draft enforcement
SELECT throws_ok(
  $$INSERT INTO public.submissions (assignment_id, student_id, section_id)
    VALUES ('85000000-0000-0000-0000-000000000001', '55000000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001')$$,
  '23505', NULL,
  'Second simultaneous draft rejected by uq_submission_single_draft'
);

-- Answer editing allowed in draft
SELECT lives_ok(
  $$INSERT INTO public.submission_answers (id, submission_id, assignment_id, question_id, text_answer)
    VALUES ('88000000-0000-0000-0000-000000000001', '87000000-0000-0000-0000-000000000001', '85000000-0000-0000-0000-000000000001', '86000000-0000-0000-0000-000000000001', 'My Draft Answer')$$,
  'Student A1 can insert answer while submission is draft'
);

-- Submit draft
SELECT lives_ok(
  $$UPDATE public.submissions SET status = 'submitted' WHERE id = '87000000-0000-0000-0000-000000000001'$$,
  'Student A1 can submit draft before deadline'
);

-- Answers locked after submit (UPDATE and DELETE)
UPDATE public.submission_answers SET text_answer = 'Tampered After Submit' WHERE id = '88000000-0000-0000-0000-000000000001';
DELETE FROM public.submission_answers WHERE id = '88000000-0000-0000-0000-000000000001';

-- Second attempt blocked because max_attempts = 1 & allow_resubmission = false
SELECT throws_ok(
  $$INSERT INTO public.submissions (assignment_id, student_id, section_id)
    VALUES ('85000000-0000-0000-0000-000000000001', '55000000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001')$$,
  'P0001', NULL,
  'Second attempt rejected when allow_resubmission=false / max_attempts=1'
);

-- Past deadline & allow_late=false on Assignment 2
INSERT INTO public.submissions (id, assignment_id, student_id, section_id)
VALUES ('87000000-0000-0000-0000-000000000002', '85000000-0000-0000-0000-000000000002', '55000000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001');

SELECT throws_ok(
  $$UPDATE public.submissions SET status = 'submitted' WHERE id = '87000000-0000-0000-0000-000000000002'$$,
  'P0001', NULL,
  'Submission past due_at rejected when allow_late=false'
);

-- Student can delete abandoned draft
SELECT lives_ok(
  $$DELETE FROM public.submissions WHERE id = '87000000-0000-0000-0000-000000000002'$$,
  'Student A1 can delete own abandoned draft'
);

-- Student cannot insert submission_grades or submission_answer_grades
SELECT throws_ok(
  $$INSERT INTO public.submission_grades (submission_id, total_marks) VALUES ('87000000-0000-0000-0000-000000000001', 10)$$,
  '42501', NULL, 'Student cannot insert own grade'
);

SELECT throws_ok(
  $$INSERT INTO public.submission_answer_grades (submission_answer_id, awarded_marks) VALUES ('88000000-0000-0000-0000-000000000001', 10)$$,
  '42501', NULL, 'Student cannot insert own answer grade'
);

RESET ROLE;
SELECT is((SELECT text_answer FROM public.submission_answers WHERE id = '88000000-0000-0000-0000-000000000001'), 'My Draft Answer', 'Answer remains locked after submission');
SELECT is((SELECT count(*)::int FROM public.submission_answers WHERE id = '88000000-0000-0000-0000-000000000001'), 1, 'Answer cannot be deleted by student after submission');

-- ---------------------------------------------------------------------------
-- 6. Student Peer & Cross-Section Isolation + CR Restrictions (4 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000006","role":"authenticated","email":"stu1d_a2@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.submissions), 0, 'Student A2 cannot view Student A1 submission');

SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000007","role":"authenticated","email":"stu1d_b1@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.submissions), 0, 'Student B1 cannot view Section A submission');

SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000004","role":"authenticated","email":"cra1d@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.assignments), 2, 'CR Admin A with section.review_assignments can view Section A assignments');
SELECT is(
  (SELECT count(*)::int FROM public.assignment_question_keys)
  + (SELECT count(*)::int FROM public.submissions)
  + (SELECT count(*)::int FROM public.submission_grades)
  + (SELECT count(*)::int FROM public.submission_events),
  0,
  'CR Admin A cannot access answer keys, submissions, grades, or submission events'
);

-- ---------------------------------------------------------------------------
-- 7. Grading, Unreleased Marks, Returned-for-Revision When Closed & Events (12 tests)
-- ---------------------------------------------------------------------------
-- Faculty B cannot read or grade Section A submission
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000003","role":"authenticated","email":"fac1d_b@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.submissions), 0, 'Faculty B cannot view Section A submission');
SELECT throws_ok(
  $$INSERT INTO public.submission_grades (submission_id, total_marks) VALUES ('87000000-0000-0000-0000-000000000001', 1)$$,
  '42501', NULL, 'Faculty B cannot grade Section A submission'
);

-- Faculty A returns submission for revision, Main Admin closes assignment, Student A1 can STILL revise & resubmit!
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1d_a@classhub.test"}';
SELECT lives_ok(
  $$UPDATE public.submissions SET status = 'returned_for_revision' WHERE id = '87000000-0000-0000-0000-000000000001'$$,
  'Faculty A can return Section A submission for revision'
);

RESET ROLE;
UPDATE public.assignments SET status = 'closed' WHERE id = '85000000-0000-0000-0000-000000000001';

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1d_a1@classhub.test"}';
SELECT lives_ok(
  $$UPDATE public.submission_answers SET text_answer = 'Revised Answer' WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  'Student A1 can edit answer on returned_for_revision even when assignment is closed'
);
SELECT lives_ok(
  $$UPDATE public.submissions SET status = 'resubmitted' WHERE id = '87000000-0000-0000-0000-000000000001'$$,
  'Student A1 can resubmit returned submission even when assignment is closed'
);

-- Faculty A grades submission; Section A has manual_release with marks_released_at = NULL
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1d_a@classhub.test"}';
SELECT lives_ok(
  $$INSERT INTO public.submission_grades (submission_id, total_marks, feedback)
    VALUES ('87000000-0000-0000-0000-000000000001', 9.5, 'Great revision')$$,
  'Faculty A can grade Section A submission'
);
SELECT lives_ok(
  $$UPDATE public.submissions SET status = 'evaluated' WHERE id = '87000000-0000-0000-0000-000000000001'$$,
  'Faculty A can mark submission evaluated'
);

-- Unreleased marks hidden from Student A1
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1d_a1@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.submission_grades), 0, 'Student A1 cannot view unreleased marks/feedback');

-- Faculty A releases Section A marks -> Student A1 can now read them
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1d_a@classhub.test"}';
UPDATE public.assignment_section_targets
SET marks_released_at = now()
WHERE assignment_id = '85000000-0000-0000-0000-000000000001' AND section_id = '45000000-0000-0000-0000-000000000001';

SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1d_a1@classhub.test"}';
SELECT is((SELECT total_marks FROM public.submission_grades WHERE submission_id = '87000000-0000-0000-0000-000000000001'), 9.50::numeric(8,2), 'Student A1 can read marks after manual release');

-- Verify submission_events recorded lifecycle & append-only trigger blocks mutation as postgres
RESET ROLE;
SELECT ok(
  (SELECT count(*)::int FROM public.submission_events WHERE submission_id = '87000000-0000-0000-0000-000000000001') = 4,
  'submission_events recorded submitted, returned_for_revision, resubmitted, and evaluated events'
);

SELECT throws_ok(
  $$UPDATE public.submission_events SET event_type = 'tampered'$$,
  'P0001', 'submission_events is append-only',
  'submission_events append-only trigger rejects UPDATE as postgres'
);

SELECT throws_ok(
  $$DELETE FROM public.submission_events$$,
  'P0001', 'submission_events is append-only',
  'submission_events append-only trigger rejects DELETE as postgres'
);

-- ---------------------------------------------------------------------------
-- 8. Student Grade Modification Denial + Faculty Without Evaluation Permission + after_evaluation Release (12 tests)
-- ---------------------------------------------------------------------------
-- Seed per-answer grade on Submission 1 (as postgres), then verify Student A1 cannot update either grade table
INSERT INTO public.submission_answer_grades (submission_answer_id, awarded_marks, feedback)
VALUES ('88000000-0000-0000-0000-000000000001', 9.5, 'Correct');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1d_a1@classhub.test"}';
UPDATE public.submission_grades SET total_marks = 100 WHERE submission_id = '87000000-0000-0000-0000-000000000001';
UPDATE public.submission_answer_grades SET awarded_marks = 100 WHERE submission_answer_id = '88000000-0000-0000-0000-000000000001';

RESET ROLE;
SELECT is((SELECT total_marks FROM public.submission_grades WHERE submission_id = '87000000-0000-0000-0000-000000000001'), 9.50::numeric(8,2), 'Student A1 cannot modify submission_grades');
SELECT is((SELECT awarded_marks FROM public.submission_answer_grades WHERE submission_answer_id = '88000000-0000-0000-0000-000000000001'), 9.50::numeric(8,2), 'Student A1 cannot modify submission_answer_grades');

-- Create Assignment 3 (after_evaluation) targeting Section A + submitted submission
INSERT INTO public.assignments (id, subject_id, academic_term_id, created_by, title, status, published_at)
VALUES ('85000000-0000-0000-0000-000000000003', '75100000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000001', 'After Eval Assignment', 'published', now());

INSERT INTO public.assignment_section_targets (assignment_id, subject_id, section_id, academic_term_id, due_at, allow_late, allow_resubmission, max_attempts, marks_release_policy)
VALUES ('85000000-0000-0000-0000-000000000003', '75100000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', now() + interval '7 days', false, false, 1, 'after_evaluation');

INSERT INTO public.assignment_questions (id, assignment_id, question_type, prompt, marks, sort_order)
VALUES ('86000000-0000-0000-0000-000000000003', '85000000-0000-0000-0000-000000000003', 'short_answer', 'Explain overfitting', 10, 1);

INSERT INTO public.submissions (id, assignment_id, student_id, section_id, status)
VALUES ('87000000-0000-0000-0000-000000000003', '85000000-0000-0000-0000-000000000003', '55000000-0000-0000-0000-000000000001', '45000000-0000-0000-0000-000000000001', 'draft');

UPDATE public.submissions SET status = 'submitted' WHERE id = '87000000-0000-0000-0000-000000000003';

INSERT INTO public.submission_answers (id, submission_id, assignment_id, question_id, text_answer)
VALUES ('88000000-0000-0000-0000-000000000003', '87000000-0000-0000-0000-000000000003', '85000000-0000-0000-0000-000000000003', '86000000-0000-0000-0000-000000000003', 'Model memorizes noise');

-- Remove faculty.evaluate_submissions permission and test that assigned Faculty A is denied
DELETE FROM public.role_permissions WHERE role = 'faculty' AND permission_key = 'faculty.evaluate_submissions';

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1d_a@classhub.test"}';

UPDATE public.submissions SET status = 'evaluated' WHERE id = '87000000-0000-0000-0000-000000000003';
UPDATE public.submissions SET status = 'returned_for_revision' WHERE id = '87000000-0000-0000-0000-000000000003';
UPDATE public.submission_grades SET total_marks = 1.0 WHERE submission_id = '87000000-0000-0000-0000-000000000001';
UPDATE public.submission_answer_grades SET awarded_marks = 1.0 WHERE submission_answer_id = '88000000-0000-0000-0000-000000000001';

SELECT throws_ok(
  $$INSERT INTO public.submission_grades (submission_id, total_marks) VALUES ('87000000-0000-0000-0000-000000000003', 8)$$,
  '42501', NULL, 'Faculty without faculty.evaluate_submissions cannot insert submission_grades'
);

SELECT throws_ok(
  $$INSERT INTO public.submission_answer_grades (submission_answer_id, awarded_marks) VALUES ('88000000-0000-0000-0000-000000000003', 8)$$,
  '42501', NULL, 'Faculty without faculty.evaluate_submissions cannot insert submission_answer_grades'
);

RESET ROLE;
SELECT is((SELECT status FROM public.submissions WHERE id = '87000000-0000-0000-0000-000000000003'), 'submitted'::public.submission_status, 'Faculty without faculty.evaluate_submissions cannot evaluate or return submission');
SELECT is((SELECT total_marks FROM public.submission_grades WHERE submission_id = '87000000-0000-0000-0000-000000000001'), 9.50::numeric(8,2), 'Faculty without faculty.evaluate_submissions cannot update submission_grades');
SELECT is((SELECT awarded_marks FROM public.submission_answer_grades WHERE submission_answer_id = '88000000-0000-0000-0000-000000000001'), 9.50::numeric(8,2), 'Faculty without faculty.evaluate_submissions cannot update submission_answer_grades');

-- Restore permission and verify after_evaluation marks-release policy
INSERT INTO public.role_permissions (role, permission_key) VALUES ('faculty', 'faculty.evaluate_submissions');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000002","role":"authenticated","email":"fac1d_a@classhub.test"}';
INSERT INTO public.submission_grades (submission_id, total_marks, feedback) VALUES ('87000000-0000-0000-0000-000000000003', 8.0, 'Good answer');
INSERT INTO public.submission_answer_grades (submission_answer_id, awarded_marks, feedback) VALUES ('88000000-0000-0000-0000-000000000003', 8.0, 'Clear');
UPDATE public.submissions SET status = 'evaluated' WHERE id = '87000000-0000-0000-0000-000000000003';

-- Submission is evaluated, assignment is STILL published -> Student A1 must see 0 grade rows
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1d_a1@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.submission_grades WHERE submission_id = '87000000-0000-0000-0000-000000000003'), 0, 'after_evaluation hides submission_grades until assignment is evaluated');
SELECT is((SELECT count(*)::int FROM public.submission_answer_grades WHERE submission_answer_id = '88000000-0000-0000-0000-000000000003'), 0, 'after_evaluation hides submission_answer_grades until assignment is evaluated');

-- Main Admin marks assignment evaluated -> Student A1 can now read both grades
RESET ROLE;
UPDATE public.assignments SET status = 'evaluated' WHERE id = '85000000-0000-0000-0000-000000000003';

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"15000000-0000-0000-0000-000000000005","role":"authenticated","email":"stu1d_a1@classhub.test"}';
SELECT is((SELECT total_marks FROM public.submission_grades WHERE submission_id = '87000000-0000-0000-0000-000000000003'), 8.00::numeric(8,2), 'after_evaluation reveals submission_grades once assignment is evaluated');
SELECT is((SELECT awarded_marks FROM public.submission_answer_grades WHERE submission_answer_id = '88000000-0000-0000-0000-000000000003'), 8.00::numeric(8,2), 'after_evaluation reveals submission_answer_grades once assignment is evaluated');

SELECT * FROM finish();
ROLLBACK;

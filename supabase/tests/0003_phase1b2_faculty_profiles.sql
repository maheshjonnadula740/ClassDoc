-- Phase 1B-2 pgTAP Tests: faculty_profiles and current_faculty_id()
-- Drafting only: do not apply or run without review.

BEGIN;

SELECT plan(27);

-- ---------------------------------------------------------------------------
-- 1. Seed fixtures (as postgres inside rolled-back tx)
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('12000000-0000-0000-0000-000000000001', 'admin1b2@classhub.test'),
  ('12000000-0000-0000-0000-000000000002', 'facactive@classhub.test'),
  ('12000000-0000-0000-0000-000000000003', 'facdisprof@classhub.test'),
  ('12000000-0000-0000-0000-000000000004', 'facdisfac@classhub.test'),
  ('12000000-0000-0000-0000-000000000005', 'cra1b2@classhub.test'),
  ('12000000-0000-0000-0000-000000000006', 'student1b2@classhub.test'),
  ('12000000-0000-0000-0000-000000000007', 'facnew@classhub.test');

INSERT INTO public.profiles (id, display_name, status) VALUES
  ('12000000-0000-0000-0000-000000000001', 'Main Admin 1B2', 'active'),
  ('12000000-0000-0000-0000-000000000002', 'Faculty Active', 'active'),
  ('12000000-0000-0000-0000-000000000003', 'Faculty Disabled Profile', 'disabled'),
  ('12000000-0000-0000-0000-000000000004', 'Faculty Disabled Fac', 'active'),
  ('12000000-0000-0000-0000-000000000005', 'CR Admin A 1B2', 'active'),
  ('12000000-0000-0000-0000-000000000006', 'Student A 1B2', 'active'),
  ('12000000-0000-0000-0000-000000000007', 'Faculty New', 'active');

INSERT INTO public.departments (id, name, code) VALUES
  ('22000000-0000-0000-0000-000000000001', 'CSE (AI & ML) 1B2', 'CSE-AIML-1B2');

INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active) VALUES
  ('32000000-0000-0000-0000-000000000001', '2026-Sem1-1B2', '2026-01-01', '2026-06-30', false);

INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
  ('42000000-0000-0000-0000-000000000001', '22000000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000001', 'Section A 1B2', 'a', true);

INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
  ('12000000-0000-0000-0000-000000000001', 'main_admin', NULL),
  ('12000000-0000-0000-0000-000000000002', 'faculty', NULL),
  ('12000000-0000-0000-0000-000000000003', 'faculty', NULL),
  ('12000000-0000-0000-0000-000000000004', 'faculty', NULL),
  ('12000000-0000-0000-0000-000000000005', 'cr_admin', '42000000-0000-0000-0000-000000000001'),
  ('12000000-0000-0000-0000-000000000006', 'student', NULL);

INSERT INTO public.faculty_profiles (id, profile_id, employee_code, status) VALUES
  ('82000000-0000-0000-0000-000000000001', '12000000-0000-0000-0000-000000000002', 'FAC-001', 'active'),
  ('82000000-0000-0000-0000-000000000002', '12000000-0000-0000-0000-000000000003', 'FAC-002', 'active'),
  ('82000000-0000-0000-0000-000000000003', '12000000-0000-0000-0000-000000000004', 'FAC-003', 'disabled');

-- ---------------------------------------------------------------------------
-- 2. Structural, Privilege & Helper Security Checks (6 tests)
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = 'faculty_profiles'
     AND c.relrowsecurity AND c.relforcerowsecurity),
  1,
  'faculty_profiles has ENABLE and FORCE ROW LEVEL SECURITY'
);

SELECT is(
  (SELECT count(*)::int FROM information_schema.table_privileges
   WHERE table_schema = 'public' AND table_name = 'faculty_profiles'
     AND grantee IN ('anon', 'PUBLIC', 'service_role')),
  0,
  'anon, PUBLIC, and service_role have zero privileges on faculty_profiles'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.faculty_profiles', 'SELECT, INSERT, UPDATE, DELETE'),
  'authenticated has table privileges on faculty_profiles gated by RLS'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'current_faculty_id'
      AND p.prosecdef = true
      AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = 'postgres')
      AND 'search_path=public, pg_temp' = ANY(p.proconfig)
  ),
  'current_faculty_id() is SECURITY DEFINER, owned by postgres, with fixed search_path'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.current_faculty_id()', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.current_faculty_id()', 'EXECUTE')
  AND NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
    WHERE n.nspname = 'public'
      AND p.proname = 'current_faculty_id'
      AND a.grantee = 0
      AND a.privilege_type = 'EXECUTE'
  ),
  'anon, service_role, and PUBLIC (grantee 0) have no EXECUTE privilege on current_faculty_id()'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.current_faculty_id()', 'EXECUTE'),
  'authenticated can execute current_faculty_id()'
);

-- ---------------------------------------------------------------------------
-- 3. Uniqueness Constraint Checks (2 tests)
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$INSERT INTO public.faculty_profiles (profile_id, employee_code, status)
    VALUES ('12000000-0000-0000-0000-000000000002', 'FAC-NEW-999', 'active')$$,
  '23505', NULL,
  'Duplicate profile_id on faculty_profiles is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.faculty_profiles (profile_id, employee_code, status)
    VALUES ('12000000-0000-0000-0000-000000000007', 'FAC-001', 'active')$$,
  '23505', NULL,
  'Duplicate employee_code on faculty_profiles is rejected'
);

-- ---------------------------------------------------------------------------
-- 4. Authenticated JWT Tests: Active & Disabled Faculty (7 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

-- Active faculty
SET LOCAL request.jwt.claims = '{"sub":"12000000-0000-0000-0000-000000000002","role":"authenticated","email":"facactive@classhub.test"}';
SELECT is(public.current_faculty_id(), '82000000-0000-0000-0000-000000000001'::uuid, 'Active faculty gets own current_faculty_id()');
SELECT is((SELECT count(*)::int FROM public.faculty_profiles), 1, 'Active faculty sees only own faculty_profiles row');

SELECT throws_ok(
  $$INSERT INTO public.faculty_profiles (profile_id, employee_code, status)
    VALUES ('12000000-0000-0000-0000-000000000007', 'FAC-SELF', 'active')$$,
  '42501', NULL,
  'Faculty cannot insert into faculty_profiles'
);

UPDATE public.faculty_profiles SET employee_code = 'FAC-HACK' WHERE id = '82000000-0000-0000-0000-000000000001';
DELETE FROM public.faculty_profiles WHERE id = '82000000-0000-0000-0000-000000000001';

-- Disabled via profiles.status = 'disabled'
SET LOCAL request.jwt.claims = '{"sub":"12000000-0000-0000-0000-000000000003","role":"authenticated","email":"facdisprof@classhub.test"}';
SELECT is(public.current_faculty_id(), NULL, 'Faculty with disabled profile gets NULL from current_faculty_id()');
SELECT is((SELECT count(*)::int FROM public.faculty_profiles), 0, 'Faculty with disabled profile cannot self-read faculty_profiles');

-- Disabled via faculty_profiles.status = 'disabled'
SET LOCAL request.jwt.claims = '{"sub":"12000000-0000-0000-0000-000000000004","role":"authenticated","email":"facdisfac@classhub.test"}';
SELECT is(public.current_faculty_id(), NULL, 'Faculty with disabled faculty_profiles status gets NULL from current_faculty_id()');
SELECT is((SELECT count(*)::int FROM public.faculty_profiles), 0, 'Faculty with disabled faculty_profiles status cannot self-read faculty_profiles');

-- ---------------------------------------------------------------------------
-- 5. Authenticated JWT Tests: Student & CR Admin Denial (6 tests)
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"12000000-0000-0000-0000-000000000006","role":"authenticated","email":"student1b2@classhub.test"}';
SELECT is(public.current_faculty_id(), NULL, 'Student gets NULL from current_faculty_id()');
SELECT is((SELECT count(*)::int FROM public.faculty_profiles), 0, 'Student sees 0 rows in faculty_profiles');
SELECT throws_ok(
  $$INSERT INTO public.faculty_profiles (profile_id, employee_code, status)
    VALUES ('12000000-0000-0000-0000-000000000007', 'FAC-STU', 'active')$$,
  '42501', NULL,
  'Student cannot insert into faculty_profiles'
);
UPDATE public.faculty_profiles SET employee_code = 'FAC-STU-HACK' WHERE id = '82000000-0000-0000-0000-000000000001';
DELETE FROM public.faculty_profiles WHERE id = '82000000-0000-0000-0000-000000000001';

SET LOCAL request.jwt.claims = '{"sub":"12000000-0000-0000-0000-000000000005","role":"authenticated","email":"cra1b2@classhub.test"}';
SELECT is(public.current_faculty_id(), NULL, 'CR Admin gets NULL from current_faculty_id()');
SELECT is((SELECT count(*)::int FROM public.faculty_profiles), 0, 'CR Admin sees 0 rows in faculty_profiles');
SELECT throws_ok(
  $$INSERT INTO public.faculty_profiles (profile_id, employee_code, status)
    VALUES ('12000000-0000-0000-0000-000000000007', 'FAC-CR', 'active')$$,
  '42501', NULL,
  'CR Admin cannot insert into faculty_profiles'
);
UPDATE public.faculty_profiles SET employee_code = 'FAC-CR-HACK' WHERE id = '82000000-0000-0000-0000-000000000001';
DELETE FROM public.faculty_profiles WHERE id = '82000000-0000-0000-0000-000000000001';

-- Verify as postgres that faculty/student/CR UPDATE & DELETE affected 0 rows and row is unchanged
RESET ROLE;
SELECT is(
  (SELECT employee_code FROM public.faculty_profiles WHERE id = '82000000-0000-0000-0000-000000000001'),
  'FAC-001',
  'Active faculty row remains unchanged after unauthorized faculty/student/CR UPDATE and DELETE attempts'
);

-- ---------------------------------------------------------------------------
-- 6. Authenticated JWT Tests: Main Admin CRUD (5 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"12000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1b2@classhub.test"}';

SELECT is((SELECT count(*)::int FROM public.faculty_profiles), 3, 'Main Admin sees all 3 faculty_profiles rows');
SELECT lives_ok(
  $$INSERT INTO public.faculty_profiles (id, profile_id, employee_code, status)
    VALUES ('82000000-0000-0000-0000-000000000004', '12000000-0000-0000-0000-000000000007', 'FAC-004', 'active')$$,
  'Main Admin can insert faculty_profiles'
);
SELECT lives_ok(
  $$UPDATE public.faculty_profiles SET employee_code = 'FAC-004-EDIT' WHERE id = '82000000-0000-0000-0000-000000000004'$$,
  'Main Admin can update faculty_profiles'
);
SELECT lives_ok(
  $$DELETE FROM public.faculty_profiles WHERE id = '82000000-0000-0000-0000-000000000004'$$,
  'Main Admin can delete faculty_profiles'
);
SELECT is((SELECT count(*)::int FROM public.faculty_profiles), 3, 'Main Admin delete removed the test faculty_profiles row');

SELECT * FROM finish();
ROLLBACK;

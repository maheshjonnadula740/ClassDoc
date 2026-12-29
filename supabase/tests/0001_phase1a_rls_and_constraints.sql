-- Phase 1A pgTAP Tests: Schema Constraints, Privileges, Helpers & RLS Isolation
-- Drafting only: run against local Supabase instance after review.

BEGIN;

SELECT plan(36);

-- ---------------------------------------------------------------------------
-- 1. Seed test identities & fixtures (as postgres inside rolled-back tx)
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-0000-0000-000000000001', 'admin@classhub.test'),
  ('10000000-0000-0000-0000-000000000002', 'cra@classhub.test'),
  ('10000000-0000-0000-0000-000000000003', 'crb@classhub.test'),
  ('10000000-0000-0000-0000-000000000004', 'studenta1@classhub.test'),
  ('10000000-0000-0000-0000-000000000005', 'studentb1@classhub.test'),
  ('10000000-0000-0000-0000-000000000006', 'disabled@classhub.test'),
  ('10000000-0000-0000-0000-000000000007', 'faculty@classhub.test');

INSERT INTO public.profiles (id, display_name, status) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Main Admin', 'active'),
  ('10000000-0000-0000-0000-000000000002', 'CR Section A', 'active'),
  ('10000000-0000-0000-0000-000000000003', 'CR Section B', 'active'),
  ('10000000-0000-0000-0000-000000000004', 'Student A1', 'active'),
  ('10000000-0000-0000-0000-000000000005', 'Student B1', 'active'),
  ('10000000-0000-0000-0000-000000000006', 'Disabled Student', 'disabled'),
  ('10000000-0000-0000-0000-000000000007', 'Faculty One', 'active');

INSERT INTO public.departments (id, name, code) VALUES
  ('20000000-0000-0000-0000-000000000001', 'CSE (AI & ML)', 'CSE-AIML');

INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active) VALUES
  ('30000000-0000-0000-0000-000000000001', '2026-Sem1', '2026-01-01', '2026-06-30', true),
  ('30000000-0000-0000-0000-000000000002', '2025-Sem2', '2025-07-01', '2025-12-31', false);

INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Section A', 'a', true),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Section B', 'b', true),
  ('40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'Section A Past', 'a', false);

INSERT INTO public.students (id, profile_id, roll_number, status) VALUES
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004', 'AIML-A-001', 'active'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000005', 'AIML-B-001', 'active'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000006', 'AIML-A-002', 'active');

INSERT INTO public.student_section_enrollments (id, student_id, section_id, academic_term_id, starts_on, ends_on, status, created_by) VALUES
  ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', now() - interval '10 days', NULL, 'active', '10000000-0000-0000-0000-000000000001'),
  ('60000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', now() - interval '10 days', NULL, 'active', '10000000-0000-0000-0000-000000000001'),
  ('60000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', now() - interval '10 days', NULL, 'active', '10000000-0000-0000-0000-000000000001'),
  ('60000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', now() - interval '200 days', now() - interval '20 days', 'completed', '10000000-0000-0000-0000-000000000001');

INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
  ('10000000-0000-0000-0000-000000000001', 'main_admin', NULL),
  ('10000000-0000-0000-0000-000000000002', 'cr_admin', '40000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 'cr_admin', '40000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000004', 'student', NULL),
  ('10000000-0000-0000-0000-000000000005', 'student', NULL),
  ('10000000-0000-0000-0000-000000000006', 'student', NULL),
  ('10000000-0000-0000-0000-000000000007', 'faculty', NULL);

INSERT INTO public.role_permissions (role, permission_key) VALUES
  ('cr_admin', 'section.view_roster'),
  ('cr_admin', 'section.manage_branding');

-- ---------------------------------------------------------------------------
-- 2. Structural, Privilege & Default-Privilege Checks
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relkind = 'r'
     AND c.relname IN (
       'academic_terms', 'departments', 'sections', 'profiles', 'students',
       'student_section_enrollments', 'user_roles', 'role_permissions', 'user_permission_overrides'
     )
     AND c.relrowsecurity
     AND c.relforcerowsecurity),
  9,
  'All 9 Phase 1A tables have ENABLE and FORCE ROW LEVEL SECURITY'
);

SELECT is(
  (SELECT count(*)::int FROM information_schema.table_privileges
   WHERE table_schema = 'public' AND grantee IN ('anon', 'PUBLIC')),
  0,
  'anon and PUBLIC have zero table privileges in public schema'
);

SELECT ok(
  has_schema_privilege('anon', 'public', 'USAGE'),
  'anon has USAGE on public schema for Phase 1B public RPC'
);

CREATE TABLE public._dummy_default_priv_check (id int);
SELECT ok(
  NOT has_table_privilege('anon', 'public._dummy_default_priv_check', 'SELECT, INSERT, UPDATE, DELETE')
  AND NOT has_table_privilege('authenticated', 'public._dummy_default_priv_check', 'SELECT, INSERT, UPDATE, DELETE'),
  'ALTER DEFAULT PRIVILEGES FOR ROLE postgres denies SELECT, INSERT, UPDATE, and DELETE on future tables to anon and authenticated'
);
DROP TABLE public._dummy_default_priv_check;

SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN (
       'is_active_user', 'is_main_admin', 'is_cr_for_section', 'has_section_permission',
       'current_student_id', 'current_active_section_id', 'has_historical_enrollment'
     )
     AND p.prosecdef = true
     AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = 'postgres')
     AND 'search_path=public, pg_temp' = ANY(p.proconfig)),
  7,
  'All 7 helpers are SECURITY DEFINER, owned by postgres, with fixed search_path'
);

SELECT is(
  (SELECT count(*)::int FROM information_schema.usage_privileges
   WHERE object_schema = 'public' AND object_type = 'SEQUENCE' AND grantee IN ('anon', 'PUBLIC')),
  0,
  'anon and PUBLIC have zero sequence privileges in public schema'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.is_active_user()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.is_main_admin()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.is_cr_for_section(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.has_section_permission(uuid, text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.current_student_id()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.current_active_section_id()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.has_historical_enrollment(uuid)', 'EXECUTE')
  AND NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'is_active_user', 'is_main_admin', 'is_cr_for_section', 'has_section_permission',
        'current_student_id', 'current_active_section_id', 'has_historical_enrollment'
      )
      AND a.grantee = 0
      AND a.privilege_type = 'EXECUTE'
  ),
  'anon has no effective EXECUTE privilege and PUBLIC (grantee 0) has no EXECUTE ACL on any Phase 1A helper function'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.is_active_user()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.is_main_admin()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.is_cr_for_section(uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.has_section_permission(uuid, text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.current_student_id()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.current_active_section_id()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.has_historical_enrollment(uuid)', 'EXECUTE'),
  'authenticated can execute all 7 Phase 1A helper functions'
);

SELECT ok(
  has_table_privilege('service_role', 'public.profiles', 'SELECT')
  AND has_column_privilege('service_role', 'public.profiles', 'status', 'UPDATE')
  AND NOT has_table_privilege('service_role', 'public.profiles', 'DELETE')
  AND has_column_privilege('service_role', 'public.academic_terms', 'is_active', 'UPDATE')
  AND NOT has_table_privilege('service_role', 'public.academic_terms', 'INSERT')
  AND has_table_privilege('service_role', 'public.student_section_enrollments', 'INSERT')
  AND NOT has_table_privilege('service_role', 'public.student_section_enrollments', 'DELETE'),
  'service_role has only intended minimal Phase 1A table and column privileges'
);

-- ---------------------------------------------------------------------------
-- 3. Schema Constraint Checks (Roles, Enrollments, Dates, Composite FKs)
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$INSERT INTO public.user_roles (user_id, role, scope_section_id)
    VALUES ('10000000-0000-0000-0000-000000000007', 'cr_admin', '40000000-0000-0000-0000-000000000001')$$,
  '23505',
  NULL,
  'Second cr_admin for Section A is rejected by uq_one_cr_per_section'
);

SELECT throws_ok(
  $$INSERT INTO public.user_roles (user_id, role, scope_section_id)
    VALUES ('10000000-0000-0000-0000-000000000007', 'cr_admin', NULL)$$,
  '23514',
  NULL,
  'cr_admin without scope_section_id is rejected by CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.user_roles (user_id, role, scope_section_id)
    VALUES ('10000000-0000-0000-0000-000000000007', 'student', '40000000-0000-0000-0000-000000000001')$$,
  '23514',
  NULL,
  'Non-CR role with scope_section_id is rejected by CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, status, created_by)
    VALUES ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'active', '10000000-0000-0000-0000-000000000001')$$,
  '23505',
  NULL,
  'Duplicate active enrollment for same student is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, status, created_by)
    VALUES ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', 'completed', '10000000-0000-0000-0000-000000000001')$$,
  '23514',
  NULL,
  'Completed enrollment without ends_on is rejected by CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, ends_on, status, created_by)
    VALUES ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', now(), 'completed', '10000000-0000-0000-0000-000000000001')$$,
  '23503',
  NULL,
  'Mismatched (section_id, academic_term_id) is rejected by composite FK'
);

-- ---------------------------------------------------------------------------
-- 4. Authenticated JWT Tests: Student A1
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000004","role":"authenticated","email":"studenta1@classhub.test"}';

SELECT is((SELECT count(*)::int FROM public.profiles), 1, 'Student A1 sees only own profile');
SELECT is((SELECT count(*)::int FROM public.students), 1, 'Student A1 sees only own student record');
SELECT is((SELECT count(*)::int FROM public.sections), 2, 'Student A1 sees active Section A and completed past Section A (not Section B)');

SELECT lives_ok(
  $$UPDATE public.profiles SET display_name = 'Student A1 Updated' WHERE id = '10000000-0000-0000-0000-000000000004'$$,
  'Student A1 can update own display_name'
);

SELECT throws_ok(
  $$UPDATE public.profiles SET status = 'disabled' WHERE id = '10000000-0000-0000-0000-000000000004'$$,
  '42501',
  NULL,
  'Student A1 cannot update own profile status (column-level GRANT)'
);

SELECT throws_ok(
  $$DELETE FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000004'$$,
  '42501',
  NULL,
  'Student A1 cannot delete profile (no DELETE grant)'
);

SELECT throws_ok(
  $$INSERT INTO public.user_roles (user_id, role, scope_section_id)
    VALUES ('10000000-0000-0000-0000-000000000004', 'main_admin', NULL)$$,
  '42501',
  NULL,
  'Student A1 cannot self-elevate role'
);

SELECT throws_ok(
  $$INSERT INTO public.student_section_enrollments (student_id, section_id, academic_term_id, status, created_by)
    VALUES ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'active', '10000000-0000-0000-0000-000000000004')$$,
  '42501',
  NULL,
  'Student A1 cannot forge enrollment into Section B'
);

-- ---------------------------------------------------------------------------
-- 5. Authenticated JWT Tests: Disabled Student
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000006","role":"authenticated","email":"disabled@classhub.test"}';

SELECT is(
  (SELECT count(*)::int FROM public.profiles)
  + (SELECT count(*)::int FROM public.students)
  + (SELECT count(*)::int FROM public.student_section_enrollments)
  + (SELECT count(*)::int FROM public.user_roles)
  + (SELECT count(*)::int FROM public.sections)
  + (SELECT count(*)::int FROM public.academic_terms)
  + (SELECT count(*)::int FROM public.departments)
  + (SELECT count(*)::int FROM public.role_permissions)
  + (SELECT count(*)::int FROM public.user_permission_overrides),
  0,
  'Disabled student receives 0 rows across all 9 Phase 1A tables including self-reads'
);

-- ---------------------------------------------------------------------------
-- 6. Authenticated JWT Tests: CR Admin A & Override Precedence
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","email":"cra@classhub.test"}';

SELECT is((SELECT count(*)::int FROM public.students), 2, 'CR Admin A sees only Section A active-term active students (not Section B)');
SELECT is((SELECT count(*)::int FROM public.sections), 1, 'CR Admin A sees only Section A');
SELECT is(
  (SELECT count(*)::int FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000004'),
  1,
  'CR Admin A can read authorized Section A roster profile via nested RLS path'
);
SELECT is(
  (SELECT count(*)::int FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000005'),
  0,
  'CR Admin A cannot read Section B profile outside their section'
);

SELECT throws_ok(
  $$INSERT INTO public.user_permission_overrides (user_id, section_id, permission_key, is_granted)
    VALUES ('10000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001', 'section.manage_students', true)$$,
  '42501',
  NULL,
  'CR Admin A cannot grant self permissions'
);

-- Test explicit override revocation (switch back to postgres to insert override, then test as CR A)
RESET ROLE;
INSERT INTO public.user_permission_overrides (user_id, section_id, permission_key, is_granted)
VALUES ('10000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001', 'section.view_roster', false);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated","email":"cra@classhub.test"}';

SELECT is(
  public.has_section_permission('40000000-0000-0000-0000-000000000001', 'section.view_roster'),
  false,
  'Explicit override is_granted=false revokes role_permissions grant'
);

SELECT is((SELECT count(*)::int FROM public.students), 0, 'CR Admin A sees 0 students after section.view_roster is revoked');
SELECT is((SELECT count(*)::int FROM public.user_permission_overrides), 1, 'CR Admin A can read own section override');

-- ---------------------------------------------------------------------------
-- 7. Authenticated JWT Tests: Main Admin
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin@classhub.test"}';

SELECT is((SELECT count(*)::int FROM public.sections), 3, 'Main Admin sees all sections');
SELECT is((SELECT count(*)::int FROM public.students), 3, 'Main Admin sees all students');

SELECT throws_ok(
  $$DELETE FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000006'$$,
  '42501',
  NULL,
  'Even Main Admin cannot DELETE profiles via authenticated client (server-only)'
);

SELECT lives_ok(
  $$INSERT INTO public.departments (name, code) VALUES ('Computer Science', 'CSE')$$,
  'Main Admin can insert department'
);

SELECT * FROM finish();
ROLLBACK;

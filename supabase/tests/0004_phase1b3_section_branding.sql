-- Phase 1B-3 pgTAP Tests: section_branding, audit trigger, public RPC & Storage policies
-- Drafting only: do not apply or run without review.

BEGIN;

SELECT plan(43);

-- ---------------------------------------------------------------------------
-- 1. Seed fixtures (as postgres inside rolled-back tx)
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('13000000-0000-0000-0000-000000000001', 'admin1b3@classhub.test'),
  ('13000000-0000-0000-0000-000000000002', 'cra1b3@classhub.test'),
  ('13000000-0000-0000-0000-000000000003', 'crb1b3@classhub.test'),
  ('13000000-0000-0000-0000-000000000004', 'student1b3@classhub.test'),
  ('13000000-0000-0000-0000-000000000005', 'faculty1b3@classhub.test'),
  ('13000000-0000-0000-0000-000000000006', 'disabled1b3@classhub.test');

INSERT INTO public.profiles (id, display_name, status) VALUES
  ('13000000-0000-0000-0000-000000000001', 'Main Admin 1B3', 'active'),
  ('13000000-0000-0000-0000-000000000002', 'CR Section A 1B3', 'active'),
  ('13000000-0000-0000-0000-000000000003', 'CR Section B 1B3', 'active'),
  ('13000000-0000-0000-0000-000000000004', 'Student A 1B3', 'active'),
  ('13000000-0000-0000-0000-000000000005', 'Faculty 1B3', 'active'),
  ('13000000-0000-0000-0000-000000000006', 'Disabled 1B3', 'disabled');

INSERT INTO public.departments (id, name, code) VALUES
  ('23000000-0000-0000-0000-000000000001', 'CSE (AI & ML) 1B3', 'CSE-AIML-1B3');

-- Ensure active term for RPC tests
UPDATE public.academic_terms SET is_active = false WHERE is_active = true;
INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active) VALUES
  ('33000000-0000-0000-0000-000000000001', '2026-Sem1-1B3', '2026-01-01', '2026-06-30', true),
  ('33000000-0000-0000-0000-000000000002', '2025-Sem2-1B3', '2025-07-01', '2025-12-31', false);

INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
  ('43000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000001', 'Section A 1B3', 'a', true),
  ('43000000-0000-0000-0000-000000000002', '23000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000001', 'Section B 1B3', 'b', true),
  ('43000000-0000-0000-0000-000000000003', '23000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000002', 'Section C Past 1B3', 'c', false);

INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
  ('13000000-0000-0000-0000-000000000001', 'main_admin', NULL),
  ('13000000-0000-0000-0000-000000000002', 'cr_admin', '43000000-0000-0000-0000-000000000001'),
  ('13000000-0000-0000-0000-000000000003', 'cr_admin', '43000000-0000-0000-0000-000000000002'),
  ('13000000-0000-0000-0000-000000000004', 'student', NULL),
  ('13000000-0000-0000-0000-000000000005', 'faculty', NULL),
  ('13000000-0000-0000-0000-000000000006', 'student', NULL);

INSERT INTO public.role_permissions (role, permission_key)
VALUES ('cr_admin', 'section.manage_branding')
ON CONFLICT DO NOTHING;

-- Seed Storage objects as postgres (simulating trusted server upload)
INSERT INTO storage.objects (id, bucket_id, name, owner) VALUES
  ('93000000-0000-0000-0000-000000000001', 'section-branding', '43000000-0000-0000-0000-000000000001/banner.png', '13000000-0000-0000-0000-000000000001'),
  ('93000000-0000-0000-0000-000000000002', 'section-branding', '43000000-0000-0000-0000-000000000002/banner.png', '13000000-0000-0000-0000-000000000001');

-- ---------------------------------------------------------------------------
-- 2. Structural, Privilege, Helper & Bucket Checks (8 tests)
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = 'section_branding'
     AND c.relrowsecurity AND c.relforcerowsecurity),
  1,
  'section_branding has ENABLE and FORCE ROW LEVEL SECURITY'
);

SELECT is(
  (SELECT count(*)::int FROM information_schema.table_privileges
   WHERE table_schema = 'public' AND table_name = 'section_branding'
     AND grantee IN ('anon', 'PUBLIC', 'service_role')),
  0,
  'anon, PUBLIC, and service_role have zero privileges on section_branding'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'get_public_section_branding'
      AND p.prosecdef = true
      AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = 'postgres')
      AND 'search_path=public, pg_temp' = ANY(p.proconfig)
  )
  AND has_function_privilege('anon', 'public.get_public_section_branding(text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.get_public_section_branding(text)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.get_public_section_branding(text)', 'EXECUTE'),
  'get_public_section_branding is SECURITY DEFINER, owned by postgres, fixed search_path, granted only to anon and authenticated'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'audit_section_branding_changes'
      AND p.prosecdef = true
      AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = 'postgres')
      AND 'search_path=public, pg_temp' = ANY(p.proconfig)
  )
  AND NOT has_function_privilege('anon', 'public.audit_section_branding_changes()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.audit_section_branding_changes()', 'EXECUTE'),
  'audit_section_branding_changes is SECURITY DEFINER, owned by postgres, fixed search_path, not directly executable'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'storage_branding_section_id'
      AND p.prosecdef = false
      AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = 'postgres')
      AND 'search_path=public, pg_temp' = ANY(p.proconfig)
  )
  AND has_function_privilege('authenticated', 'public.storage_branding_section_id(text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.storage_branding_section_id(text)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.storage_branding_section_id(text)', 'EXECUTE')
  AND NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
    WHERE n.nspname = 'public' AND p.proname = 'storage_branding_section_id'
      AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  ),
  'storage_branding_section_id is SECURITY INVOKER, owned by postgres, fixed search_path, granted only to authenticated'
);

SELECT is(public.storage_branding_section_id('not-a-uuid/banner.png'), NULL, 'Malformed UUID prefix returns NULL without cast error');
SELECT is(public.storage_branding_section_id('43000000-0000-0000-0000-000000000001_extra/banner.png'), NULL, 'UUID prefix with extra chars returns NULL');

SELECT ok(
  EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'section-branding' AND public = true AND file_size_limit = 2097152
      AND allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
  ),
  'section-branding bucket configured as public, 2 MiB, png/jpeg/webp'
);

-- ---------------------------------------------------------------------------
-- 3. Path Format Constraints (5 tests)
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$INSERT INTO public.section_branding (section_id, banner_path)
    VALUES ('43000000-0000-0000-0000-000000000001', '43000000-0000-0000-0000-000000000002/banner.png')$$,
  '23514', NULL, 'Cross-section banner_path rejected by CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.section_branding (section_id, banner_path)
    VALUES ('43000000-0000-0000-0000-000000000001', '43000000-0000-0000-0000-000000000001/sub/banner.png')$$,
  '23514', NULL, 'Extra nested path segment rejected by two-segment CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.section_branding (section_id, banner_path)
    VALUES ('43000000-0000-0000-0000-000000000001', '43000000-0000-0000-0000-000000000001/')$$,
  '23514', NULL, 'Empty filename after slash rejected by CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.section_branding (section_id, logo_path)
    VALUES ('43000000-0000-0000-0000-000000000001', '43000000-0000-0000-0000-000000000001/..')$$,
  '23514', NULL, 'Dot-dot segment in logo_path rejected by CHECK'
);

SELECT throws_ok(
  $$INSERT INTO public.section_branding (section_id, accent_color)
    VALUES ('43000000-0000-0000-0000-000000000001', 'red')$$,
  '23514', NULL, 'Invalid hex accent_color rejected by CHECK'
);

-- ---------------------------------------------------------------------------
-- 4. Anonymous Access & Pre-Login RPC Tests (6 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;

SELECT is(
  (SELECT count(*)::int FROM public.get_public_section_branding('a')),
  1,
  'anon calling get_public_section_branding(a) returns 1 row even with no section_branding row'
);

SELECT ok(
  (SELECT accent_color IS NULL AND banner_path IS NULL AND section_slug = 'a'
   FROM public.get_public_section_branding('a')),
  'Missing section_branding row returns section fields with NULL branding values'
);

SELECT is(
  (SELECT count(*)::int FROM public.get_public_section_branding('z'))
  + (SELECT count(*)::int FROM public.get_public_section_branding(NULL))
  + (SELECT count(*)::int FROM public.get_public_section_branding('c')),
  0,
  'Unallowlisted, NULL, and inactive section slugs return 0 rows'
);

SELECT throws_ok($$SELECT * FROM public.section_branding$$, '42501', NULL, 'anon cannot query section_branding directly');
SELECT throws_ok($$SELECT * FROM public.sections$$, '42501', NULL, 'anon cannot query sections directly');
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'section-branding'), 0, 'anon cannot list section-branding objects in storage.objects');

SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name) VALUES ('section-branding', '43000000-0000-0000-0000-000000000001/anon-evil.png')$$,
  '42501', NULL, 'anon cannot INSERT into storage.objects for section-branding'
);

UPDATE storage.objects
SET name = '43000000-0000-0000-0000-000000000001/anon-moved.png'
WHERE id = '93000000-0000-0000-0000-000000000001';

-- Note: Direct SQL DELETE on storage.objects is blocked by Supabase's Storage protection trigger;
-- unauthorized delete behavior must be checked separately through the Storage HTTP API.
RESET ROLE;
SELECT is(
  (SELECT name FROM storage.objects WHERE id = '93000000-0000-0000-0000-000000000001'),
  '43000000-0000-0000-0000-000000000001/banner.png',
  'anon UPDATE on storage.objects leaves Section A object intact with original name'
);

-- ---------------------------------------------------------------------------
-- 5. CR Admin A: RLS, Attribution Trigger, Audit Trigger & Storage (12 tests)
-- ---------------------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"13000000-0000-0000-0000-000000000002","role":"authenticated","email":"cra1b3@classhub.test"}';

SELECT lives_ok(
  $$INSERT INTO public.section_branding (section_id, banner_path, accent_color, welcome_message, updated_by)
    VALUES ('43000000-0000-0000-0000-000000000001', '43000000-0000-0000-0000-000000000001/banner.png', '#1E40AF', 'Welcome A', '13000000-0000-0000-0000-000000000001')$$,
  'CR Admin A can insert Section A branding'
);

SELECT is(
  (SELECT updated_by FROM public.section_branding WHERE section_id = '43000000-0000-0000-0000-000000000001'),
  '13000000-0000-0000-0000-000000000002'::uuid,
  'updated_by trigger overwrites forged updated_by with auth.uid()'
);

SELECT lives_ok(
  $$UPDATE public.section_branding SET welcome_message = 'Welcome A v2', updated_by = '13000000-0000-0000-0000-000000000001'
    WHERE section_id = '43000000-0000-0000-0000-000000000001'$$,
  'CR Admin A can update Section A branding'
);

SELECT throws_ok(
  $$INSERT INTO public.section_branding (section_id, accent_color)
    VALUES ('43000000-0000-0000-0000-000000000002', '#000000')$$,
  '42501', NULL, 'CR Admin A cannot insert Section B branding'
);

DELETE FROM public.section_branding WHERE section_id = '43000000-0000-0000-0000-000000000001';

SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'section-branding'), 1, 'CR Admin A can list only Section A storage object');

SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name) VALUES ('section-branding', '43000000-0000-0000-0000-000000000001/evil.png')$$,
  '42501', NULL, 'CR Admin A cannot directly INSERT into storage.objects (server-only writes)'
);

UPDATE storage.objects
SET name = '43000000-0000-0000-0000-000000000001/moved.png'
WHERE id = '93000000-0000-0000-0000-000000000001';

SELECT is(
  (SELECT name FROM storage.objects WHERE id = '93000000-0000-0000-0000-000000000001'),
  '43000000-0000-0000-0000-000000000001/banner.png',
  'CR Admin A direct UPDATE on storage.objects leaves object name unchanged'
);

-- Note: Direct SQL DELETE on storage.objects is blocked by Supabase's Storage protection trigger;
-- client delete authorization must be checked separately through the Storage HTTP API.

-- Verify anon RPC returns populated public branding values and no private fields
SET LOCAL ROLE anon;
SELECT ok(
  (SELECT section_name = 'Section A 1B3'
     AND section_slug = 'a'
     AND accent_color = '#1E40AF'
     AND welcome_message = 'Welcome A v2'
     AND banner_path = '43000000-0000-0000-0000-000000000001/banner.png'
     AND logo_path IS NULL
   FROM public.get_public_section_branding('a')),
  'anon get_public_section_branding(a) returns populated public branding values'
);

SELECT is(
  (SELECT array_agg(keys.key_name ORDER BY keys.key_name)
   FROM jsonb_object_keys(to_jsonb((SELECT r FROM public.get_public_section_branding('a') r))) AS keys(key_name)),
  ARRAY['accent_color', 'banner_path', 'logo_path', 'section_id', 'section_name', 'section_slug', 'welcome_message'],
  'anon get_public_section_branding(a) exposes only the 7 public fields and no private fields'
);

-- Revoke section.manage_branding via explicit override and verify UPDATE is denied
RESET ROLE;
INSERT INTO public.user_permission_overrides (user_id, section_id, permission_key, is_granted)
VALUES ('13000000-0000-0000-0000-000000000002', '43000000-0000-0000-0000-000000000001', 'section.manage_branding', false);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"13000000-0000-0000-0000-000000000002","role":"authenticated","email":"cra1b3@classhub.test"}';

UPDATE public.section_branding
SET welcome_message = 'Override Denied'
WHERE section_id = '43000000-0000-0000-0000-000000000001';

SELECT is(
  (SELECT welcome_message FROM public.section_branding WHERE section_id = '43000000-0000-0000-0000-000000000001'),
  'Welcome A v2',
  'CR Admin A with section.manage_branding=false cannot update Section A branding'
);

-- Verify CR DELETE affected 0 rows, and verify audit rows for INSERT & UPDATE as Main Admin
SET LOCAL request.jwt.claims = '{"sub":"13000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1b3@classhub.test"}';

SELECT is((SELECT count(*)::int FROM public.section_branding), 1, 'CR Admin A DELETE affected 0 rows');

SELECT ok(
  EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE action = 'section_branding.created'
      AND actor_type = 'user'
      AND actor_id = '13000000-0000-0000-0000-000000000002'::uuid
      AND section_id = '43000000-0000-0000-0000-000000000001'::uuid
      AND before_json IS NULL
      AND after_json = '{"section_id":"43000000-0000-0000-0000-000000000001","banner_path":"43000000-0000-0000-0000-000000000001/banner.png","logo_path":null,"accent_color":"#1E40AF","welcome_message":"Welcome A"}'::jsonb
  ),
  'Audit trigger recorded section_branding.created with actor_id and safe allowlisted payload'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE action = 'section_branding.updated'
      AND actor_type = 'user'
      AND actor_id = '13000000-0000-0000-0000-000000000002'::uuid
      AND before_json->>'welcome_message' = 'Welcome A'
      AND after_json->>'welcome_message' = 'Welcome A v2'
  ),
  'Audit trigger recorded section_branding.updated with safe before and after payloads'
);

SELECT lives_ok(
  $$DELETE FROM public.section_branding WHERE section_id = '43000000-0000-0000-0000-000000000001'$$,
  'Main Admin can delete section_branding'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE action = 'section_branding.deleted'
      AND actor_type = 'user'
      AND actor_id = '13000000-0000-0000-0000-000000000001'::uuid
      AND before_json->>'welcome_message' = 'Welcome A v2'
      AND after_json IS NULL
  ),
  'Audit trigger recorded section_branding.deleted with Main Admin actor_id and NULL after_json'
);

SET LOCAL request.jwt.claims = '{"sub":"13000000-0000-0000-0000-000000000002","role":"authenticated","email":"cra1b3@classhub.test"}';
SELECT throws_ok(
  $$INSERT INTO public.section_branding (section_id, accent_color)
    VALUES ('43000000-0000-0000-0000-000000000001', '#999999')$$,
  '42501', NULL,
  'CR Admin A with section.manage_branding=false cannot insert Section A branding'
);

-- ---------------------------------------------------------------------------
-- 6. Student, Faculty, Disabled & Fail-Closed Audit Rollback Tests (6 tests)
-- ---------------------------------------------------------------------------
SET LOCAL request.jwt.claims = '{"sub":"13000000-0000-0000-0000-000000000004","role":"authenticated","email":"student1b3@classhub.test"}';
SELECT throws_ok($$INSERT INTO public.section_branding (section_id, accent_color) VALUES ('43000000-0000-0000-0000-000000000001', '#111111')$$, '42501', NULL, 'Student cannot insert section_branding');
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'section-branding'), 0, 'Student cannot list section-branding objects');

SET LOCAL request.jwt.claims = '{"sub":"13000000-0000-0000-0000-000000000005","role":"authenticated","email":"faculty1b3@classhub.test"}';
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'section-branding'), 0, 'Faculty cannot list section-branding objects');

SET LOCAL request.jwt.claims = '{"sub":"13000000-0000-0000-0000-000000000006","role":"authenticated","email":"disabled1b3@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.section_branding), 0, 'Disabled user receives 0 rows from section_branding');

-- Fail-closed test: if audit_logs insert fails, section_branding insert must roll back
RESET ROLE;
CREATE OR REPLACE FUNCTION public._test_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated audit failure'; END; $$;
CREATE TRIGGER trg_test_fail_audit BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public._test_fail_audit();

SELECT throws_ok(
  $$INSERT INTO public.section_branding (section_id, accent_color) VALUES ('43000000-0000-0000-0000-000000000002', '#222222')$$,
  'P0001', 'simulated audit failure',
  'section_branding insert fails when audit write fails'
);

SELECT is(
  (SELECT count(*)::int FROM public.section_branding WHERE section_id = '43000000-0000-0000-0000-000000000002'),
  0,
  'section_branding change is rolled back when audit write fails'
);

DROP TRIGGER trg_test_fail_audit ON public.audit_logs;
DROP FUNCTION public._test_fail_audit();

SELECT * FROM finish();
ROLLBACK;

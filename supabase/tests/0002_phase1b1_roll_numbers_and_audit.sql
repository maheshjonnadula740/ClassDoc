-- Phase 1B-1 pgTAP Tests: allowed_roll_numbers and audit_logs
-- Drafting only: do not apply or run without review.

BEGIN;

SELECT plan(48);

-- ---------------------------------------------------------------------------
-- 1. Seed fixtures (as postgres inside rolled-back tx)
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('11000000-0000-0000-0000-000000000001', 'admin1b@classhub.test'),
  ('11000000-0000-0000-0000-000000000002', 'cra1b@classhub.test'),
  ('11000000-0000-0000-0000-000000000003', 'faculty1b@classhub.test'),
  ('11000000-0000-0000-0000-000000000004', 'student1b@classhub.test'),
  ('11000000-0000-0000-0000-000000000005', 'disabledadmin1b@classhub.test');

INSERT INTO public.profiles (id, display_name, status) VALUES
  ('11000000-0000-0000-0000-000000000001', 'Main Admin 1B', 'active'),
  ('11000000-0000-0000-0000-000000000002', 'CR Section A 1B', 'active'),
  ('11000000-0000-0000-0000-000000000003', 'Faculty 1B', 'active'),
  ('11000000-0000-0000-0000-000000000004', 'Student A 1B', 'active'),
  ('11000000-0000-0000-0000-000000000005', 'Disabled Admin 1B', 'disabled');

INSERT INTO public.departments (id, name, code) VALUES
  ('21000000-0000-0000-0000-000000000001', 'CSE (AI & ML) 1B', 'CSE-AIML-1B');

INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active) VALUES
  ('31000000-0000-0000-0000-000000000001', '2026-Sem1-1B', '2026-01-01', '2026-06-30', false),
  ('31000000-0000-0000-0000-000000000002', '2026-Sem2-1B', '2026-07-01', '2026-12-31', false);

INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
  ('41000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'Section A 1B', 'a', true),
  ('41000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000002', 'Section A Term2 1B', 'a', false);

INSERT INTO public.user_roles (user_id, role, scope_section_id) VALUES
  ('11000000-0000-0000-0000-000000000001', 'main_admin', NULL),
  ('11000000-0000-0000-0000-000000000002', 'cr_admin', '41000000-0000-0000-0000-000000000001'),
  ('11000000-0000-0000-0000-000000000003', 'faculty', NULL),
  ('11000000-0000-0000-0000-000000000004', 'student', NULL),
  ('11000000-0000-0000-0000-000000000005', 'main_admin', NULL);

INSERT INTO public.audit_logs (id, actor_id, actor_type, action, entity_type, entity_id, section_id, after_json) VALUES
  ('71000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'user', 'roll_number.imported', 'allowed_roll_numbers', 'AIML-1B-001', '41000000-0000-0000-0000-000000000001', '{"roll_number":"AIML-1B-001","status":"pending"}'::jsonb);

-- ---------------------------------------------------------------------------
-- 2. RLS & Privilege Separation Checks (8 tests)
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN ('allowed_roll_numbers', 'audit_logs')
     AND c.relrowsecurity AND c.relforcerowsecurity),
  2,
  'allowed_roll_numbers and audit_logs have ENABLE and FORCE ROW LEVEL SECURITY'
);

SELECT is(
  (SELECT count(*)::int FROM information_schema.table_privileges
   WHERE table_schema = 'public'
     AND table_name IN ('allowed_roll_numbers', 'audit_logs')
     AND grantee IN ('anon', 'PUBLIC')),
  0,
  'anon and PUBLIC have zero privileges on allowed_roll_numbers and audit_logs'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.allowed_roll_numbers', 'SELECT, INSERT, UPDATE, DELETE'),
  'authenticated has zero privileges on allowed_roll_numbers'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.audit_logs', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.audit_logs', 'INSERT, UPDATE, DELETE'),
  'authenticated has only SELECT on audit_logs (no INSERT, UPDATE, or DELETE)'
);

SELECT ok(
  has_table_privilege('service_role', 'public.allowed_roll_numbers', 'SELECT, INSERT')
  AND NOT EXISTS (
    SELECT 1
    FROM information_schema.table_privileges
    WHERE table_schema = 'public'
      AND table_name = 'allowed_roll_numbers'
      AND grantee = 'service_role'
      AND privilege_type = 'UPDATE'
  )
  AND NOT has_table_privilege('service_role', 'public.allowed_roll_numbers', 'DELETE'),
  'service_role has SELECT, INSERT, no table-level UPDATE, and no DELETE on allowed_roll_numbers'
);

SELECT ok(
  has_column_privilege('service_role', 'public.allowed_roll_numbers', 'status', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'expected_email', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'expected_phone_e164', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'registration_code_hash', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'code_expires_at', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'claim_lock_token', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'claim_lock_expires_at', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'claimed_by', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'claimed_at', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'revoked_at', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'revoked_by', 'UPDATE')
  AND has_column_privilege('service_role', 'public.allowed_roll_numbers', 'import_batch_id', 'UPDATE'),
  'service_role has UPDATE on all 12 explicitly granted allowed_roll_numbers columns'
);

SELECT ok(
  NOT has_column_privilege('service_role', 'public.allowed_roll_numbers', 'id', 'UPDATE')
  AND NOT has_column_privilege('service_role', 'public.allowed_roll_numbers', 'roll_number', 'UPDATE')
  AND NOT has_column_privilege('service_role', 'public.allowed_roll_numbers', 'section_id', 'UPDATE')
  AND NOT has_column_privilege('service_role', 'public.allowed_roll_numbers', 'academic_term_id', 'UPDATE')
  AND NOT has_column_privilege('service_role', 'public.allowed_roll_numbers', 'created_at', 'UPDATE')
  AND NOT has_column_privilege('service_role', 'public.allowed_roll_numbers', 'updated_at', 'UPDATE'),
  'service_role has no UPDATE on protected allowed_roll_numbers columns'
);

SELECT ok(
  has_table_privilege('service_role', 'public.audit_logs', 'INSERT')
  AND NOT has_table_privilege('service_role', 'public.audit_logs', 'SELECT, UPDATE, DELETE'),
  'service_role has INSERT only on audit_logs (no SELECT, UPDATE, or DELETE)'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.prevent_audit_logs_mutation()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.prevent_audit_logs_mutation()', 'EXECUTE'),
  'anon and authenticated cannot execute prevent_audit_logs_mutation()'
);

SELECT is(
  (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'allowed_roll_numbers'),
  0,
  'allowed_roll_numbers has zero client RLS policies'
);

-- ---------------------------------------------------------------------------
-- 3. allowed_roll_numbers Constraints & History Preservation (9 tests)
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email)
    VALUES ('AIML-BAD-FK', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000002', 'a@test.edu')$$,
  '23503', NULL,
  'Mismatched (section_id, academic_term_id) rejected by composite FK'
);

SELECT throws_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id)
    VALUES ('AIML-NO-FACTOR', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001')$$,
  '23514', NULL,
  'Row without email, phone, or registration_code_hash rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email, status)
    VALUES ('AIML-LOCK-ERR', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'b@test.edu', 'claiming')$$,
  '23514', NULL,
  'claiming status without claim_lock_token and claim_lock_expires_at rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email, status)
    VALUES ('AIML-CLAIM-ERR', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'c@test.edu', 'claimed')$$,
  '23514', NULL,
  'claimed status without claimed_by and claimed_at rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email, status, claimed_by, claimed_at)
    VALUES ('AIML-PEND-ERR', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'd@test.edu', 'pending', '11000000-0000-0000-0000-000000000004', now())$$,
  '23514', NULL,
  'pending status with claimed_by/claimed_at rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email, status)
    VALUES ('AIML-REV-ERR', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'e@test.edu', 'revoked')$$,
  '23514', NULL,
  'revoked status without revoked_at and revoked_by rejected'
);

SELECT lives_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email, status, revoked_at, revoked_by)
    VALUES ('AIML-PRE-REV', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'f@test.edu', 'revoked', now(), '11000000-0000-0000-0000-000000000001')$$,
  'Pre-claim revocation succeeds with claimed_by/claimed_at NULL'
);

SELECT lives_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email, status, claimed_by, claimed_at, revoked_at, revoked_by)
    VALUES ('AIML-POST-REV', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'g@test.edu', 'revoked', '11000000-0000-0000-0000-000000000004', now() - interval '1 hour', now(), '11000000-0000-0000-0000-000000000001')$$,
  'Post-claim revocation preserves claimed_by and claimed_at'
);

SELECT throws_ok(
  $$INSERT INTO public.allowed_roll_numbers (roll_number, section_id, academic_term_id, expected_email)
    VALUES ('AIML-POST-REV', '41000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'g2@test.edu')$$,
  '23505', NULL,
  'Duplicate (roll_number, academic_term_id) rejected'
);

-- ---------------------------------------------------------------------------
-- 4. audit_logs Actor, Blocked Secret Keys (all 8 in before/after) & Trigger (21 tests)
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$INSERT INTO public.audit_logs (actor_id, actor_type, action, entity_type)
    VALUES (NULL, 'user', 'x', 'y')$$,
  '23514', NULL, 'actor_type=user with NULL actor_id rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.audit_logs (actor_id, actor_type, action, entity_type)
    VALUES ('11000000-0000-0000-0000-000000000001', 'system', 'x', 'y')$$,
  '23514', NULL, 'actor_type=system with non-null actor_id rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.audit_logs (actor_id, actor_type, action, entity_type)
    VALUES ('11000000-0000-0000-0000-000000000001', 'anonymous', 'x', 'y')$$,
  '23514', NULL, 'actor_type=anonymous with non-null actor_id rejected'
);

-- Blocked secret keys in before_json (all 8 keys)
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, before_json) VALUES ('system', 'x', 'y', '{"registration_code_hash":"v"}'::jsonb)$$, '23514', NULL, 'before_json blocks registration_code_hash');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, before_json) VALUES ('system', 'x', 'y', '{"expected_email":"v"}'::jsonb)$$, '23514', NULL, 'before_json blocks expected_email');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, before_json) VALUES ('system', 'x', 'y', '{"expected_phone_e164":"v"}'::jsonb)$$, '23514', NULL, 'before_json blocks expected_phone_e164');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, before_json) VALUES ('system', 'x', 'y', '{"claim_lock_token":"v"}'::jsonb)$$, '23514', NULL, 'before_json blocks claim_lock_token');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, before_json) VALUES ('system', 'x', 'y', '{"password":"v"}'::jsonb)$$, '23514', NULL, 'before_json blocks password');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, before_json) VALUES ('system', 'x', 'y', '{"otp":"v"}'::jsonb)$$, '23514', NULL, 'before_json blocks otp');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, before_json) VALUES ('system', 'x', 'y', '{"token":"v"}'::jsonb)$$, '23514', NULL, 'before_json blocks token');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, before_json) VALUES ('system', 'x', 'y', '{"secret":"v"}'::jsonb)$$, '23514', NULL, 'before_json blocks secret');

-- Blocked secret keys in after_json (all 8 keys)
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, after_json) VALUES ('system', 'x', 'y', '{"registration_code_hash":"v"}'::jsonb)$$, '23514', NULL, 'after_json blocks registration_code_hash');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, after_json) VALUES ('system', 'x', 'y', '{"expected_email":"v"}'::jsonb)$$, '23514', NULL, 'after_json blocks expected_email');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, after_json) VALUES ('system', 'x', 'y', '{"expected_phone_e164":"v"}'::jsonb)$$, '23514', NULL, 'after_json blocks expected_phone_e164');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, after_json) VALUES ('system', 'x', 'y', '{"claim_lock_token":"v"}'::jsonb)$$, '23514', NULL, 'after_json blocks claim_lock_token');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, after_json) VALUES ('system', 'x', 'y', '{"password":"v"}'::jsonb)$$, '23514', NULL, 'after_json blocks password');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, after_json) VALUES ('system', 'x', 'y', '{"otp":"v"}'::jsonb)$$, '23514', NULL, 'after_json blocks otp');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, after_json) VALUES ('system', 'x', 'y', '{"token":"v"}'::jsonb)$$, '23514', NULL, 'after_json blocks token');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_type, action, entity_type, after_json) VALUES ('system', 'x', 'y', '{"secret":"v"}'::jsonb)$$, '23514', NULL, 'after_json blocks secret');

-- Append-only trigger tested directly as postgres (bypasses grant/RLS blocks to hit trigger)
SELECT throws_ok(
  $$UPDATE public.audit_logs SET action = 'tampered' WHERE id = '71000000-0000-0000-0000-000000000001'$$,
  'P0001', 'audit_logs is append-only',
  'Append-only trigger rejects UPDATE as postgres'
);

SELECT throws_ok(
  $$DELETE FROM public.audit_logs WHERE id = '71000000-0000-0000-0000-000000000001'$$,
  'P0001', 'audit_logs is append-only',
  'Append-only trigger rejects DELETE as postgres'
);

-- ---------------------------------------------------------------------------
-- 5. Authenticated JWT Role Isolation (8 tests)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

-- Main Admin
SET LOCAL request.jwt.claims = '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated","email":"admin1b@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.audit_logs), 1, 'Active Main Admin can read audit_logs');
SELECT throws_ok($$SELECT * FROM public.allowed_roll_numbers$$, '42501', NULL, 'Main Admin client cannot read allowed_roll_numbers directly');
SELECT throws_ok($$INSERT INTO public.audit_logs (actor_id, actor_type, action, entity_type) VALUES ('11000000-0000-0000-0000-000000000001', 'user', 'forged', 'audit_logs')$$, '42501', NULL, 'Main Admin client cannot INSERT into audit_logs');
SELECT throws_ok($$UPDATE public.audit_logs SET action = 'forged' WHERE id = '71000000-0000-0000-0000-000000000001'$$, '42501', NULL, 'Main Admin client UPDATE denied by missing grant before trigger');

-- CR Admin A
SET LOCAL request.jwt.claims = '{"sub":"11000000-0000-0000-0000-000000000002","role":"authenticated","email":"cra1b@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.audit_logs), 0, 'CR Admin A receives 0 rows from audit_logs');

-- Faculty
SET LOCAL request.jwt.claims = '{"sub":"11000000-0000-0000-0000-000000000003","role":"authenticated","email":"faculty1b@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.audit_logs), 0, 'Faculty receives 0 rows from audit_logs');

-- Student
SET LOCAL request.jwt.claims = '{"sub":"11000000-0000-0000-0000-000000000004","role":"authenticated","email":"student1b@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.audit_logs), 0, 'Student receives 0 rows from audit_logs');

-- Disabled Main Admin
SET LOCAL request.jwt.claims = '{"sub":"11000000-0000-0000-0000-000000000005","role":"authenticated","email":"disabledadmin1b@classhub.test"}';
SELECT is((SELECT count(*)::int FROM public.audit_logs), 0, 'Disabled Main Admin receives 0 rows from audit_logs');

SELECT * FROM finish();
ROLLBACK;

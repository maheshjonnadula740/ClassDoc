-- Phase 2A pgTAP Tests: Authentication, Provisioning, Rate Limiting & Durable Reconciliation
-- Drafted for local Supabase validation only.

BEGIN;

SELECT plan(76);

-- ---------------------------------------------------------------------------
-- 0. Seed Base Fixtures (Terms, Department, Sections, Allowed Roll Numbers)
-- ---------------------------------------------------------------------------
INSERT INTO public.approved_institutional_domains (domain) VALUES ('college.edu');
INSERT INTO public.departments (id, name, code) VALUES
  ('28000000-0000-0000-0000-000000000001', 'CSE AI&ML 2A', 'CSE-AIML-2A');

UPDATE public.academic_terms SET is_active = false WHERE is_active = true;
INSERT INTO public.academic_terms (id, name, starts_on, ends_on, is_active) VALUES
  ('38000000-0000-0000-0000-000000000001', '2026-2027 Active Term 2A', CURRENT_DATE - 30, CURRENT_DATE + 180, true),
  ('38000000-0000-0000-0000-000000000002', '2025-2026 Past Term 2A', CURRENT_DATE - 365, CURRENT_DATE - 60, false);

INSERT INTO public.sections (id, department_id, academic_term_id, name, slug, is_active) VALUES
  ('48000000-0000-0000-0000-000000000001', '28000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000001', 'Section A', 'a', true),
  ('48000000-0000-0000-0000-000000000002', '28000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000001', 'Section B', 'b', true),
  ('48000000-0000-0000-0000-000000000003', '28000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000002', 'Section A Old', 'a', true);

INSERT INTO public.allowed_roll_numbers (id, roll_number, section_id, academic_term_id, expected_email, registration_code_hash, code_expires_at, status) VALUES
  -- Roll 101 in Active Term (expired code, valid expected_email -> OTP still allowed)
  ('78000000-0000-0000-0000-000000000001', '2A-101', '48000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000001', 'stu101@college.edu', '$scrypt$expiredhash', clock_timestamp() - interval '1 day', 'pending'),
  -- Same Roll 101 in Past Term (must not conflict or be reserved)
  ('78000000-0000-0000-0000-000000000002', '2A-101', '48000000-0000-0000-0000-000000000003', '38000000-0000-0000-0000-000000000002', 'stu101@college.edu', NULL, NULL, 'pending'),
  -- Roll 102 in Active Term (valid registration_code_hash)
  ('78000000-0000-0000-0000-000000000003', '2A-102', '48000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000001', 'stu102@college.edu', '$scrypt$validhash102', clock_timestamp() + interval '1 day', 'pending'),
  -- Roll 201 in Section B (for CR isolation test)
  ('78000000-0000-0000-0000-000000000004', '2A-201', '48000000-0000-0000-0000-000000000002', '38000000-0000-0000-0000-000000000001', 'stu201@college.edu', '$scrypt$validhash201', clock_timestamp() + interval '1 day', 'pending'),
  -- Roll 103 in Active Term (NULL expected_email, valid registration_code_hash -> requires approved institutional domain)
  ('78000000-0000-0000-0000-000000000006', '2A-103', '48000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000001', NULL, '$scrypt$validhash103', clock_timestamp() + interval '1 day', 'pending');

INSERT INTO auth.users (id, email, email_confirmed_at, raw_app_meta_data) VALUES
  ('18000000-0000-0000-0000-000000000001', 'admin2a@college.edu', now(), '{"classhub_flow":"main_admin_bootstrap"}'::jsonb),
  ('18000000-0000-0000-0000-000000000002', 'stu101@college.edu', now(), '{}'::jsonb),
  ('18000000-0000-0000-0000-000000000003', 'stu102@college.edu', now(), '{}'::jsonb),
  ('18000000-0000-0000-0000-000000000004', 'stu201@college.edu', now(), '{}'::jsonb),
  ('18000000-0000-0000-0000-000000000005', 'fac2a@college.edu', now(), '{"classhub_flow":"faculty_invite"}'::jsonb),
  ('18000000-0000-0000-0000-000000000006', 'wrong@college.edu', now(), '{}'::jsonb),
  ('18000000-0000-0000-0000-000000000007', 'unconfirmed@college.edu', NULL, '{}'::jsonb),
  ('18000000-0000-0000-0000-000000000008', 'orphan2a@college.edu', now(), '{"classhub_flow":"student_claim"}'::jsonb),
  ('18000000-0000-0000-0000-000000000010', 'arbitrary@gmail.com', now(), '{}'::jsonb),
  ('18000000-0000-0000-0000-000000000011', 'fenced2a@college.edu', now(), '{"classhub_flow":"student_claim"}'::jsonb),
  ('18000000-0000-0000-0000-000000000012', 'facunconf@college.edu', NULL, '{"classhub_flow":"faculty_invite"}'::jsonb);

-- ---------------------------------------------------------------------------
-- 1. Privilege & Default-Deny Tests (9 assertions)
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT count(*)::int FROM pg_class c
   JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN ('auth_rate_limits', 'auth_reconciliation_queue', 'auth_cleanup_fences', 'faculty_invitations', 'approved_institutional_domains')
     AND c.relrowsecurity = true
     AND c.relforcerowsecurity = true),
  5,
  'All 5 Phase 2A server-only tables have ENABLE and FORCE ROW LEVEL SECURITY'
);

SELECT is(
  (SELECT count(*)::int FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('auth_rate_limits', 'auth_reconciliation_queue', 'auth_cleanup_fences', 'faculty_invitations', 'approved_institutional_domains')),
  0,
  'All 5 Phase 2A server-only tables have zero client RLS policies'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.auth_rate_limits', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.auth_rate_limits', 'SELECT')
  AND NOT has_table_privilege('service_role', 'public.auth_rate_limits', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.auth_reconciliation_queue', 'SELECT')
  AND NOT has_table_privilege('service_role', 'public.auth_reconciliation_queue', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.auth_cleanup_fences', 'SELECT')
  AND NOT has_table_privilege('service_role', 'public.auth_cleanup_fences', 'DELETE')
  AND NOT has_table_privilege('authenticated', 'public.faculty_invitations', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.approved_institutional_domains', 'SELECT')
  AND NOT has_table_privilege('service_role', 'public.approved_institutional_domains', 'INSERT'),
  'anon, authenticated, and service_role have zero direct table privileges on Phase 2A internal tables'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.reserve_roll_number_claim(text, uuid, integer)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.reserve_roll_number_claim(text, uuid, integer)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.finalize_roll_number_claim(uuid, uuid, uuid, text, text, text, text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.provision_faculty_account(uuid, uuid, text, text, integer, public.user_status)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.accept_faculty_invitation(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.accept_faculty_invitation(uuid)', 'EXECUTE'),
  'anon and authenticated cannot execute privileged Phase 2A RPCs'
);

SELECT ok(
  NOT has_function_privilege('service_role', 'public.bootstrap_main_admin(uuid, text)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.resolve_dead_letter_reconciliation(uuid, text)', 'EXECUTE'),
  'service_role cannot execute bootstrap_main_admin or resolve_dead_letter_reconciliation'
);

SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT * FROM public.reserve_roll_number_claim('2A-101', '38000000-0000-0000-0000-000000000001', 30)$$, '42501', NULL, 'authenticated call to reserve_roll_number_claim rejected');
SELECT throws_ok($$SELECT * FROM public.auth_rate_limits$$, '42501', NULL, 'authenticated SELECT on auth_rate_limits rejected');
RESET ROLE;

SELECT ok(
  (SELECT count(*)::int = 15 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN (
       'reserve_roll_number_claim', 'extend_roll_number_claim_lock', 'release_roll_number_claim',
       'finalize_roll_number_claim', 'check_and_increment_auth_rate_limit', 'cleanup_expired_auth_rate_limits',
       'provision_faculty_account', 'assign_cr_admin', 'accept_faculty_invitation', 'enqueue_auth_reconciliation',
       'attach_auth_user_to_claim_intent', 'process_auth_reconciliation_step', 'discover_orphaned_auth_users',
       'bootstrap_main_admin', 'resolve_dead_letter_reconciliation'
     )
     AND p.prosecdef = true
     AND pg_get_userbyid(p.proowner) = 'postgres'
     AND 'search_path=""' = ANY(p.proconfig)),
  'All 15 Phase 2A SECURITY DEFINER RPCs are owned by postgres with empty search_path'
);

SET LOCAL ROLE service_role;
SELECT ok(
  public.canonical_orphan_cleanup_operation_id('18000000-0000-0000-0000-000000000008')::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
  'canonical_orphan_cleanup_operation_id produces a genuine RFC 4122 UUIDv5'
);
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 2. Term-Specific Reservation, Extension, Release & Supersession (9 assertions)
-- ---------------------------------------------------------------------------
SET LOCAL ROLE service_role;

-- Inactive term reservation rejected (0 rows)
SELECT is(
  (SELECT count(*)::int FROM public.reserve_roll_number_claim('2A-101', '38000000-0000-0000-0000-000000000002', 30)),
  0,
  'reserve_roll_number_claim returns 0 rows for inactive academic term'
);

-- Reserve 2A-101 in active term (even though registration code is expired, OTP path remains eligible)
SELECT set_config(
  'test.lock101',
  (SELECT claim_lock_token::text FROM public.reserve_roll_number_claim('2A-101', '38000000-0000-0000-0000-000000000001', 30)),
  true
);
SELECT ok(current_setting('test.lock101', true) IS NOT NULL, 'reserve_roll_number_claim reserves active-term 2A-101 even with expired code');

-- Second concurrent reservation on 2A-101 returns 0 rows
SELECT is(
  (SELECT count(*)::int FROM public.reserve_roll_number_claim('2A-101', '38000000-0000-0000-0000-000000000001', 30)),
  0,
  'Concurrent reserve_roll_number_claim returns 0 rows while lock is active'
);

-- Wrong token cannot extend or release
SELECT is(public.extend_roll_number_claim_lock('78000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000099', 30), false, 'Wrong token cannot extend lock');
SELECT is(public.release_roll_number_claim('78000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000099'), false, 'Wrong token cannot release lock');
SELECT is(public.extend_roll_number_claim_lock('78000000-0000-0000-0000-000000000001', current_setting('test.lock101')::uuid, 30), true, 'Valid token extends lock');

-- Expire lock -> supersede with new reservation -> old token cannot release new reservation
RESET ROLE;
UPDATE public.allowed_roll_numbers SET claim_lock_expires_at = clock_timestamp() - interval '5 seconds' WHERE id = '78000000-0000-0000-0000-000000000001';

SET LOCAL ROLE service_role;
SELECT set_config(
  'test.lock101_new',
  (SELECT claim_lock_token::text FROM public.reserve_roll_number_claim('2A-101', '38000000-0000-0000-0000-000000000001', 30)),
  true
);
SELECT isnt(current_setting('test.lock101_new')::uuid, current_setting('test.lock101')::uuid, 'Expired reservation superseded with new claim_lock_token');
SELECT is(public.release_roll_number_claim('78000000-0000-0000-0000-000000000001', current_setting('test.lock101')::uuid), false, 'Superseded token cannot release newer reservation');
SELECT is(public.extend_roll_number_claim_lock('78000000-0000-0000-0000-000000000001', current_setting('test.lock101')::uuid, 30), false, 'Superseded token cannot extend newer reservation');

-- ---------------------------------------------------------------------------
-- 3. Finalization: Email OTP, Registration Code, Rollback & Eligibility (13 assertions)
-- ---------------------------------------------------------------------------
-- Wrong verification_method rejected; registration_code rejected on expired code; wrong user rejected on email_otp
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000001', current_setting('test.lock101_new')::uuid, '18000000-0000-0000-0000-000000000002', 'Stu 101', 'registration_code', '$scrypt$expiredhash', NULL)$$,
  '42501', NULL, 'Expired registration code rejected on finalization'
);
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000001', current_setting('test.lock101_new')::uuid, '18000000-0000-0000-0000-000000000006', 'Wrong User', 'email_otp', NULL, NULL)$$,
  '42501', NULL, 'Mismatched email_otp user rejected on finalization'
);
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000001', current_setting('test.lock101_new')::uuid, '18000000-0000-0000-0000-000000000007', 'Unconfirmed', 'email_otp', NULL, NULL)$$,
  '42501', NULL, 'Unconfirmed Auth email rejected on finalization'
);

-- Valid email_otp succeeds despite expired registration code!
SELECT lives_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000001', current_setting('test.lock101_new')::uuid, '18000000-0000-0000-0000-000000000002', 'Stu 101', 'email_otp', NULL, 'v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$$,
  'Valid email_otp finalizes 2A-101 even when registration code is expired'
);

-- Duplicate finalization rejected
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000001', current_setting('test.lock101_new')::uuid, '18000000-0000-0000-0000-000000000002', 'Stu 101', 'email_otp', NULL, NULL)$$,
  'P0001', NULL, 'Duplicate finalization of claimed roll rejected'
);

-- Registration code path: reserve 2A-102, reject mismatched code hash, then succeed & verify hash cleared
SELECT set_config(
  'test.lock102',
  (SELECT claim_lock_token::text FROM public.reserve_roll_number_claim('2A-102', '38000000-0000-0000-0000-000000000001', 30)),
  true
);
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000003', current_setting('test.lock102')::uuid, '18000000-0000-0000-0000-000000000003', 'Stu 102', 'registration_code', '$scrypt$wronghash', NULL)$$,
  '42501', NULL, 'Mismatched registration_code hash snapshot rejected'
);
SELECT lives_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000003', current_setting('test.lock102')::uuid, '18000000-0000-0000-0000-000000000003', 'Stu 102', 'registration_code', '$scrypt$validhash102', NULL)$$,
  'Valid registration_code finalizes 2A-102'
);

RESET ROLE;
SELECT is((SELECT registration_code_hash FROM public.allowed_roll_numbers WHERE id = '78000000-0000-0000-0000-000000000003'), NULL, 'Single-use registration_code_hash cleared on claim');

-- Expired/deactivated term during finalization rejected atomically
SET LOCAL ROLE service_role;
SELECT set_config(
  'test.lock201',
  (SELECT claim_lock_token::text FROM public.reserve_roll_number_claim('2A-201', '38000000-0000-0000-0000-000000000001', 30)),
  true
);
RESET ROLE;
UPDATE public.academic_terms SET ends_on = CURRENT_DATE - 1 WHERE id = '38000000-0000-0000-0000-000000000001';

SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000004', current_setting('test.lock201')::uuid, '18000000-0000-0000-0000-000000000004', 'Stu 201', 'email_otp', NULL, NULL)$$,
  'P0001', NULL, 'Finalization rejects academic term expired after reservation'
);

-- Restore term ends_on and finalize 2A-201 for CR test
RESET ROLE;
UPDATE public.academic_terms SET ends_on = CURRENT_DATE + 180 WHERE id = '38000000-0000-0000-0000-000000000001';
SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000004', current_setting('test.lock201')::uuid, '18000000-0000-0000-0000-000000000004', 'Stu 201', 'email_otp', NULL, NULL)$$,
  'Finalization succeeds once term is active again'
);

-- Registration code with NULL expected_email rejects non-institutional email domain, NULL verification_method, and unsupported method
SELECT set_config(
  'test.lock103',
  (SELECT claim_lock_token::text FROM public.reserve_roll_number_claim('2A-103', '38000000-0000-0000-0000-000000000001', 30)),
  true
);
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000006', current_setting('test.lock103')::uuid, '18000000-0000-0000-0000-000000000010', 'Non Institutional', NULL, '$scrypt$validhash103', NULL)$$,
  '22023', NULL, 'NULL verification_method rejected on finalization'
);
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000006', current_setting('test.lock103')::uuid, '18000000-0000-0000-0000-000000000010', 'Non Institutional', 'magic_link', '$scrypt$validhash103', NULL)$$,
  '22023', NULL, 'Unsupported verification_method rejected on finalization'
);
SELECT throws_ok(
  $$SELECT public.finalize_roll_number_claim('78000000-0000-0000-0000-000000000006', current_setting('test.lock103')::uuid, '18000000-0000-0000-0000-000000000010', 'Non Institutional', 'registration_code', '$scrypt$validhash103', NULL)$$,
  '42501', NULL, 'Registration code with NULL expected_email rejects non-institutional email domain'
);
SELECT public.release_roll_number_claim('78000000-0000-0000-0000-000000000006', current_setting('test.lock103')::uuid);

-- ---------------------------------------------------------------------------
-- 4. Weighted Sliding-Window Rate Limiter & Cleanup (7 assertions)
-- ---------------------------------------------------------------------------
SELECT throws_ok($$SELECT * FROM public.check_and_increment_auth_rate_limit('ip:bad', 0, 60, 60)$$, '22023', NULL, 'Rate limit rejects max_attempts = 0');
SELECT is((SELECT allowed FROM public.check_and_increment_auth_rate_limit('ip:test1', 2, 60, 300)), true, 'Rate limit allows attempt 1 of 2');
SELECT is((SELECT allowed FROM public.check_and_increment_auth_rate_limit('ip:test1', 2, 60, 300)), true, 'Rate limit allows attempt 2 of 2');
SELECT is((SELECT allowed FROM public.check_and_increment_auth_rate_limit('ip:test1', 2, 60, 300)), false, 'Rate limit blocks attempt 3 of 2');
SELECT throws_ok($$SELECT * FROM public.check_and_increment_auth_rate_limit('ip:test1', 5, 60, 300)$$, '22023', NULL, 'Rate limit rejects bucket config mismatch');

-- Backdate updated_at while keeping locked_until active -> cleanup must NOT delete active lockout
RESET ROLE;
UPDATE public.auth_rate_limits SET updated_at = clock_timestamp() - interval '48 hours' WHERE bucket_key = 'ip:test1';
SET LOCAL ROLE service_role;
SELECT is(public.cleanup_expired_auth_rate_limits(24), 0, 'cleanup_expired_auth_rate_limits preserves bucket with active locked_until');

RESET ROLE;
UPDATE public.auth_rate_limits
SET locked_until = clock_timestamp() - interval '1 minute',
    window_started_at = clock_timestamp() - interval '10 minutes'
WHERE bucket_key = 'ip:test1';
SET LOCAL ROLE service_role;
SELECT is(public.cleanup_expired_auth_rate_limits(24), 1, 'cleanup_expired_auth_rate_limits deletes stale unlocked bucket');

-- ---------------------------------------------------------------------------
-- 5. Bootstrap Role Boundary, Faculty Provisioning & CR Assignment (17 assertions)
-- ---------------------------------------------------------------------------
-- classhub_ops_admin cannot call bootstrap_main_admin without SET ROLE classhub_bootstrap (NOINHERIT)
RESET ROLE;
GRANT classhub_ops_admin, classhub_bootstrap TO CURRENT_USER;
SELECT throws_ok(
  $$SET LOCAL ROLE classhub_ops_admin; SELECT public.bootstrap_main_admin('18000000-0000-0000-0000-000000000001', 'Main Admin 2A')$$,
  '42501', NULL, 'classhub_ops_admin without SET ROLE classhub_bootstrap cannot call bootstrap_main_admin'
);

SET LOCAL ROLE classhub_bootstrap;
SELECT public.bootstrap_main_admin('18000000-0000-0000-0000-000000000001', 'Main Admin 2A');
RESET ROLE;
SELECT is(
  (SELECT count(*)::int FROM public.user_roles WHERE user_id = '18000000-0000-0000-0000-000000000001' AND role = 'main_admin'),
  1,
  'classhub_bootstrap can execute bootstrap_main_admin once'
);
SELECT throws_ok(
  $$SET LOCAL ROLE classhub_bootstrap; SELECT public.bootstrap_main_admin('18000000-0000-0000-0000-000000000006', 'Second Admin')$$,
  '23505', NULL, 'Second bootstrap_main_admin call permanently rejected'
);
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.audit_logs WHERE action = 'admin.bootstrapped'), 1, 'admin.bootstrapped audit event recorded');

-- Faculty provisioning: non-admin actor rejected; existing student rejected; valid pending faculty succeeds; duplicate employee_code rejected
SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$SELECT public.provision_faculty_account('18000000-0000-0000-0000-000000000002', '18000000-0000-0000-0000-000000000005', 'Fac 2A', 'EMP-2A-1', 72, 'pending')$$,
  '42501', NULL, 'Non-admin actor cannot provision faculty'
);
SELECT throws_ok(
  $$SELECT public.provision_faculty_account('18000000-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000002', 'Student As Fac', 'EMP-2A-2', 72, 'pending')$$,
  '23505', NULL, 'Existing student account cannot be provisioned as faculty'
);
SELECT lives_ok(
  $$SELECT public.provision_faculty_account('18000000-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000005', 'Fac 2A', 'EMP-2A-1', 72, 'pending')$$,
  'Main Admin provisions pending faculty account with invitation'
);
SELECT throws_ok(
  $$SELECT public.provision_faculty_account('18000000-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000006', 'Fac Dup', 'EMP-2A-1', 72, 'pending')$$,
  '23505', NULL, 'Duplicate employee_code rejected'
);

-- Faculty invitation acceptance: unconfirmed email rejected, expired invitation rejected, valid invitation activates profile/faculty_profile
SELECT public.provision_faculty_account('18000000-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000012', 'Fac Unconf', 'EMP-2A-UNCONF', 72, 'pending');
SELECT throws_ok(
  $$SELECT public.accept_faculty_invitation('18000000-0000-0000-0000-000000000012')$$,
  '42501', NULL, 'accept_faculty_invitation rejects unconfirmed Auth email'
);
RESET ROLE;
UPDATE auth.users SET email_confirmed_at = now() WHERE id = '18000000-0000-0000-0000-000000000012';
UPDATE public.faculty_invitations SET expires_at = clock_timestamp() - interval '1 hour' WHERE user_id = '18000000-0000-0000-0000-000000000012';
SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$SELECT public.accept_faculty_invitation('18000000-0000-0000-0000-000000000012')$$,
  '42501', NULL, 'accept_faculty_invitation rejects expired invitation'
);
SELECT lives_ok(
  $$SELECT public.accept_faculty_invitation('18000000-0000-0000-0000-000000000005')$$,
  'accept_faculty_invitation succeeds for confirmed pending faculty invitation'
);
RESET ROLE;
SELECT ok(
  (SELECT status = 'active' FROM public.profiles WHERE id = '18000000-0000-0000-0000-000000000005')
  AND (SELECT status = 'active' FROM public.faculty_profiles WHERE profile_id = '18000000-0000-0000-0000-000000000005')
  AND (SELECT status = 'accepted' FROM public.faculty_invitations WHERE user_id = '18000000-0000-0000-0000-000000000005')
  AND EXISTS (SELECT 1 FROM public.audit_logs WHERE actor_id = '18000000-0000-0000-0000-000000000005' AND action = 'faculty.invitation_accepted'),
  'accept_faculty_invitation activates profile, faculty_profile, marks invitation accepted, and writes audit log'
);
SET LOCAL ROLE service_role;

-- CR Admin assignment: cross-section student rejected; active Section A student succeeds; second CR in Section A rejected
SELECT throws_ok(
  $$SELECT public.assign_cr_admin('18000000-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000004', '48000000-0000-0000-0000-000000000001')$$,
  '42501', NULL, 'Cross-section student cannot be assigned CR Admin for Section A'
);
SELECT lives_ok(
  $$SELECT public.assign_cr_admin('18000000-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000002', '48000000-0000-0000-0000-000000000001')$$,
  'Main Admin assigns Section A student as CR Admin'
);
SELECT throws_ok(
  $$SELECT public.assign_cr_admin('18000000-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000003', '48000000-0000-0000-0000-000000000001')$$,
  '23505', NULL, 'Second CR Admin in same section rejected'
);

-- Disabled account check: disabling Stu 101 immediately blocks is_active_user() and current_student_id()
RESET ROLE;
UPDATE public.profiles SET status = 'disabled' WHERE id = '18000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"18000000-0000-0000-0000-000000000002","role":"authenticated"}';
SELECT is(public.is_active_user(), false, 'Disabled user immediately fails is_active_user()');
SELECT is(public.current_student_id(), NULL, 'Disabled user immediately gets NULL from current_student_id()');
RESET ROLE;
RESET request.jwt.claims;

-- ---------------------------------------------------------------------------
-- 6. Reconciliation Intents, Durable Fences, Orphan Discovery & Dead-Letter (21 assertions)
-- ---------------------------------------------------------------------------
-- Unexpired pending faculty invitation (even 30 days old) MUST NOT be discovered as orphan
UPDATE auth.users SET created_at = clock_timestamp() - interval '30 days' WHERE id IN ('18000000-0000-0000-0000-000000000005', '18000000-0000-0000-0000-000000000008');
UPDATE public.faculty_invitations SET created_at = clock_timestamp() - interval '30 days' WHERE user_id = '18000000-0000-0000-0000-000000000005';

SET LOCAL ROLE service_role;
-- Only orphan2a (18000000-...0008) should be discovered, NOT pending faculty 0005 or bootstrap 0001
SELECT is(public.discover_orphaned_auth_users(10, 50), 1, 'discover_orphaned_auth_users enqueues genuine orphan and skips active faculty invitation');
SELECT is(public.discover_orphaned_auth_users(10, 50), 0, 'Repeated discover_orphaned_auth_users is idempotent');

-- Canonical orphan enqueue: matching canonical call returns existing task id; mismatched roll_id raises error
SELECT set_config(
  'test.canon_task_id',
  public.enqueue_auth_reconciliation(NULL, '18000000-0000-0000-0000-000000000008', NULL, NULL, 'orphan_auth_cleanup', NULL)::text,
  true
);
RESET ROLE;
SELECT is(
  current_setting('test.canon_task_id')::uuid,
  (SELECT id FROM public.auth_reconciliation_queue WHERE user_id = '18000000-0000-0000-0000-000000000008' AND kind = 'orphan_auth_cleanup'),
  'Canonical orphan_auth_cleanup enqueue returns existing task id'
);
SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$SELECT public.enqueue_auth_reconciliation(NULL, '18000000-0000-0000-0000-000000000008', '78000000-0000-0000-0000-000000000001', NULL, 'orphan_auth_cleanup', NULL)$$,
  '22023', NULL, 'orphan_auth_cleanup rejects non-NULL roll_id'
);

-- Claim orphan cleanup -> creates durable fence -> complete -> clears fence
RESET ROLE;
UPDATE public.auth_reconciliation_queue
SET created_at = clock_timestamp() - interval '5 minutes'
WHERE user_id = '18000000-0000-0000-0000-000000000008';

SET LOCAL ROLE service_role;
SELECT set_config(
  'test.orphan_lease',
  (SELECT lease_token::text FROM public.process_auth_reconciliation_step('claim', NULL, NULL, 10, 120, 60, NULL) WHERE user_id = '18000000-0000-0000-0000-000000000008'),
  true
);
SELECT ok(current_setting('test.orphan_lease', true) IS NOT NULL, 'process_auth_reconciliation_step claims orphan_auth_cleanup with lease_token');

RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.auth_cleanup_fences WHERE user_id = '18000000-0000-0000-0000-000000000008'), 1, 'Claiming orphan_auth_cleanup creates durable auth_cleanup_fences row');

-- ON DELETE RESTRICT protects active fence from queue deletion
SELECT throws_ok(
  $$DELETE FROM public.auth_reconciliation_queue WHERE user_id = '18000000-0000-0000-0000-000000000008'$$,
  '23503', NULL, 'ON DELETE RESTRICT blocks deleting fenced reconciliation task'
);

-- Unsafe complete while Auth user still exists is rejected and retains fence
SELECT set_config(
  'test.orphan_task_id',
  (SELECT id::text FROM public.auth_reconciliation_queue WHERE user_id = '18000000-0000-0000-0000-000000000008' LIMIT 1),
  true
);
SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$SELECT * FROM public.process_auth_reconciliation_step(
    'complete',
    current_setting('test.orphan_task_id')::uuid,
    current_setting('test.orphan_lease')::uuid
  )$$,
  '42501', NULL, 'process_auth_reconciliation_step complete rejected while Auth user still exists'
);
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.auth_cleanup_fences WHERE user_id = '18000000-0000-0000-0000-000000000008'), 1, 'Rejected complete retains auth_cleanup_fences row');

-- Delete Auth user -> complete clears fence and resolves task
DELETE FROM auth.users WHERE id = '18000000-0000-0000-0000-000000000008';
SET LOCAL ROLE service_role;
SELECT is(
  (SELECT count(*)::int FROM public.process_auth_reconciliation_step(
    'complete',
    current_setting('test.orphan_task_id')::uuid,
    current_setting('test.orphan_lease')::uuid
  )),
  1,
  'process_auth_reconciliation_step complete resolves task after Auth user deletion'
);
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.auth_cleanup_fences WHERE user_id = '18000000-0000-0000-0000-000000000008'), 0, 'Complete removes auth_cleanup_fences row');

-- Test attach_auth_user_to_claim_intent + duplicate op conflict + dead_letter_expired + ops resolve
INSERT INTO public.allowed_roll_numbers (id, roll_number, section_id, academic_term_id, expected_email, status) VALUES
  ('78000000-0000-0000-0000-000000000005', '2A-105', '48000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-000000000001', 'stu105@college.edu', 'pending');
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('18000000-0000-0000-0000-000000000009', 'stu105@college.edu', now());

SET LOCAL ROLE service_role;
SELECT set_config('test.lock105', (SELECT claim_lock_token::text FROM public.reserve_roll_number_claim('2A-105', '38000000-0000-0000-0000-000000000001', 30)), true);
SELECT lives_ok(
  $$SELECT public.enqueue_auth_reconciliation('aaaaaaaa-0000-0000-0000-000000000001', NULL, '78000000-0000-0000-0000-000000000005', current_setting('test.lock105')::uuid, 'claim_reconcile', NULL)$$,
  'Write-ahead claim_reconcile intent enqueued with NULL user_id'
);
SELECT throws_ok(
  $$SELECT public.enqueue_auth_reconciliation('aaaaaaaa-0000-0000-0000-000000000001', NULL, '78000000-0000-0000-0000-000000000001', current_setting('test.lock105')::uuid, 'claim_reconcile', NULL)$$,
  '23505', NULL, 'Duplicate operation_id with mismatched roll_id rejected'
);
SELECT lives_ok(
  $$SELECT public.attach_auth_user_to_claim_intent('aaaaaaaa-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000009')$$,
  'attach_auth_user_to_claim_intent binds user_id to pending intent'
);
SELECT throws_ok(
  $$SELECT public.attach_auth_user_to_claim_intent('aaaaaaaa-0000-0000-0000-000000000001', '18000000-0000-0000-0000-000000000006')$$,
  '23505', NULL, 'attach_auth_user_to_claim_intent rejects rebinding different user_id'
);

-- Simulate dead_letter_expired + postgres-only resolve_dead_letter_reconciliation
RESET ROLE;
INSERT INTO public.auth_reconciliation_queue (id, operation_id, user_id, kind, status, attempts, max_attempts, lease_token, locked_until)
VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', '18000000-0000-0000-0000-000000000009', 'orphan_auth_cleanup', 'processing', 5, 5, gen_random_uuid(), clock_timestamp() - interval '1 minute');
INSERT INTO public.auth_cleanup_fences (user_id, task_id) VALUES ('18000000-0000-0000-0000-000000000009', 'bbbbbbbb-0000-0000-0000-000000000001');

SET LOCAL ROLE service_role;
SELECT public.process_auth_reconciliation_step('dead_letter_expired');
RESET ROLE;
SELECT ok(
  (SELECT status = 'dead_letter' FROM public.auth_reconciliation_queue WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001')
  AND EXISTS (SELECT 1 FROM public.auth_cleanup_fences WHERE user_id = '18000000-0000-0000-0000-000000000009'),
  'dead_letter_expired transitions max_attempts task to dead_letter while retaining fence'
);
SELECT throws_ok(
  $$SELECT public.resolve_dead_letter_reconciliation('bbbbbbbb-0000-0000-0000-000000000001', 'ops_deleted')$$,
  '42501', NULL, 'resolve_dead_letter_reconciliation rejected while Auth user still exists'
);
SELECT is((SELECT count(*)::int FROM public.auth_cleanup_fences WHERE user_id = '18000000-0000-0000-0000-000000000009'), 1, 'Rejected dead-letter resolution retains auth_cleanup_fences row');

DELETE FROM auth.users WHERE id = '18000000-0000-0000-0000-000000000009';
SELECT is(public.resolve_dead_letter_reconciliation('bbbbbbbb-0000-0000-0000-000000000001', 'Deleted via Ops Dashboard'), true, 'postgres resolve_dead_letter_reconciliation clears fence and resolves task after Auth deletion');
SELECT ok(
  (SELECT safe_error_code = 'deleted_via_ops_dashboard' FROM public.auth_reconciliation_queue WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001')
  AND EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE action = 'auth.dead_letter_resolved'
      AND entity_id = 'bbbbbbbb-0000-0000-0000-000000000001'
      AND after_json->>'resolution' = 'Deleted via Ops Dashboard'
  ),
  'resolve_dead_letter_reconciliation sanitizes safe_error_code while preserving original resolution note in audit_logs'
);

-- Fence ownership check: when another task owns auth_cleanup_fences, claiming a second task does NOT authorize Auth deletion
INSERT INTO public.auth_reconciliation_queue (id, operation_id, user_id, kind, status, attempts, max_attempts, lease_token, locked_until)
VALUES ('cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000002', '18000000-0000-0000-0000-000000000011', 'orphan_auth_cleanup', 'processing', 1, 5, gen_random_uuid(), clock_timestamp() + interval '5 minutes');
INSERT INTO public.auth_cleanup_fences (user_id, task_id)
VALUES ('18000000-0000-0000-0000-000000000011', 'cccccccc-0000-0000-0000-000000000001');
INSERT INTO public.auth_reconciliation_queue (id, operation_id, user_id, kind, status, created_at)
VALUES ('cccccccc-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000004', '18000000-0000-0000-0000-000000000011', 'orphan_auth_cleanup', 'pending', clock_timestamp() - interval '5 minutes');

SET LOCAL ROLE service_role;
SELECT is(
  (SELECT count(*)::int FROM public.process_auth_reconciliation_step('claim', NULL, NULL, 10, 120, 60, NULL)
   WHERE task_id = 'cccccccc-0000-0000-0000-000000000003' AND should_delete_auth_user = true),
  0,
  'Task not owning auth_cleanup_fences never authorizes Auth deletion'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;

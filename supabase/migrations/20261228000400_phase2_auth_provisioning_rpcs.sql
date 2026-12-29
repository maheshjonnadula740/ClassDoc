-- Phase 2A: Authentication, Provisioning, Rate Limiting & Durable Reconciliation RPCs
-- Do not run against hosted Supabase.

-- 1. Restricted Bootstrap Roles
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'classhub_bootstrap') THEN
    CREATE ROLE classhub_bootstrap NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'classhub_ops_admin') THEN
    CREATE ROLE classhub_ops_admin LOGIN NOINHERIT;
  END IF;
END
$$;

GRANT classhub_bootstrap TO classhub_ops_admin;
GRANT USAGE ON SCHEMA public TO classhub_bootstrap;

-- 2. Server-Only Support Tables (Zero client policies, ENABLE + FORCE RLS, REVOKE ALL)

-- Shared multi-instance sliding-window rate limiter
CREATE TABLE public.auth_rate_limits (
  bucket_key text PRIMARY KEY,
  window_seconds integer NOT NULL,
  max_attempts integer NOT NULL,
  prev_count integer NOT NULL DEFAULT 0,
  curr_count integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT auth_rate_limits_bucket_chk CHECK (pg_catalog.length(pg_catalog.btrim(bucket_key)) > 0),
  CONSTRAINT auth_rate_limits_window_chk CHECK (window_seconds BETWEEN 1 AND 86400),
  CONSTRAINT auth_rate_limits_max_chk CHECK (max_attempts BETWEEN 1 AND 1000),
  CONSTRAINT auth_rate_limits_counts_chk CHECK (prev_count >= 0 AND curr_count >= 0)
);

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_rate_limits FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_rate_limits FROM PUBLIC, anon, authenticated, service_role;

-- Durable Auth/DB reconciliation queue
CREATE TABLE public.auth_reconciliation_queue (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  operation_id uuid NOT NULL UNIQUE,
  user_id uuid,
  roll_id uuid REFERENCES public.allowed_roll_numbers(id) ON DELETE SET NULL,
  claim_lock_token uuid,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  lease_token uuid,
  locked_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  safe_error_code text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  resolved_at timestamptz,
  CONSTRAINT arq_kind_chk CHECK (kind IN ('orphan_auth_cleanup', 'claim_reconcile')),
  CONSTRAINT arq_status_chk CHECK (status IN ('pending', 'processing', 'resolved', 'dead_letter')),
  CONSTRAINT arq_user_kind_chk CHECK ((kind = 'orphan_auth_cleanup' AND user_id IS NOT NULL) OR kind = 'claim_reconcile'),
  CONSTRAINT arq_attempts_chk CHECK (attempts >= 0 AND attempts <= max_attempts),
  CONSTRAINT arq_max_attempts_chk CHECK (max_attempts BETWEEN 1 AND 20),
  CONSTRAINT arq_error_code_chk CHECK (safe_error_code IS NULL OR safe_error_code ~ '^[a-z0-9_.:-]{1,64}$')
);

CREATE INDEX idx_arq_status_next_attempt
  ON public.auth_reconciliation_queue (status, next_attempt_at, created_at);
CREATE INDEX idx_arq_user_id
  ON public.auth_reconciliation_queue (user_id);

ALTER TABLE public.auth_reconciliation_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_reconciliation_queue FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_reconciliation_queue FROM PUBLIC, anon, authenticated, service_role;

-- Persistent per-user_id cleanup fence (ON DELETE RESTRICT prevents accidental fence loss)
CREATE TABLE public.auth_cleanup_fences (
  user_id uuid PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES public.auth_reconciliation_queue(id) ON DELETE RESTRICT,
  authorized_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp()
);

ALTER TABLE public.auth_cleanup_fences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_cleanup_fences FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_cleanup_fences FROM PUBLIC, anon, authenticated, service_role;

-- Explicit faculty invitation lifecycle & expiry
CREATE TABLE public.faculty_invitations (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  faculty_profile_id uuid NOT NULL REFERENCES public.faculty_profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT faculty_invitations_status_chk CHECK (status IN ('pending', 'accepted', 'expired', 'cancelled')),
  CONSTRAINT faculty_invitations_state_chk CHECK (
    (status = 'accepted' AND accepted_at IS NOT NULL AND cancelled_at IS NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND accepted_at IS NULL)
    OR (status IN ('pending', 'expired') AND accepted_at IS NULL AND cancelled_at IS NULL)
  )
);

CREATE INDEX idx_faculty_invitations_status_expires
  ON public.faculty_invitations (status, expires_at);

ALTER TABLE public.faculty_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculty_invitations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.faculty_invitations FROM PUBLIC, anon, authenticated, service_role;

-- Approved institutional email domains for registration-code fallback when expected_email is NULL
CREATE TABLE public.approved_institutional_domains (
  domain text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT approved_institutional_domains_domain_chk CHECK (
    domain = pg_catalog.lower(pg_catalog.btrim(domain))
    AND domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
  )
);

ALTER TABLE public.approved_institutional_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approved_institutional_domains FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.approved_institutional_domains FROM PUBLIC, anon, authenticated, service_role;

-- 3. Deterministic Canonical Operation ID Helper (RFC 4122 UUIDv5 via SHA-1)
CREATE OR REPLACE FUNCTION public.canonical_orphan_cleanup_operation_id(p_user_id uuid)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
SET search_path = public, extensions, pg_temp
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.set_byte(
      pg_catalog.set_byte(
        pg_catalog.substring(raw_sha1, 1, 16),
        6,
        (pg_catalog.get_byte(raw_sha1, 6) & 15) | 80
      ),
      8,
      (pg_catalog.get_byte(raw_sha1, 8) & 63) | 128
    ),
    'hex'
  )::uuid
  FROM (
    SELECT digest(
      pg_catalog.decode('e7c8a4b21d3f4a9b8c2e5f6a7b8c9d0e', 'hex')
      || pg_catalog.convert_to('orphan_auth_cleanup:' || p_user_id::text, 'UTF8'),
      'sha1'
    ) AS raw_sha1
  ) sub;
$$;

ALTER FUNCTION public.canonical_orphan_cleanup_operation_id(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.canonical_orphan_cleanup_operation_id(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.canonical_orphan_cleanup_operation_id(uuid) TO service_role;

-- 4. Student Roll-Number Reservation, Extension, Release & Atomic Finalization

CREATE OR REPLACE FUNCTION public.reserve_roll_number_claim(
  p_roll_number text,
  p_academic_term_id uuid,
  p_ttl_seconds integer DEFAULT 30
)
RETURNS TABLE (
  roll_id uuid,
  claim_lock_token uuid,
  claim_lock_expires_at timestamptz,
  section_id uuid,
  academic_term_id uuid,
  expected_email text,
  expected_phone_e164 text,
  registration_code_hash text,
  code_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_roll text := pg_catalog.btrim(p_roll_number);
  v_now timestamptz := pg_catalog.clock_timestamp();
BEGIN
  IF v_roll IS NULL OR pg_catalog.length(v_roll) = 0 OR p_academic_term_id IS NULL THEN
    RETURN;
  END IF;
  IF p_ttl_seconds IS NULL OR p_ttl_seconds < 5 OR p_ttl_seconds > 60 THEN
    RAISE EXCEPTION 'p_ttl_seconds must be between 5 and 60' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  UPDATE public.allowed_roll_numbers arn
  SET
    status = 'claiming',
    claim_lock_token = pg_catalog.gen_random_uuid(),
    claim_lock_expires_at = v_now + pg_catalog.make_interval(secs => p_ttl_seconds)
  FROM public.sections s
  JOIN public.academic_terms t ON t.id = s.academic_term_id
  WHERE arn.section_id = s.id
    AND arn.academic_term_id = s.academic_term_id
    AND arn.roll_number = v_roll
    AND arn.academic_term_id = p_academic_term_id
    AND s.is_active = true
    AND t.is_active = true
    AND CURRENT_DATE <= t.ends_on
    AND (
      arn.status = 'pending'
      OR (arn.status = 'claiming' AND arn.claim_lock_expires_at < v_now)
    )
  RETURNING
    arn.id,
    arn.claim_lock_token,
    arn.claim_lock_expires_at,
    arn.section_id,
    arn.academic_term_id,
    arn.expected_email,
    arn.expected_phone_e164,
    arn.registration_code_hash,
    arn.code_expires_at;
END;
$$;

ALTER FUNCTION public.reserve_roll_number_claim(text, uuid, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reserve_roll_number_claim(text, uuid, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reserve_roll_number_claim(text, uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.extend_roll_number_claim_lock(
  p_roll_id uuid,
  p_claim_lock_token uuid,
  p_ttl_seconds integer DEFAULT 30
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
BEGIN
  IF p_roll_id IS NULL OR p_claim_lock_token IS NULL THEN
    RETURN false;
  END IF;
  IF p_ttl_seconds IS NULL OR p_ttl_seconds < 5 OR p_ttl_seconds > 60 THEN
    RAISE EXCEPTION 'p_ttl_seconds must be between 5 and 60' USING ERRCODE = '22023';
  END IF;

  UPDATE public.allowed_roll_numbers
  SET claim_lock_expires_at = v_now + pg_catalog.make_interval(secs => p_ttl_seconds)
  WHERE id = p_roll_id
    AND status = 'claiming'
    AND claim_lock_token = p_claim_lock_token
    AND claim_lock_expires_at >= v_now;

  RETURN FOUND;
END;
$$;

ALTER FUNCTION public.extend_roll_number_claim_lock(uuid, uuid, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.extend_roll_number_claim_lock(uuid, uuid, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.extend_roll_number_claim_lock(uuid, uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.release_roll_number_claim(
  p_roll_id uuid,
  p_claim_lock_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_roll_id IS NULL OR p_claim_lock_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.allowed_roll_numbers
  SET
    status = 'pending',
    claim_lock_token = NULL,
    claim_lock_expires_at = NULL
  WHERE id = p_roll_id
    AND status = 'claiming'
    AND claim_lock_token = p_claim_lock_token;

  RETURN FOUND;
END;
$$;

ALTER FUNCTION public.release_roll_number_claim(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.release_roll_number_claim(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.release_roll_number_claim(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_roll_number_claim(
  p_roll_id uuid,
  p_claim_lock_token uuid,
  p_user_id uuid,
  p_display_name text,
  p_verification_method text,
  p_expected_code_hash text DEFAULT NULL,
  p_roll_hmac text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_display text := pg_catalog.btrim(p_display_name);
  v_arn record;
  v_au record;
  v_student_id uuid;
BEGIN
  IF p_roll_id IS NULL OR p_claim_lock_token IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'roll_id, claim_lock_token, and user_id are required' USING ERRCODE = '22023';
  END IF;
  IF v_display IS NULL OR pg_catalog.length(v_display) = 0 THEN
    RAISE EXCEPTION 'display_name is required' USING ERRCODE = '22023';
  END IF;
  IF p_verification_method IS NULL OR p_verification_method NOT IN ('email_otp', 'registration_code') THEN
    RAISE EXCEPTION 'Invalid verification method' USING ERRCODE = '22023';
  END IF;
  IF p_roll_hmac IS NOT NULL AND p_roll_hmac !~ '^v[0-9]+:[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid roll_hmac format' USING ERRCODE = '22023';
  END IF;

  -- Global lock order: (1) per-user advisory lock -> (2) queue -> (3) allowed_roll_numbers
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || p_user_id::text));

  IF EXISTS (SELECT 1 FROM public.auth_cleanup_fences f WHERE f.user_id = p_user_id) THEN
    RAISE EXCEPTION 'Auth user cleanup already authorized; re-register with a new Auth identity' USING ERRCODE = '42501';
  END IF;

  UPDATE public.auth_reconciliation_queue
  SET
    status = 'resolved',
    resolved_at = v_now
  WHERE kind = 'claim_reconcile'
    AND status = 'pending'
    AND (
      (roll_id = p_roll_id AND claim_lock_token = p_claim_lock_token)
      OR user_id = p_user_id
    );

  SELECT
    arn.id,
    arn.roll_number,
    arn.section_id,
    arn.academic_term_id,
    arn.expected_email,
    arn.registration_code_hash,
    arn.code_expires_at,
    arn.status,
    arn.claim_lock_token,
    arn.claim_lock_expires_at,
    s.is_active AS section_active,
    t.is_active AS term_active,
    t.ends_on AS term_ends_on
  INTO v_arn
  FROM public.allowed_roll_numbers arn
  JOIN public.sections s ON s.id = arn.section_id AND s.academic_term_id = arn.academic_term_id
  JOIN public.academic_terms t ON t.id = arn.academic_term_id
  WHERE arn.id = p_roll_id
  FOR UPDATE OF arn;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Roll number entry not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_arn.status <> 'claiming'
     OR v_arn.claim_lock_token IS DISTINCT FROM p_claim_lock_token
     OR v_arn.claim_lock_expires_at < v_now THEN
    RAISE EXCEPTION 'Invalid or expired claim reservation' USING ERRCODE = 'P0001';
  END IF;

  IF NOT v_arn.section_active OR NOT v_arn.term_active OR CURRENT_DATE > v_arn.term_ends_on THEN
    RAISE EXCEPTION 'Section or academic term is no longer active' USING ERRCODE = 'P0001';
  END IF;

  SELECT au.id, au.email, au.email_confirmed_at
  INTO v_au
  FROM auth.users au
  WHERE au.id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auth user does not exist' USING ERRCODE = '23503';
  END IF;

  IF v_au.email_confirmed_at IS NULL OR v_au.email IS NULL THEN
    RAISE EXCEPTION 'Verified institutional email is required' USING ERRCODE = '42501';
  END IF;

  IF p_verification_method = 'email_otp' THEN
    IF v_arn.expected_email IS NULL OR pg_catalog.lower(v_au.email) <> pg_catalog.lower(v_arn.expected_email) THEN
      RAISE EXCEPTION 'Verified email does not match roster expected_email' USING ERRCODE = '42501';
    END IF;
  ELSIF p_verification_method = 'registration_code' THEN
    IF v_arn.registration_code_hash IS NULL
       OR (v_arn.code_expires_at IS NOT NULL AND v_arn.code_expires_at <= v_now)
       OR p_expected_code_hash IS NULL
       OR v_arn.registration_code_hash IS DISTINCT FROM p_expected_code_hash THEN
      RAISE EXCEPTION 'Invalid or expired registration code snapshot' USING ERRCODE = '42501';
    END IF;
    IF v_arn.expected_email IS NOT NULL THEN
      IF pg_catalog.lower(v_au.email) <> pg_catalog.lower(v_arn.expected_email) THEN
        RAISE EXCEPTION 'Verified email does not match roster expected_email' USING ERRCODE = '42501';
      END IF;
    ELSE
      IF v_au.email !~ '^[^@]+@[^@]+\.[^@]+$'
         OR NOT EXISTS (
           SELECT 1
           FROM public.approved_institutional_domains aid
           WHERE aid.domain = pg_catalog.split_part(pg_catalog.lower(v_au.email), '@', 2)
         ) THEN
        RAISE EXCEPTION 'Verified email domain is not an approved institutional domain' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid verification method' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user_id)
     OR EXISTS (SELECT 1 FROM public.students st WHERE st.profile_id = p_user_id OR st.roll_number = v_arn.roll_number)
     OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p_user_id) THEN
    RAISE EXCEPTION 'Account or roll number is already provisioned' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.profiles (id, display_name, status)
  VALUES (p_user_id, v_display, 'active');

  UPDATE public.allowed_roll_numbers
  SET
    status = 'claimed',
    claimed_by = p_user_id,
    claimed_at = v_now,
    claim_lock_token = NULL,
    claim_lock_expires_at = NULL,
    registration_code_hash = NULL
  WHERE id = p_roll_id
    AND status = 'claiming'
    AND claim_lock_token = p_claim_lock_token
    AND claim_lock_expires_at >= v_now;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Claim reservation lost during finalization' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.students (profile_id, roll_number, status)
  VALUES (p_user_id, v_arn.roll_number, 'active')
  RETURNING id INTO v_student_id;

  INSERT INTO public.student_section_enrollments (
    student_id, section_id, academic_term_id, starts_on, status, created_by
  )
  VALUES (
    v_student_id, v_arn.section_id, v_arn.academic_term_id, v_now, 'active', p_user_id
  );

  INSERT INTO public.user_roles (user_id, role, scope_section_id)
  VALUES (p_user_id, 'student', NULL);

  INSERT INTO public.audit_logs (
    actor_id, actor_type, action, entity_type, entity_id, section_id, after_json
  )
  VALUES (
    p_user_id,
    'user',
    'student.roll_claimed',
    'student',
    v_student_id::text,
    v_arn.section_id,
    pg_catalog.jsonb_build_object(
      'section_id', v_arn.section_id,
      'academic_term_id', v_arn.academic_term_id,
      'verification_method', p_verification_method,
      'roll_hmac', p_roll_hmac
    )
  );

  RETURN v_student_id;
END;
$$;

ALTER FUNCTION public.finalize_roll_number_claim(uuid, uuid, uuid, text, text, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.finalize_roll_number_claim(uuid, uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.finalize_roll_number_claim(uuid, uuid, uuid, text, text, text, text) TO service_role;

-- 5. Weighted Sliding-Window Rate Limiter & Safe Cleanup

CREATE OR REPLACE FUNCTION public.check_and_increment_auth_rate_limit(
  p_bucket_key text,
  p_max_attempts integer,
  p_window_seconds integer,
  p_lockout_seconds integer
)
RETURNS TABLE (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_key text := pg_catalog.btrim(p_bucket_key);
  v_row public.auth_rate_limits%ROWTYPE;
  v_elapsed double precision;
  v_weight double precision;
  v_effective integer;
BEGIN
  IF v_key IS NULL OR pg_catalog.length(v_key) = 0 THEN
    RAISE EXCEPTION 'p_bucket_key is required' USING ERRCODE = '22023';
  END IF;
  IF p_max_attempts IS NULL OR p_max_attempts < 1 OR p_max_attempts > 1000 THEN
    RAISE EXCEPTION 'p_max_attempts must be between 1 and 1000' USING ERRCODE = '22023';
  END IF;
  IF p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'p_window_seconds must be between 1 and 86400' USING ERRCODE = '22023';
  END IF;
  IF p_lockout_seconds IS NULL OR p_lockout_seconds < 1 OR p_lockout_seconds > 86400 THEN
    RAISE EXCEPTION 'p_lockout_seconds must be between 1 and 86400' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.auth_rate_limits (bucket_key, window_seconds, max_attempts, window_started_at, updated_at)
  VALUES (v_key, p_window_seconds, p_max_attempts, v_now, v_now)
  ON CONFLICT (bucket_key) DO NOTHING;

  SELECT *
  INTO v_row
  FROM public.auth_rate_limits arl
  WHERE arl.bucket_key = v_key
  FOR UPDATE;

  IF v_row.window_seconds <> p_window_seconds OR v_row.max_attempts <> p_max_attempts THEN
    RAISE EXCEPTION 'Rate-limit bucket configuration mismatch' USING ERRCODE = '22023';
  END IF;

  IF v_row.locked_until IS NOT NULL AND v_row.locked_until >= v_now THEN
    RETURN QUERY SELECT
      false,
      0,
      pg_catalog.ceil(pg_catalog.date_part('epoch', v_row.locked_until - v_now))::integer;
    RETURN;
  END IF;

  IF v_now >= v_row.window_started_at + pg_catalog.make_interval(secs => p_window_seconds * 2) THEN
    v_row.prev_count := 0;
    v_row.curr_count := 0;
    v_row.window_started_at := v_now;
  ELSIF v_now >= v_row.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) THEN
    v_row.prev_count := v_row.curr_count;
    v_row.curr_count := 0;
    v_row.window_started_at := v_row.window_started_at + pg_catalog.make_interval(secs => p_window_seconds);
  END IF;

  v_elapsed := GREATEST(0::double precision, pg_catalog.date_part('epoch', v_now - v_row.window_started_at));
  v_weight := GREATEST(0::double precision, 1.0 - (v_elapsed / p_window_seconds::double precision));
  v_effective := v_row.curr_count + pg_catalog.floor(v_row.prev_count * v_weight)::integer;

  IF (v_effective + 1) > p_max_attempts THEN
    UPDATE public.auth_rate_limits
    SET
      prev_count = v_row.prev_count,
      curr_count = v_row.curr_count,
      window_started_at = v_row.window_started_at,
      locked_until = v_now + pg_catalog.make_interval(secs => p_lockout_seconds),
      updated_at = v_now
    WHERE bucket_key = v_key;

    RETURN QUERY SELECT false, 0, p_lockout_seconds;
    RETURN;
  END IF;

  UPDATE public.auth_rate_limits
  SET
    prev_count = v_row.prev_count,
    curr_count = v_row.curr_count + 1,
    window_started_at = v_row.window_started_at,
    locked_until = NULL,
    updated_at = v_now
  WHERE bucket_key = v_key;

  RETURN QUERY SELECT true, GREATEST(0, p_max_attempts - (v_effective + 1)), 0;
END;
$$;

ALTER FUNCTION public.check_and_increment_auth_rate_limit(text, integer, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.check_and_increment_auth_rate_limit(text, integer, integer, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.check_and_increment_auth_rate_limit(text, integer, integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_expired_auth_rate_limits(p_retention_hours integer DEFAULT 24)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_deleted integer;
BEGIN
  IF p_retention_hours IS NULL OR p_retention_hours < 1 OR p_retention_hours > 720 THEN
    RAISE EXCEPTION 'p_retention_hours must be between 1 and 720' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.auth_rate_limits
  WHERE updated_at < v_now - pg_catalog.make_interval(hours => p_retention_hours)
    AND (locked_until IS NULL OR locked_until < v_now)
    AND v_now >= window_started_at + pg_catalog.make_interval(secs => window_seconds * 2);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

ALTER FUNCTION public.cleanup_expired_auth_rate_limits(integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cleanup_expired_auth_rate_limits(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_auth_rate_limits(integer) TO service_role;

-- 6. Faculty Provisioning & CR Admin Assignment

CREATE OR REPLACE FUNCTION public.provision_faculty_account(
  p_actor_id uuid,
  p_user_id uuid,
  p_display_name text,
  p_employee_code text,
  p_invite_ttl_hours integer DEFAULT 72,
  p_initial_status public.user_status DEFAULT 'pending'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_display text := pg_catalog.btrim(p_display_name);
  v_code text := pg_catalog.btrim(p_employee_code);
  v_fp_id uuid;
BEGIN
  IF p_actor_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'actor_id and user_id are required' USING ERRCODE = '22023';
  END IF;
  IF v_display IS NULL OR pg_catalog.length(v_display) = 0 OR v_code IS NULL OR pg_catalog.length(v_code) = 0 THEN
    RAISE EXCEPTION 'display_name and employee_code are required' USING ERRCODE = '22023';
  END IF;
  IF p_invite_ttl_hours IS NULL OR p_invite_ttl_hours < 1 OR p_invite_ttl_hours > 720 THEN
    RAISE EXCEPTION 'p_invite_ttl_hours must be between 1 and 720' USING ERRCODE = '22023';
  END IF;
  IF p_initial_status = 'disabled' THEN
    RAISE EXCEPTION 'Cannot provision faculty directly as disabled' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = p_actor_id
      AND p.status = 'active'
      AND ur.role = 'main_admin'
  ) THEN
    RAISE EXCEPTION 'Active Main Admin required' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || p_user_id::text));

  IF NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = p_user_id) THEN
    RAISE EXCEPTION 'Auth user does not exist' USING ERRCODE = '23503';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user_id)
     OR EXISTS (SELECT 1 FROM public.students s WHERE s.profile_id = p_user_id)
     OR EXISTS (SELECT 1 FROM public.faculty_profiles fp WHERE fp.profile_id = p_user_id)
     OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p_user_id) THEN
    RAISE EXCEPTION 'Target Auth user already has an account or role' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.profiles (id, display_name, status)
  VALUES (p_user_id, v_display, p_initial_status);

  INSERT INTO public.faculty_profiles (profile_id, employee_code, status)
  VALUES (p_user_id, v_code, p_initial_status)
  RETURNING id INTO v_fp_id;

  INSERT INTO public.user_roles (user_id, role, scope_section_id)
  VALUES (p_user_id, 'faculty', NULL);

  IF p_initial_status = 'pending' THEN
    INSERT INTO public.faculty_invitations (user_id, faculty_profile_id, status, expires_at)
    VALUES (p_user_id, v_fp_id, 'pending', v_now + pg_catalog.make_interval(hours => p_invite_ttl_hours));
  ELSE
    INSERT INTO public.faculty_invitations (user_id, faculty_profile_id, status, expires_at, accepted_at)
    VALUES (p_user_id, v_fp_id, 'accepted', v_now + pg_catalog.make_interval(hours => p_invite_ttl_hours), v_now);
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_type, action, entity_type, entity_id, after_json
  )
  VALUES (
    p_actor_id,
    'user',
    'faculty.provisioned',
    'faculty_profile',
    v_fp_id::text,
    pg_catalog.jsonb_build_object('initial_status', p_initial_status, 'employee_code', v_code)
  );

  RETURN v_fp_id;
END;
$$;

ALTER FUNCTION public.provision_faculty_account(uuid, uuid, text, text, integer, public.user_status) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.provision_faculty_account(uuid, uuid, text, text, integer, public.user_status) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.provision_faculty_account(uuid, uuid, text, text, integer, public.user_status) TO service_role;

CREATE OR REPLACE FUNCTION public.assign_cr_admin(
  p_actor_id uuid,
  p_target_user_id uuid,
  p_section_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role_id uuid;
BEGIN
  IF p_actor_id IS NULL OR p_target_user_id IS NULL OR p_section_id IS NULL THEN
    RAISE EXCEPTION 'actor_id, target_user_id, and section_id are required' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = p_actor_id
      AND p.status = 'active'
      AND ur.role = 'main_admin'
  ) THEN
    RAISE EXCEPTION 'Active Main Admin required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.students st ON st.profile_id = p.id
    JOIN public.student_section_enrollments sse ON sse.student_id = st.id
    JOIN public.academic_terms t ON t.id = sse.academic_term_id
    WHERE p.id = p_target_user_id
      AND p.status = 'active'
      AND st.status = 'active'
      AND sse.section_id = p_section_id
      AND sse.status = 'active'
      AND t.is_active = true
  ) THEN
    RAISE EXCEPTION 'Target user must be an active student enrolled in the requested section' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.user_roles (user_id, role, scope_section_id)
  VALUES (p_target_user_id, 'cr_admin', p_section_id)
  RETURNING id INTO v_role_id;

  INSERT INTO public.audit_logs (
    actor_id, actor_type, action, entity_type, entity_id, section_id, after_json
  )
  VALUES (
    p_actor_id,
    'user',
    'cr_admin.assigned',
    'user_role',
    v_role_id::text,
    p_section_id,
    pg_catalog.jsonb_build_object('target_user_id', p_target_user_id, 'section_id', p_section_id)
  );

  RETURN v_role_id;
END;
$$;

ALTER FUNCTION public.assign_cr_admin(uuid, uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assign_cr_admin(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assign_cr_admin(uuid, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.accept_faculty_invitation(
  p_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_au record;
  v_inv public.faculty_invitations%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || p_user_id::text));

  SELECT au.id, au.email_confirmed_at
  INTO v_au
  FROM auth.users au
  WHERE au.id = p_user_id;

  IF NOT FOUND OR v_au.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verified Auth email is required to accept faculty invitation' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_inv
  FROM public.faculty_invitations fi
  WHERE fi.user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Faculty invitation not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Faculty invitation is not pending' USING ERRCODE = '42501';
  END IF;

  IF v_inv.expires_at < v_now THEN
    RAISE EXCEPTION 'Faculty invitation has expired' USING ERRCODE = '42501';
  END IF;

  UPDATE public.faculty_invitations
  SET
    status = 'accepted',
    accepted_at = v_now
  WHERE id = v_inv.id;

  UPDATE public.profiles
  SET status = 'active'
  WHERE id = p_user_id
    AND status = 'pending';

  UPDATE public.faculty_profiles
  SET status = 'active'
  WHERE id = v_inv.faculty_profile_id
    AND status = 'pending';

  INSERT INTO public.audit_logs (
    actor_id, actor_type, action, entity_type, entity_id, after_json
  )
  VALUES (
    p_user_id,
    'user',
    'faculty.invitation_accepted',
    'faculty_profile',
    v_inv.faculty_profile_id::text,
    pg_catalog.jsonb_build_object(
      'invitation_id', v_inv.id,
      'faculty_profile_id', v_inv.faculty_profile_id
    )
  );

  RETURN v_inv.faculty_profile_id;
END;
$$;

ALTER FUNCTION public.accept_faculty_invitation(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.accept_faculty_invitation(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.accept_faculty_invitation(uuid) TO service_role;

-- 7. Write-Ahead Intents, Durable Reconciliation, Fence & Orphan Discovery

CREATE OR REPLACE FUNCTION public.enqueue_auth_reconciliation(
  p_operation_id uuid,
  p_user_id uuid,
  p_roll_id uuid,
  p_claim_lock_token uuid,
  p_kind text,
  p_safe_error_code text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_op_id uuid := p_operation_id;
  v_roll_id uuid := p_roll_id;
  v_lock_token uuid := p_claim_lock_token;
  v_existing public.auth_reconciliation_queue%ROWTYPE;
  v_new_id uuid;
BEGIN
  IF p_kind NOT IN ('orphan_auth_cleanup', 'claim_reconcile') THEN
    RAISE EXCEPTION 'Invalid reconciliation kind' USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'orphan_auth_cleanup' THEN
    IF p_user_id IS NULL THEN
      RAISE EXCEPTION 'orphan_auth_cleanup requires non-NULL user_id' USING ERRCODE = '22023';
    END IF;
    IF p_roll_id IS NOT NULL OR p_claim_lock_token IS NOT NULL THEN
      RAISE EXCEPTION 'orphan_auth_cleanup requires NULL roll_id and claim_lock_token' USING ERRCODE = '22023';
    END IF;
    v_op_id := public.canonical_orphan_cleanup_operation_id(p_user_id);
    IF p_operation_id IS NOT NULL AND p_operation_id <> v_op_id THEN
      RAISE EXCEPTION 'orphan_auth_cleanup operation_id must match canonical derived ID' USING ERRCODE = '23505';
    END IF;
    v_roll_id := NULL;
    v_lock_token := NULL;
  ELSE
    IF v_op_id IS NULL THEN
      RAISE EXCEPTION 'claim_reconcile requires operation_id' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_user_id IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || p_user_id::text));
  END IF;

  INSERT INTO public.auth_reconciliation_queue (
    operation_id, user_id, roll_id, claim_lock_token, kind, safe_error_code
  )
  VALUES (
    v_op_id, p_user_id, v_roll_id, v_lock_token, p_kind, p_safe_error_code
  )
  ON CONFLICT (operation_id) DO NOTHING
  RETURNING id INTO v_new_id;

  IF v_new_id IS NOT NULL THEN
    RETURN v_new_id;
  END IF;

  SELECT *
  INTO v_existing
  FROM public.auth_reconciliation_queue arq
  WHERE arq.operation_id = v_op_id
  FOR UPDATE;

  IF v_existing.user_id IS DISTINCT FROM p_user_id
     OR v_existing.roll_id IS DISTINCT FROM v_roll_id
     OR v_existing.claim_lock_token IS DISTINCT FROM v_lock_token
     OR v_existing.kind IS DISTINCT FROM p_kind THEN
    RAISE EXCEPTION 'Reconciliation operation_id conflict: immutable fields mismatch' USING ERRCODE = '23505';
  END IF;

  RETURN v_existing.id;
END;
$$;

ALTER FUNCTION public.enqueue_auth_reconciliation(uuid, uuid, uuid, uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enqueue_auth_reconciliation(uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_auth_reconciliation(uuid, uuid, uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.attach_auth_user_to_claim_intent(
  p_operation_id uuid,
  p_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_intent public.auth_reconciliation_queue%ROWTYPE;
BEGIN
  IF p_operation_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'operation_id and user_id are required' USING ERRCODE = '22023';
  END IF;

  -- Consistent lock order: per-user advisory lock first, then queue row, then allowed_roll_numbers
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || p_user_id::text));

  SELECT *
  INTO v_intent
  FROM public.auth_reconciliation_queue arq
  WHERE arq.operation_id = p_operation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'claim_reconcile intent not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_intent.kind <> 'claim_reconcile' OR v_intent.status <> 'pending' THEN
    RAISE EXCEPTION 'Intent is not an attachable pending claim_reconcile' USING ERRCODE = '42501';
  END IF;

  IF v_intent.user_id IS NOT NULL THEN
    IF v_intent.user_id = p_user_id THEN
      RETURN v_intent.id;
    END IF;
    RAISE EXCEPTION 'claim_reconcile user_id is immutable' USING ERRCODE = '23505';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user_id)
     OR EXISTS (SELECT 1 FROM public.auth_cleanup_fences f WHERE f.user_id = p_user_id)
     OR EXISTS (
       SELECT 1 FROM public.auth_reconciliation_queue q
       WHERE q.user_id = p_user_id
         AND q.operation_id <> p_operation_id
         AND q.status IN ('pending', 'processing')
     ) THEN
    RAISE EXCEPTION 'Auth user already bound to another active or provisioned operation' USING ERRCODE = '23505';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = p_user_id) THEN
    RAISE EXCEPTION 'Auth user does not exist' USING ERRCODE = '23503';
  END IF;

  IF v_intent.roll_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.allowed_roll_numbers arn
    WHERE arn.id = v_intent.roll_id
      AND arn.status = 'claiming'
      AND arn.claim_lock_token = v_intent.claim_lock_token
      AND arn.claim_lock_expires_at >= v_now
  ) THEN
    RAISE EXCEPTION 'Associated roll reservation is missing or expired' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.auth_reconciliation_queue
  SET user_id = p_user_id
  WHERE id = v_intent.id;

  RETURN v_intent.id;
END;
$$;

ALTER FUNCTION public.attach_auth_user_to_claim_intent(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.attach_auth_user_to_claim_intent(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.attach_auth_user_to_claim_intent(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.process_auth_reconciliation_step(
  p_action text,
  p_task_id uuid DEFAULT NULL,
  p_lease_token uuid DEFAULT NULL,
  p_limit integer DEFAULT 10,
  p_lease_seconds integer DEFAULT 120,
  p_retry_delay_seconds integer DEFAULT 60,
  p_safe_error_code text DEFAULT NULL
)
RETURNS TABLE (
  task_id uuid,
  operation_id uuid,
  user_id uuid,
  roll_id uuid,
  lease_token uuid,
  should_delete_auth_user boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_cand record;
  v_task public.auth_reconciliation_queue%ROWTYPE;
  v_arn record;
  v_new_lease uuid;
  v_cleanup_op_id uuid;
  v_fence_task_id uuid;
BEGIN
  IF p_action NOT IN ('claim', 'complete', 'fail', 'dead_letter_expired') THEN
    RAISE EXCEPTION 'Invalid reconciliation action' USING ERRCODE = '22023';
  END IF;

  IF p_action = 'dead_letter_expired' THEN
    UPDATE public.auth_reconciliation_queue
    SET
      status = 'dead_letter',
      lease_token = NULL,
      locked_until = NULL,
      safe_error_code = COALESCE(safe_error_code, 'lease_expired_max_attempts')
    WHERE status = 'processing'
      AND locked_until < v_now
      AND attempts >= max_attempts;
    RETURN;
  END IF;

  IF p_action = 'complete' THEN
    IF p_task_id IS NULL OR p_lease_token IS NULL THEN
      RETURN;
    END IF;

    SELECT arq.user_id
    INTO v_cand
    FROM public.auth_reconciliation_queue arq
    WHERE arq.id = p_task_id;

    IF FOUND AND v_cand.user_id IS NOT NULL THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || v_cand.user_id::text));
    END IF;

    SELECT *
    INTO v_task
    FROM public.auth_reconciliation_queue arq
    WHERE arq.id = p_task_id
      AND arq.status = 'processing'
      AND arq.lease_token = p_lease_token
      AND arq.locked_until >= v_now
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN;
    END IF;

    IF v_task.kind = 'orphan_auth_cleanup'
       AND v_task.user_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM auth.users au WHERE au.id = v_task.user_id) THEN
      RAISE EXCEPTION 'Cannot complete orphan_auth_cleanup while Auth user still exists' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.auth_cleanup_fences acf
    WHERE acf.user_id = v_task.user_id
      AND acf.task_id = v_task.id;

    UPDATE public.auth_reconciliation_queue
    SET
      status = 'resolved',
      lease_token = NULL,
      locked_until = NULL,
      resolved_at = v_now
    WHERE id = v_task.id;

    RETURN QUERY SELECT v_task.id, v_task.operation_id, v_task.user_id, v_task.roll_id, NULL::uuid, false;
    RETURN;
  END IF;

  IF p_action = 'fail' THEN
    IF p_task_id IS NULL OR p_lease_token IS NULL THEN
      RETURN;
    END IF;
    IF p_retry_delay_seconds IS NULL OR p_retry_delay_seconds < 0 OR p_retry_delay_seconds > 86400 THEN
      RAISE EXCEPTION 'p_retry_delay_seconds must be between 0 and 86400' USING ERRCODE = '22023';
    END IF;

    SELECT *
    INTO v_task
    FROM public.auth_reconciliation_queue arq
    WHERE arq.id = p_task_id
      AND arq.status = 'processing'
      AND arq.lease_token = p_lease_token
      AND arq.locked_until >= v_now
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN;
    END IF;

    IF v_task.attempts >= v_task.max_attempts THEN
      UPDATE public.auth_reconciliation_queue
      SET
        status = 'dead_letter',
        lease_token = NULL,
        locked_until = NULL,
        safe_error_code = p_safe_error_code
      WHERE id = v_task.id;
    ELSE
      UPDATE public.auth_reconciliation_queue
      SET
        status = 'pending',
        lease_token = NULL,
        locked_until = NULL,
        next_attempt_at = v_now + pg_catalog.make_interval(secs => p_retry_delay_seconds),
        safe_error_code = p_safe_error_code
      WHERE id = v_task.id;
    END IF;

    RETURN QUERY SELECT v_task.id, v_task.operation_id, v_task.user_id, v_task.roll_id, NULL::uuid, false;
    RETURN;
  END IF;

  -- p_action = 'claim'
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 100' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds < 10 OR p_lease_seconds > 600 THEN
    RAISE EXCEPTION 'p_lease_seconds must be between 10 and 600' USING ERRCODE = '22023';
  END IF;

  -- First transition any expired final-attempt processing tasks to dead_letter (fence stays intact)
  UPDATE public.auth_reconciliation_queue
  SET
    status = 'dead_letter',
    lease_token = NULL,
    locked_until = NULL,
    safe_error_code = COALESCE(safe_error_code, 'lease_expired_max_attempts')
  WHERE status = 'processing'
    AND locked_until < v_now
    AND attempts >= max_attempts;

  FOR v_cand IN
    SELECT arq.id, arq.user_id
    FROM public.auth_reconciliation_queue arq
    WHERE arq.created_at <= v_now - interval '2 minutes'
      AND arq.attempts < arq.max_attempts
      AND (
        (arq.status = 'pending' AND arq.next_attempt_at <= v_now)
        OR (arq.status = 'processing' AND arq.locked_until < v_now)
      )
    ORDER BY arq.created_at ASC, arq.id ASC
    LIMIT p_limit
  LOOP
    -- Consistent lock order: acquire per-user advisory lock BEFORE locking queue row
    IF v_cand.user_id IS NOT NULL THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || v_cand.user_id::text));
    END IF;

    SELECT *
    INTO v_task
    FROM public.auth_reconciliation_queue arq
    WHERE arq.id = v_cand.id
      AND arq.attempts < arq.max_attempts
      AND (
        (arq.status = 'pending' AND arq.next_attempt_at <= v_now)
        OR (arq.status = 'processing' AND arq.locked_until < v_now)
      )
    FOR UPDATE SKIP LOCKED;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    IF v_task.kind = 'claim_reconcile' THEN
      -- Check if reservation is still active; if so, skip for now
      IF v_task.roll_id IS NOT NULL THEN
        SELECT arn.id, arn.status, arn.claim_lock_token, arn.claim_lock_expires_at
        INTO v_arn
        FROM public.allowed_roll_numbers arn
        WHERE arn.id = v_task.roll_id
        FOR UPDATE;

        IF FOUND
           AND v_arn.status = 'claiming'
           AND v_arn.claim_lock_token = v_task.claim_lock_token
           AND v_arn.claim_lock_expires_at >= v_now THEN
          CONTINUE;
        END IF;

        IF FOUND
           AND v_arn.status = 'claiming'
           AND v_arn.claim_lock_token = v_task.claim_lock_token
           AND v_arn.claim_lock_expires_at < v_now THEN
          UPDATE public.allowed_roll_numbers
          SET status = 'pending', claim_lock_token = NULL, claim_lock_expires_at = NULL
          WHERE id = v_arn.id
            AND status = 'claiming'
            AND claim_lock_token = v_task.claim_lock_token;
        END IF;
      END IF;

      -- If user_id is attached and NOT finalized, enqueue canonical orphan_auth_cleanup via conflict-checked RPC
      IF v_task.user_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_task.user_id)
         AND NOT EXISTS (SELECT 1 FROM public.allowed_roll_numbers a WHERE a.claimed_by = v_task.user_id) THEN
        v_cleanup_op_id := public.canonical_orphan_cleanup_operation_id(v_task.user_id);
        PERFORM public.enqueue_auth_reconciliation(
          v_cleanup_op_id, v_task.user_id, NULL, NULL, 'orphan_auth_cleanup', v_task.safe_error_code
        );
      END IF;

      UPDATE public.auth_reconciliation_queue
      SET status = 'resolved', resolved_at = v_now
      WHERE id = v_task.id;

      RETURN QUERY SELECT v_task.id, v_task.operation_id, v_task.user_id, v_task.roll_id, NULL::uuid, false;
      CONTINUE;
    END IF;

    -- kind = 'orphan_auth_cleanup'
    IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_task.user_id)
       OR EXISTS (SELECT 1 FROM public.allowed_roll_numbers a WHERE a.claimed_by = v_task.user_id) THEN
      UPDATE public.auth_reconciliation_queue
      SET status = 'resolved', lease_token = NULL, locked_until = NULL, resolved_at = v_now
      WHERE id = v_task.id;

      RETURN QUERY SELECT v_task.id, v_task.operation_id, v_task.user_id, v_task.roll_id, NULL::uuid, false;
      CONTINUE;
    END IF;

    -- Check no active claiming lock is currently attached to this user's claim_reconcile intent
    IF EXISTS (
      SELECT 1
      FROM public.auth_reconciliation_queue cr
      JOIN public.allowed_roll_numbers arn ON arn.id = cr.roll_id
      WHERE cr.user_id = v_task.user_id
        AND cr.kind = 'claim_reconcile'
        AND cr.status = 'pending'
        AND arn.status = 'claiming'
        AND arn.claim_lock_token = cr.claim_lock_token
        AND arn.claim_lock_expires_at >= v_now
    ) THEN
      CONTINUE;
    END IF;

    v_new_lease := pg_catalog.gen_random_uuid();

    UPDATE public.auth_reconciliation_queue
    SET
      status = 'processing',
      attempts = attempts + 1,
      lease_token = v_new_lease,
      locked_until = v_now + pg_catalog.make_interval(secs => p_lease_seconds)
    WHERE id = v_task.id;

    -- Durable cleanup fence: once inserted, finalize_roll_number_claim cannot proceed for this user_id.
    -- Only the task that owns the fence row may authorize Auth user deletion.
    INSERT INTO public.auth_cleanup_fences (user_id, task_id, authorized_at)
    VALUES (v_task.user_id, v_task.id, v_now)
    ON CONFLICT ON CONSTRAINT auth_cleanup_fences_pkey DO NOTHING;

    SELECT f.task_id
    INTO v_fence_task_id
    FROM public.auth_cleanup_fences f
    WHERE f.user_id = v_task.user_id
    FOR UPDATE;

    IF v_fence_task_id IS DISTINCT FROM v_task.id THEN
      UPDATE public.auth_reconciliation_queue
      SET
        status = 'resolved',
        lease_token = NULL,
        locked_until = NULL,
        resolved_at = v_now,
        safe_error_code = 'fence_owned_by_other_task'
      WHERE id = v_task.id;

      RETURN QUERY SELECT v_task.id, v_task.operation_id, v_task.user_id, v_task.roll_id, NULL::uuid, false;
      CONTINUE;
    END IF;

    RETURN QUERY SELECT v_task.id, v_task.operation_id, v_task.user_id, v_task.roll_id, v_new_lease, true;
  END LOOP;
END;
$$;

ALTER FUNCTION public.process_auth_reconciliation_step(text, uuid, uuid, integer, integer, integer, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.process_auth_reconciliation_step(text, uuid, uuid, integer, integer, integer, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.process_auth_reconciliation_step(text, uuid, uuid, integer, integer, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.discover_orphaned_auth_users(
  p_grace_minutes integer DEFAULT 10,
  p_limit integer DEFAULT 50
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_au record;
  v_op_id uuid;
  v_enqueued integer := 0;
  v_inserted_id uuid;
BEGIN
  IF p_grace_minutes IS NULL OR p_grace_minutes < 2 OR p_grace_minutes > 1440 THEN
    RAISE EXCEPTION 'p_grace_minutes must be between 2 and 1440' USING ERRCODE = '22023';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 200 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 200' USING ERRCODE = '22023';
  END IF;

  -- Mark any expired pending faculty invitations so only genuinely expired ones become eligible
  UPDATE public.faculty_invitations
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at < v_now;

  FOR v_au IN
    SELECT au.id, au.raw_app_meta_data
    FROM auth.users au
    WHERE au.created_at <= v_now - pg_catalog.make_interval(mins => p_grace_minutes)
      AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = au.id)
      AND NOT EXISTS (SELECT 1 FROM public.allowed_roll_numbers arn WHERE arn.claimed_by = au.id)
      AND NOT EXISTS (SELECT 1 FROM public.auth_cleanup_fences f WHERE f.user_id = au.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.faculty_invitations fi
        WHERE fi.user_id = au.id AND fi.status = 'pending' AND fi.expires_at >= v_now
      )
      AND COALESCE(au.raw_app_meta_data->>'classhub_flow', '') NOT IN ('main_admin_bootstrap', 'faculty_invite')
    ORDER BY au.created_at ASC, au.id ASC
    LIMIT p_limit
  LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || v_au.id::text));

    -- Re-verify all exclusions under advisory lock
    IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_au.id)
       OR EXISTS (SELECT 1 FROM public.allowed_roll_numbers arn WHERE arn.claimed_by = v_au.id)
       OR EXISTS (SELECT 1 FROM public.auth_cleanup_fences f WHERE f.user_id = v_au.id)
       OR EXISTS (
         SELECT 1 FROM public.faculty_invitations fi
         WHERE fi.user_id = v_au.id AND fi.status = 'pending' AND fi.expires_at >= v_now
       )
       OR EXISTS (
         SELECT 1 FROM public.auth_reconciliation_queue q
         WHERE q.user_id = v_au.id AND q.kind = 'orphan_auth_cleanup' AND q.status IN ('pending', 'processing', 'dead_letter')
       )
       OR EXISTS (
         SELECT 1
         FROM public.auth_reconciliation_queue cr
         JOIN public.allowed_roll_numbers arn ON arn.id = cr.roll_id
         WHERE cr.kind = 'claim_reconcile'
           AND cr.status = 'pending'
           AND (
             cr.user_id = v_au.id
             OR cr.operation_id::text = COALESCE(v_au.raw_app_meta_data->>'classhub_op_id', '')
           )
           AND arn.status = 'claiming'
           AND arn.claim_lock_token = cr.claim_lock_token
           AND arn.claim_lock_expires_at >= v_now
       ) THEN
      CONTINUE;
    END IF;

    v_op_id := public.canonical_orphan_cleanup_operation_id(v_au.id);

    IF NOT EXISTS (SELECT 1 FROM public.auth_reconciliation_queue q WHERE q.operation_id = v_op_id) THEN
      v_inserted_id := public.enqueue_auth_reconciliation(
        v_op_id, v_au.id, NULL, NULL, 'orphan_auth_cleanup', 'orphan_discovered'
      );
      IF v_inserted_id IS NOT NULL THEN
        v_enqueued := v_enqueued + 1;
      END IF;
    ELSE
      PERFORM public.enqueue_auth_reconciliation(
        v_op_id, v_au.id, NULL, NULL, 'orphan_auth_cleanup', 'orphan_discovered'
      );
    END IF;
  END LOOP;

  RETURN v_enqueued;
END;
$$;

ALTER FUNCTION public.discover_orphaned_auth_users(integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.discover_orphaned_auth_users(integer, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_orphaned_auth_users(integer, integer) TO service_role;

-- 8. Restricted Main Admin Bootstrap & Ops Dead-Letter Recovery

CREATE OR REPLACE FUNCTION public.bootstrap_main_admin(
  p_user_id uuid,
  p_display_name text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_display text := pg_catalog.btrim(p_display_name);
  v_au record;
BEGIN
  IF p_user_id IS NULL OR v_display IS NULL OR pg_catalog.length(v_display) = 0 THEN
    RAISE EXCEPTION 'p_user_id and p_display_name are required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_bootstrap_main_admin'));

  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.role = 'main_admin')
     OR EXISTS (SELECT 1 FROM public.audit_logs al WHERE al.action = 'admin.bootstrapped') THEN
    RAISE EXCEPTION 'Main Admin has already been bootstrapped' USING ERRCODE = '23505';
  END IF;

  SELECT au.id, au.email_confirmed_at
  INTO v_au
  FROM auth.users au
  WHERE au.id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auth user does not exist' USING ERRCODE = '23503';
  END IF;

  IF v_au.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Main Admin email must be confirmed before bootstrap' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user_id)
     OR EXISTS (SELECT 1 FROM public.students s WHERE s.profile_id = p_user_id)
     OR EXISTS (SELECT 1 FROM public.faculty_profiles fp WHERE fp.profile_id = p_user_id) THEN
    RAISE EXCEPTION 'Conflicting existing profile for Main Admin bootstrap' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.profiles (id, display_name, status)
  VALUES (p_user_id, v_display, 'active');

  INSERT INTO public.user_roles (user_id, role, scope_section_id)
  VALUES (p_user_id, 'main_admin', NULL);

  INSERT INTO public.audit_logs (
    actor_id, actor_type, action, entity_type, entity_id, after_json
  )
  VALUES (
    NULL,
    'system',
    'admin.bootstrapped',
    'profile',
    p_user_id::text,
    pg_catalog.jsonb_build_object('role', 'main_admin')
  );

  RETURN p_user_id;
END;
$$;

ALTER FUNCTION public.bootstrap_main_admin(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.bootstrap_main_admin(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bootstrap_main_admin(uuid, text) TO classhub_bootstrap;

CREATE OR REPLACE FUNCTION public.resolve_dead_letter_reconciliation(
  p_task_id uuid,
  p_resolution_note text DEFAULT 'auth_user_deleted'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_task_user_id uuid;
  v_task public.auth_reconciliation_queue%ROWTYPE;
  v_sanitized_note text;
BEGIN
  IF p_task_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT arq.user_id
  INTO v_task_user_id
  FROM public.auth_reconciliation_queue arq
  WHERE arq.id = p_task_id;

  IF FOUND AND v_task_user_id IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('classhub_auth_user:' || v_task_user_id::text));
  END IF;

  SELECT *
  INTO v_task
  FROM public.auth_reconciliation_queue arq
  WHERE arq.id = p_task_id
    AND arq.status = 'dead_letter'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_task.kind = 'orphan_auth_cleanup'
     AND v_task.user_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM auth.users au WHERE au.id = v_task.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_task.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.allowed_roll_numbers a WHERE a.claimed_by = v_task.user_id) THEN
    RAISE EXCEPTION 'Cannot resolve orphan_auth_cleanup dead-letter task while Auth user still exists' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.auth_cleanup_fences
  WHERE user_id = v_task.user_id
    AND task_id = v_task.id;

  v_sanitized_note := pg_catalog.btrim(
    pg_catalog.regexp_replace(
      pg_catalog.lower(COALESCE(p_resolution_note, '')),
      '[^a-z0-9_.:-]+',
      '_',
      'g'
    ),
    '_'
  );
  v_sanitized_note := pg_catalog.left(v_sanitized_note, 64);
  IF v_sanitized_note = '' THEN
    v_sanitized_note := 'resolved_by_ops';
  END IF;

  UPDATE public.auth_reconciliation_queue
  SET
    status = 'resolved',
    resolved_at = v_now,
    safe_error_code = v_sanitized_note
  WHERE id = v_task.id;

  INSERT INTO public.audit_logs (
    actor_id, actor_type, action, entity_type, entity_id, after_json
  )
  VALUES (
    NULL,
    'system',
    'auth.dead_letter_resolved',
    'auth_reconciliation_queue',
    v_task.id::text,
    pg_catalog.jsonb_build_object('user_id', v_task.user_id, 'resolution', p_resolution_note)
  );

  RETURN true;
END;
$$;

ALTER FUNCTION public.resolve_dead_letter_reconciliation(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resolve_dead_letter_reconciliation(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

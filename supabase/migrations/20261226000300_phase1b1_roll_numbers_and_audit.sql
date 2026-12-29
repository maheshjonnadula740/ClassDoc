-- Phase 1B-1: allowed_roll_numbers and audit_logs
-- Drafting only: do not apply or run against any database without review.

-- 1. Enums
CREATE TYPE public.roll_claim_status AS ENUM ('pending', 'claiming', 'claimed', 'revoked');
CREATE TYPE public.audit_actor_type AS ENUM ('user', 'system', 'anonymous');

-- 2. allowed_roll_numbers (server-only via service_role; zero browser/mobile client access)
CREATE TABLE public.allowed_roll_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  roll_number text NOT NULL,
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  expected_email text,
  expected_phone_e164 text,
  registration_code_hash text,
  code_expires_at timestamptz,
  claim_lock_token uuid,
  claim_lock_expires_at timestamptz,
  claimed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  claimed_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status public.roll_claim_status NOT NULL DEFAULT 'pending',
  import_batch_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_allowed_roll_section_term
    FOREIGN KEY (section_id, academic_term_id)
    REFERENCES public.sections(id, academic_term_id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_allowed_roll_number_term UNIQUE (roll_number, academic_term_id),
  CONSTRAINT allowed_roll_verification_factor_chk CHECK (
    (expected_email IS NOT NULL)
    OR (expected_phone_e164 IS NOT NULL)
    OR (registration_code_hash IS NOT NULL)
  ),
  CONSTRAINT allowed_roll_claiming_chk CHECK (
    (status = 'claiming' AND claim_lock_token IS NOT NULL AND claim_lock_expires_at IS NOT NULL)
    OR (status <> 'claiming' AND claim_lock_token IS NULL AND claim_lock_expires_at IS NULL)
  ),
  CONSTRAINT allowed_roll_claimed_history_chk CHECK (
    (status = 'claimed' AND claimed_by IS NOT NULL AND claimed_at IS NOT NULL)
    OR (status IN ('pending', 'claiming') AND claimed_by IS NULL AND claimed_at IS NULL)
    OR (
      status = 'revoked'
      AND (
        (claimed_by IS NULL AND claimed_at IS NULL)
        OR (claimed_by IS NOT NULL AND claimed_at IS NOT NULL)
      )
    )
  ),
  CONSTRAINT allowed_roll_revoked_chk CHECK (
    (status = 'revoked' AND revoked_at IS NOT NULL AND revoked_by IS NOT NULL)
    OR (status <> 'revoked' AND revoked_at IS NULL AND revoked_by IS NULL)
  )
);

CREATE INDEX idx_allowed_roll_section_term
  ON public.allowed_roll_numbers (section_id, academic_term_id);
CREATE INDEX idx_allowed_roll_status
  ON public.allowed_roll_numbers (status);
CREATE INDEX idx_allowed_roll_import_batch
  ON public.allowed_roll_numbers (import_batch_id);
CREATE INDEX idx_allowed_roll_claimed_by
  ON public.allowed_roll_numbers (claimed_by);

CREATE TRIGGER trg_allowed_roll_numbers_updated_at
  BEFORE UPDATE ON public.allowed_roll_numbers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Default-deny RLS immediately (zero client policies; server handlers verify getUser() + is_main_admin() first)
ALTER TABLE public.allowed_roll_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allowed_roll_numbers FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.allowed_roll_numbers FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE (
  status,
  expected_email,
  expected_phone_e164,
  registration_code_hash,
  code_expires_at,
  claim_lock_token,
  claim_lock_expires_at,
  claimed_by,
  claimed_at,
  revoked_at,
  revoked_by,
  import_batch_id
) ON public.allowed_roll_numbers TO service_role;

-- 3. audit_logs (append-only; service_role INSERT only; Main Admin authenticated SELECT via RLS)
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_type public.audit_actor_type NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  section_id uuid REFERENCES public.sections(id) ON DELETE RESTRICT,
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_logs_actor_chk CHECK (
    (actor_type = 'user' AND actor_id IS NOT NULL)
    OR (actor_type IN ('system', 'anonymous') AND actor_id IS NULL)
  ),
  -- Defense-in-depth: blocks listed top-level secret keys at the DB layer.
  -- Full per-entity safe-field allowlisting is enforced by trusted server helpers.
  CONSTRAINT audit_logs_before_json_no_secrets_chk CHECK (
    before_json IS NULL
    OR NOT (
      before_json ?| ARRAY[
        'registration_code_hash',
        'expected_email',
        'expected_phone_e164',
        'claim_lock_token',
        'password',
        'otp',
        'token',
        'secret'
      ]
    )
  ),
  CONSTRAINT audit_logs_after_json_no_secrets_chk CHECK (
    after_json IS NULL
    OR NOT (
      after_json ?| ARRAY[
        'registration_code_hash',
        'expected_email',
        'expected_phone_e164',
        'claim_lock_token',
        'password',
        'otp',
        'token',
        'secret'
      ]
    )
  )
);

CREATE INDEX idx_audit_logs_section_created
  ON public.audit_logs (section_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor_created
  ON public.audit_logs (actor_id, created_at DESC);
CREATE INDEX idx_audit_logs_entity
  ON public.audit_logs (entity_type, entity_id);

CREATE OR REPLACE FUNCTION public.prevent_audit_logs_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_audit_logs_mutation() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_logs_mutation();

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.audit_logs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT INSERT ON public.audit_logs TO service_role;

CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_main_admin());

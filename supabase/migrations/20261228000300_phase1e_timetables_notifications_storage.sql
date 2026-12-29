-- Phase 1E: Timetables, Notifications, Outbox, Device Tokens & 4 Private Storage Buckets
-- Preserves PostgreSQL 17 compatibility and all Phase 1A-1D migrations.
-- Apply only against local Supabase stack during Phase 1E validation.

-- 1. New Enums
CREATE TYPE public.timetable_version_status AS ENUM (
  'draft',
  'submitted_for_review',
  'approved',
  'changes_requested',
  'published',
  'archived'
);

CREATE TYPE public.timetable_request_status AS ENUM (
  'requested',
  'in_progress',
  'submitted_for_review',
  'approved',
  'changes_requested',
  'cancelled'
);

CREATE TYPE public.outbox_status AS ENUM (
  'pending',
  'processing',
  'sent',
  'failed',
  'dead_letter'
);

CREATE TYPE public.device_platform AS ENUM ('android', 'web');

-- 2. timetable_versions
CREATE TABLE public.timetable_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  status public.timetable_version_status NOT NULL DEFAULT 'draft',
  approved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_tv_section_term
    FOREIGN KEY (section_id, academic_term_id)
    REFERENCES public.sections(id, academic_term_id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_tv_id_section_term UNIQUE (id, section_id, academic_term_id),
  CONSTRAINT uq_tv_section_term_version UNIQUE (section_id, academic_term_id, version)
);

CREATE UNIQUE INDEX uq_tv_single_published
  ON public.timetable_versions (section_id, academic_term_id)
  WHERE status = 'published';

CREATE INDEX idx_tv_section_term_status
  ON public.timetable_versions (section_id, academic_term_id, status);

CREATE TRIGGER trg_timetable_versions_updated_at
  BEFORE UPDATE ON public.timetable_versions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_timetable_versions_actor
  BEFORE INSERT ON public.timetable_versions
  FOR EACH ROW EXECUTE FUNCTION public.set_created_or_uploaded_by();

ALTER TABLE public.timetable_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_versions FORCE ROW LEVEL SECURITY;

-- 3. timetable_entries
CREATE TABLE public.timetable_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  timetable_version_id uuid NOT NULL,
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  faculty_id uuid,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  room text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT te_times_chk CHECK (starts_at < ends_at),
  CONSTRAINT fk_te_version_section_term
    FOREIGN KEY (timetable_version_id, section_id, academic_term_id)
    REFERENCES public.timetable_versions(id, section_id, academic_term_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_te_subject_offering
    FOREIGN KEY (subject_id, section_id, academic_term_id)
    REFERENCES public.subject_offerings(subject_id, section_id, academic_term_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_te_faculty_assignment
    FOREIGN KEY (faculty_id, subject_id, section_id, academic_term_id)
    REFERENCES public.faculty_subject_assignments(faculty_id, subject_id, section_id, academic_term_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_te_version_day
  ON public.timetable_entries (timetable_version_id, day_of_week, starts_at);

CREATE TRIGGER trg_timetable_entries_updated_at
  BEFORE UPDATE ON public.timetable_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.timetable_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_entries FORCE ROW LEVEL SECURITY;

-- 4. timetable_files
CREATE TABLE public.timetable_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  timetable_version_id uuid NOT NULL REFERENCES public.timetable_versions(id) ON DELETE CASCADE,
  file_path text NOT NULL,
  file_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_timetable_files_file_path UNIQUE (file_path),
  CONSTRAINT chk_timetable_files_no_traversal CHECK (file_path !~ '(^|/)\.\.(/|$)')
);

CREATE INDEX idx_tf_version ON public.timetable_files (timetable_version_id);

CREATE TRIGGER trg_timetable_files_updated_at
  BEFORE UPDATE ON public.timetable_files
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.timetable_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_files FORCE ROW LEVEL SECURITY;

-- 5. timetable_requests
CREATE TABLE public.timetable_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_faculty_id uuid NOT NULL REFERENCES public.faculty_profiles(id) ON DELETE RESTRICT,
  resulting_version_id uuid UNIQUE,
  instructions text,
  due_at timestamptz,
  status public.timetable_request_status NOT NULL DEFAULT 'requested',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_tr_section_term
    FOREIGN KEY (section_id, academic_term_id)
    REFERENCES public.sections(id, academic_term_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_tr_resulting_version
    FOREIGN KEY (resulting_version_id, section_id, academic_term_id)
    REFERENCES public.timetable_versions(id, section_id, academic_term_id)
    ON DELETE SET NULL (resulting_version_id)
);

CREATE INDEX idx_tr_section_term ON public.timetable_requests (section_id, academic_term_id);
CREATE INDEX idx_tr_assigned_faculty ON public.timetable_requests (assigned_faculty_id);

CREATE TRIGGER trg_timetable_requests_updated_at
  BEFORE UPDATE ON public.timetable_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.timetable_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_requests FORCE ROW LEVEL SECURITY;

-- 6. personal_timetable_entries (strictly student-owned; no Main Admin exception)
CREATE TABLE public.personal_timetable_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  title text NOT NULL,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  reminder_minutes integer CHECK (reminder_minutes IS NULL OR reminder_minutes >= 0),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pte_times_chk CHECK (starts_at < ends_at)
);

CREATE INDEX idx_pte_student_day
  ON public.personal_timetable_entries (student_id, day_of_week, starts_at);

CREATE TRIGGER trg_personal_timetable_entries_updated_at
  BEFORE UPDATE ON public.personal_timetable_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.personal_timetable_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_timetable_entries FORCE ROW LEVEL SECURITY;

-- 7. notifications
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  deep_link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_deep_link_chk CHECK (
    deep_link IS NULL
    OR (
      deep_link ~ '^/[a-zA-Z0-9/_-]+$'
      AND deep_link !~ '^//'
      AND deep_link !~ '\.\.'
    )
  )
);

CREATE INDEX idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;

-- 8. notification_outbox
CREATE TABLE public.notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  payload jsonb NOT NULL,
  status public.outbox_status NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  claim_token uuid,
  locked_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbox_payload_object_chk CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT outbox_attempts_chk CHECK (max_attempts >= 1 AND attempts >= 0 AND attempts <= max_attempts),
  CONSTRAINT outbox_claim_lease_chk CHECK (
    (status = 'processing' AND claim_token IS NOT NULL AND locked_until IS NOT NULL)
    OR (status <> 'processing' AND claim_token IS NULL AND locked_until IS NULL)
  )
);

CREATE INDEX idx_outbox_claimable
  ON public.notification_outbox (status, next_attempt_at, created_at)
  WHERE status IN ('pending', 'failed', 'processing');

CREATE TRIGGER trg_notification_outbox_updated_at
  BEFORE UPDATE ON public.notification_outbox
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox FORCE ROW LEVEL SECURITY;

-- 9. device_tokens
CREATE TABLE public.device_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  platform public.device_platform NOT NULL,
  push_token text NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_device_tokens_platform_token UNIQUE (platform, push_token)
);

CREATE INDEX idx_device_tokens_user ON public.device_tokens (user_id);

CREATE TRIGGER trg_device_tokens_updated_at
  BEFORE UPDATE ON public.device_tokens
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_tokens FORCE ROW LEVEL SECURITY;

-- 10. user_notification_preferences
CREATE TABLE public.user_notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  push_enabled boolean NOT NULL DEFAULT true,
  email_enabled boolean NOT NULL DEFAULT true,
  muted_types text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_user_notification_preferences_updated_at
  BEFORE UPDATE ON public.user_notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notification_preferences FORCE ROW LEVEL SECURITY;

-- 11. Helper functions (narrowly scoped, SECURITY DEFINER, OWNER postgres, fixed search_path)

CREATE OR REPLACE FUNCTION public.is_timetable_version_editable(p_version_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_version_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.timetable_versions tv
      WHERE tv.id = p_version_id
        AND tv.status IN ('draft', 'changes_requested')
        AND (
          public.is_main_admin()
          OR public.has_section_permission(tv.section_id, 'section.manage_timetable')
          OR (
            public.has_faculty_permission('faculty.manage_timetable')
            AND public.is_assigned_faculty_in_section(tv.section_id)
          )
        )
    );
$$;

ALTER FUNCTION public.is_timetable_version_editable(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_timetable_version_editable(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_timetable_version_editable(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_timetable_version_visible(p_version_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_version_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.timetable_versions tv
      WHERE tv.id = p_version_id
        AND (
          public.is_main_admin()
          OR public.is_cr_for_section(tv.section_id)
          OR public.is_assigned_faculty_in_section(tv.section_id)
          OR (tv.status = 'published' AND public.has_historical_enrollment(tv.section_id))
        )
    );
$$;

ALTER FUNCTION public.is_timetable_version_visible(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_timetable_version_visible(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_timetable_version_visible(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_timetable_request_faculty_eligible(
  p_faculty_id uuid,
  p_section_id uuid,
  p_term_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_faculty_id IS NOT NULL
    AND p_section_id IS NOT NULL
    AND p_term_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.faculty_profiles fp
      JOIN public.profiles p ON p.id = fp.profile_id
      JOIN public.faculty_subject_assignments fsa ON fsa.faculty_id = fp.id
      WHERE fp.id = p_faculty_id
        AND fp.status = 'active'
        AND p.status = 'active'
        AND fsa.section_id = p_section_id
        AND fsa.academic_term_id = p_term_id
    );
$$;

ALTER FUNCTION public.is_timetable_request_faculty_eligible(uuid, uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_timetable_request_faculty_eligible(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_timetable_request_faculty_eligible(uuid, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.register_device_token(
  p_platform public.device_platform,
  p_push_token text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active authenticated user required' USING ERRCODE = '42501';
  END IF;

  IF p_platform IS NULL OR p_push_token IS NULL OR length(trim(p_push_token)) = 0 THEN
    RAISE EXCEPTION 'Valid platform and push_token required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_tokens (user_id, platform, push_token, is_active, last_seen_at)
  VALUES (auth.uid(), p_platform, p_push_token, true, now())
  ON CONFLICT (platform, push_token)
  DO UPDATE SET
    user_id = auth.uid(),
    is_active = true,
    last_seen_at = now()
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

ALTER FUNCTION public.register_device_token(public.device_platform, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_device_token(public.device_platform, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_device_token(public.device_platform, text) TO authenticated;

-- DB-relationship Storage SELECT helpers
CREATE OR REPLACE FUNCTION public.can_read_learning_material_object(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_name IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.materials m
      JOIN public.material_section_targets mst ON mst.material_id = m.id
      WHERE m.file_path = p_name
        AND (
          public.is_main_admin()
          OR public.is_assigned_faculty(mst.subject_id, mst.section_id)
          OR (
            public.is_cr_for_section(mst.section_id)
            AND (m.status = 'published' OR public.has_section_permission(mst.section_id, 'section.manage_materials'))
          )
          OR (m.status = 'published' AND public.has_historical_enrollment(mst.section_id))
        )
    );
$$;

ALTER FUNCTION public.can_read_learning_material_object(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_read_learning_material_object(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_read_learning_material_object(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_assignment_submission_object(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_name IS NOT NULL
    AND p_name !~ '(^|/)\.\.(/|$)'
    AND EXISTS (
      SELECT 1
      FROM public.submission_answers sa
      JOIN public.submissions s ON s.id = sa.submission_id
      WHERE sa.file_path = p_name
        AND p_name LIKE (s.section_id::text || '/' || s.assignment_id::text || '/' || s.id::text || '/%')
        AND (
          public.is_main_admin()
          OR (s.student_id = public.current_student_id() AND public.is_active_user())
          OR public.is_assigned_faculty_for_assignment_section(s.assignment_id, s.section_id)
        )
    );
$$;

ALTER FUNCTION public.can_read_assignment_submission_object(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_read_assignment_submission_object(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_read_assignment_submission_object(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_official_timetable_object(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_name IS NOT NULL
    AND p_name !~ '(^|/)\.\.(/|$)'
    AND EXISTS (
      SELECT 1
      FROM public.timetable_files tf
      JOIN public.timetable_versions tv ON tv.id = tf.timetable_version_id
      WHERE tf.file_path = p_name
        AND p_name LIKE (tv.section_id::text || '/%')
        AND (
          public.is_main_admin()
          OR public.is_cr_for_section(tv.section_id)
          OR public.is_assigned_faculty_in_section(tv.section_id)
          OR (tv.status = 'published' AND public.has_historical_enrollment(tv.section_id))
        )
    );
$$;

ALTER FUNCTION public.can_read_official_timetable_object(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_read_official_timetable_object(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_read_official_timetable_object(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_profile_avatar_object(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_name IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.avatar_path = p_name
        AND (
          public.is_main_admin()
          OR (p.id = auth.uid() AND public.is_active_user())
        )
    );
$$;

ALTER FUNCTION public.can_read_profile_avatar_object(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_read_profile_avatar_object(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_read_profile_avatar_object(text) TO authenticated;

-- 12. Triggers for Timetable Workflows, Ownership, Consistency & Outbox

-- Private internal-only sync token table for request -> version status synchronization.
-- Zero grants and zero RLS policies ensure only SECURITY DEFINER triggers owned by postgres can access it.
CREATE TABLE public._internal_timetable_sync_tokens (
  version_id uuid PRIMARY KEY REFERENCES public.timetable_versions(id) ON DELETE CASCADE,
  expected_status public.timetable_version_status NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public._internal_timetable_sync_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public._internal_timetable_sync_tokens FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public._internal_timetable_sync_tokens FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enforce_timetable_version_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_admin boolean := (auth.uid() IS NULL OR public.is_main_admin());
  v_is_sync boolean := false;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    DELETE FROM public._internal_timetable_sync_tokens
    WHERE version_id = NEW.id
      AND expected_status = NEW.status;
    v_is_sync := FOUND;
  END IF;
  IF NEW.section_id <> OLD.section_id OR NEW.academic_term_id <> OLD.academic_term_id OR NEW.version <> OLD.version THEN
    RAISE EXCEPTION 'Immutable timetable_version fields cannot be modified' USING ERRCODE = '42501';
  END IF;

  -- Preserve existing approval/publication metadata unless transitioned below
  NEW.approved_by := OLD.approved_by;
  NEW.approved_at := OLD.approved_at;
  NEW.published_at := OLD.published_at;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('approved', 'published', 'archived') THEN
      RAISE EXCEPTION 'Approved, published, and archived timetable versions are immutable' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'submitted_for_review' THEN
    IF v_is_admin OR v_is_sync
      OR public.has_section_permission(OLD.section_id, 'section.manage_timetable')
      OR (public.has_faculty_permission('faculty.manage_timetable') AND public.is_assigned_faculty_in_section(OLD.section_id)) THEN
      RETURN NEW;
    END IF;
  ELSIF OLD.status = 'submitted_for_review' AND NEW.status = 'approved' THEN
    IF v_is_admin OR v_is_sync THEN
      NEW.approved_by := auth.uid();
      NEW.approved_at := now();
      RETURN NEW;
    END IF;
  ELSIF OLD.status = 'submitted_for_review' AND NEW.status = 'changes_requested' THEN
    IF v_is_admin OR v_is_sync THEN
      RETURN NEW;
    END IF;
  ELSIF OLD.status = 'changes_requested' AND NEW.status IN ('draft', 'submitted_for_review') THEN
    IF v_is_admin OR v_is_sync
      OR public.has_section_permission(OLD.section_id, 'section.manage_timetable')
      OR (public.has_faculty_permission('faculty.manage_timetable') AND public.is_assigned_faculty_in_section(OLD.section_id)) THEN
      RETURN NEW;
    END IF;
  ELSIF OLD.status = 'approved' AND NEW.status = 'published' THEN
    IF v_is_admin THEN
      NEW.published_at := now();
      RETURN NEW;
    END IF;
  ELSIF OLD.status = 'published' AND NEW.status = 'archived' THEN
    IF v_is_admin THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Invalid or unauthorized timetable_version status transition: % -> %', OLD.status, NEW.status USING ERRCODE = '42501';
END;
$$;

ALTER FUNCTION public.enforce_timetable_version_before_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_timetable_version_before_update() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_tv_before_update
  BEFORE UPDATE ON public.timetable_versions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_timetable_version_before_update();

CREATE OR REPLACE FUNCTION public.enforce_timetable_version_before_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'Only draft or changes_requested timetable versions may be deleted (current status: %)', OLD.status USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;

ALTER FUNCTION public.enforce_timetable_version_before_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_timetable_version_before_delete() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_tv_before_delete
  BEFORE DELETE ON public.timetable_versions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_timetable_version_before_delete();

CREATE OR REPLACE FUNCTION public.guard_timetable_child_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_version_id uuid;
  v_status public.timetable_version_status;
BEGIN
  v_version_id := COALESCE(NEW.timetable_version_id, OLD.timetable_version_id);

  SELECT tv.status INTO v_status
  FROM public.timetable_versions tv
  WHERE tv.id = v_version_id;

  -- When deleting a draft/changes_requested timetable_version, ON DELETE CASCADE
  -- deletes child rows after the parent row is removed (already checked by trg_tv_before_delete).
  IF TG_OP = 'DELETE' AND v_status IS NULL THEN
    RETURN OLD;
  END IF;

  IF v_status IS NULL OR v_status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'Timetable entries/files cannot be modified when version status is %', v_status USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_timetable_child_mutation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_timetable_child_mutation() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_te_guard_editable
  BEFORE INSERT OR UPDATE OR DELETE ON public.timetable_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_timetable_child_mutation();

CREATE TRIGGER trg_tf_guard_editable
  BEFORE INSERT OR UPDATE OR DELETE ON public.timetable_files
  FOR EACH ROW EXECUTE FUNCTION public.guard_timetable_child_mutation();

-- Enforce canonical section-scoped path ownership on timetable_files
CREATE OR REPLACE FUNCTION public.enforce_timetable_file_path()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_section_id uuid;
BEGIN
  SELECT tv.section_id INTO v_section_id
  FROM public.timetable_versions tv
  WHERE tv.id = NEW.timetable_version_id;

  IF v_section_id IS NULL THEN
    RAISE EXCEPTION 'Invalid timetable_version_id for timetable_files' USING ERRCODE = '23503';
  END IF;

  IF NEW.file_path IS NULL OR NEW.file_path !~ ('^' || v_section_id::text || '/[^/].*$') OR NEW.file_path ~ '(^|/)\.\.(/|$)' THEN
    RAISE EXCEPTION 'timetable_files.file_path must be scoped to owning section (%)' , v_section_id USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_timetable_file_path() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_timetable_file_path() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_tf_enforce_file_path
  BEFORE INSERT OR UPDATE ON public.timetable_files
  FOR EACH ROW EXECUTE FUNCTION public.enforce_timetable_file_path();

-- Prevent authenticated clients from manufacturing submission_answers.file_path references,
-- and enforce canonical <section_id>/<assignment_id>/<submission_id>/... scoping for server writes.
CREATE OR REPLACE FUNCTION public.guard_submission_answer_file_path()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_section_id uuid;
  v_assignment_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' AND NEW.file_path IS NOT NULL THEN
      RAISE EXCEPTION 'submission_answers.file_path is server-managed' USING ERRCODE = '42501';
    ELSIF TG_OP = 'UPDATE' AND NEW.file_path IS DISTINCT FROM OLD.file_path THEN
      RAISE EXCEPTION 'submission_answers.file_path is server-managed' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.file_path IS NOT NULL THEN
    SELECT s.section_id, s.assignment_id
    INTO v_section_id, v_assignment_id
    FROM public.submissions s
    WHERE s.id = NEW.submission_id;

    IF v_section_id IS NULL THEN
      RAISE EXCEPTION 'Invalid submission_id for submission_answers' USING ERRCODE = '23503';
    END IF;

    IF NEW.file_path !~ ('^' || v_section_id::text || '/' || v_assignment_id::text || '/' || NEW.submission_id::text || '/[^/].*$')
       OR NEW.file_path ~ '(^|/)\.\.(/|$)' THEN
      RAISE EXCEPTION 'submission_answers.file_path must be scoped to owning submission' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_submission_answer_file_path() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_submission_answer_file_path() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_sa_guard_file_path
  BEFORE INSERT OR UPDATE ON public.submission_answers
  FOR EACH ROW EXECUTE FUNCTION public.guard_submission_answer_file_path();

CREATE OR REPLACE FUNCTION public.stamp_timetable_request_actor_and_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND auth.uid() IS NOT NULL THEN
    NEW.requested_by := auth.uid();
  END IF;

  IF NOT public.is_timetable_request_faculty_eligible(NEW.assigned_faculty_id, NEW.section_id, NEW.academic_term_id) THEN
    RAISE EXCEPTION 'Assigned faculty is not active and assigned to the requested section and term' USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.stamp_timetable_request_actor_and_eligibility() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.stamp_timetable_request_actor_and_eligibility() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_tr_insert_eligibility
  BEFORE INSERT ON public.timetable_requests
  FOR EACH ROW EXECUTE FUNCTION public.stamp_timetable_request_actor_and_eligibility();

CREATE OR REPLACE FUNCTION public.enforce_timetable_request_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_admin boolean := (auth.uid() IS NULL OR public.is_main_admin());
  v_is_assigned boolean := (NEW.assigned_faculty_id = public.current_faculty_id() AND OLD.assigned_faculty_id = public.current_faculty_id());
BEGIN
  IF NEW.requested_by <> OLD.requested_by OR NEW.section_id <> OLD.section_id OR NEW.academic_term_id <> OLD.academic_term_id THEN
    RAISE EXCEPTION 'Immutable timetable_request fields cannot be modified' USING ERRCODE = '42501';
  END IF;

  IF NEW.assigned_faculty_id IS DISTINCT FROM OLD.assigned_faculty_id THEN
    IF NOT v_is_admin THEN
      RAISE EXCEPTION 'Only Main Admin may reassign timetable requests' USING ERRCODE = '42501';
    END IF;
    IF NOT public.is_timetable_request_faculty_eligible(NEW.assigned_faculty_id, NEW.section_id, NEW.academic_term_id) THEN
      RAISE EXCEPTION 'Assigned faculty is not active and assigned to the requested section and term' USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('approved', 'cancelled') THEN
      -- Allow ON DELETE SET NULL (resulting_version_id) when a cancelled request's
      -- draft or changes_requested version is deleted.
      IF OLD.status = 'cancelled'
         AND OLD.resulting_version_id IS NOT NULL
         AND NEW.resulting_version_id IS NULL
         AND NEW.assigned_faculty_id IS NOT DISTINCT FROM OLD.assigned_faculty_id
         AND NEW.instructions IS NOT DISTINCT FROM OLD.instructions
         AND NEW.due_at IS NOT DISTINCT FROM OLD.due_at
         AND NOT EXISTS (SELECT 1 FROM public.timetable_versions tv WHERE tv.id = OLD.resulting_version_id) THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Terminal timetable requests cannot be modified' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status IN ('approved', 'cancelled') THEN
    RAISE EXCEPTION 'Approved or cancelled timetable requests cannot be reopened' USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'requested' AND NEW.status = 'in_progress' THEN
    IF v_is_admin OR v_is_assigned THEN RETURN NEW; END IF;
  ELSIF OLD.status = 'in_progress' AND NEW.status = 'submitted_for_review' THEN
    IF NEW.resulting_version_id IS NULL THEN
      RAISE EXCEPTION 'resulting_version_id is required when submitting a timetable request for review' USING ERRCODE = '23514';
    END IF;
    IF v_is_admin OR v_is_assigned THEN RETURN NEW; END IF;
  ELSIF OLD.status = 'submitted_for_review' AND NEW.status IN ('approved', 'changes_requested') THEN
    IF v_is_admin THEN RETURN NEW; END IF;
  ELSIF OLD.status = 'changes_requested' AND NEW.status = 'in_progress' THEN
    IF v_is_admin OR v_is_assigned THEN RETURN NEW; END IF;
  ELSIF OLD.status = 'changes_requested' AND NEW.status = 'submitted_for_review' THEN
    IF NEW.resulting_version_id IS NULL THEN
      RAISE EXCEPTION 'resulting_version_id is required when submitting a timetable request for review' USING ERRCODE = '23514';
    END IF;
    IF v_is_admin OR v_is_assigned THEN RETURN NEW; END IF;
  ELSIF OLD.status IN ('requested', 'in_progress', 'submitted_for_review', 'changes_requested') AND NEW.status = 'cancelled' THEN
    IF v_is_admin THEN RETURN NEW; END IF;
  END IF;

  RAISE EXCEPTION 'Invalid or unauthorized timetable_request status transition: % -> %', OLD.status, NEW.status USING ERRCODE = '42501';
END;
$$;

ALTER FUNCTION public.enforce_timetable_request_before_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_timetable_request_before_update() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_tr_before_update
  BEFORE UPDATE ON public.timetable_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_timetable_request_before_update();

-- Unidirectional sync trigger (timetable_requests -> timetable_versions)
CREATE OR REPLACE FUNCTION public.sync_timetable_version_from_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cur_ver_status public.timetable_version_status;
  v_target_status public.timetable_version_status;
BEGIN
  IF NEW.resulting_version_id IS NULL OR pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  SELECT tv.status INTO v_cur_ver_status
  FROM public.timetable_versions tv
  WHERE tv.id = NEW.resulting_version_id;

  IF v_cur_ver_status IS NULL THEN
    RETURN NULL;
  END IF;

  IF NEW.status = 'submitted_for_review' AND v_cur_ver_status <> 'submitted_for_review' THEN
    v_target_status := 'submitted_for_review';
  ELSIF NEW.status = 'changes_requested' AND v_cur_ver_status <> 'changes_requested' THEN
    v_target_status := 'changes_requested';
  ELSIF NEW.status = 'approved' AND v_cur_ver_status <> 'approved' THEN
    v_target_status := 'approved';
  ELSIF NEW.status = 'cancelled' AND v_cur_ver_status = 'submitted_for_review' THEN
    v_target_status := 'changes_requested';
  END IF;

  IF v_target_status IS NOT NULL THEN
    INSERT INTO public._internal_timetable_sync_tokens (version_id, expected_status)
    VALUES (NEW.resulting_version_id, v_target_status)
    ON CONFLICT (version_id)
    DO UPDATE SET expected_status = EXCLUDED.expected_status, created_at = now();

    UPDATE public.timetable_versions
    SET status = v_target_status
    WHERE id = NEW.resulting_version_id;

    DELETE FROM public._internal_timetable_sync_tokens
    WHERE version_id = NEW.resulting_version_id;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.sync_timetable_version_from_request() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.sync_timetable_version_from_request() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_tr_sync_version_status
  AFTER UPDATE OF status ON public.timetable_requests
  FOR EACH ROW
  WHEN (NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION public.sync_timetable_version_from_request();

-- Deferred consistency constraint triggers (checked at COMMIT)
CREATE OR REPLACE FUNCTION public.check_timetable_request_version_consistency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req record;
  v_cur_req_status public.timetable_request_status;
  v_cur_ver_id uuid;
  v_cur_ver_status public.timetable_version_status;
BEGIN
  IF TG_TABLE_NAME = 'timetable_requests' THEN
    SELECT tr.status, tr.resulting_version_id INTO v_cur_req_status, v_cur_ver_id
    FROM public.timetable_requests tr
    WHERE tr.id = NEW.id;

    IF NOT FOUND OR v_cur_ver_id IS NULL THEN
      RETURN NULL;
    END IF;

    SELECT tv.status INTO v_cur_ver_status
    FROM public.timetable_versions tv
    WHERE tv.id = v_cur_ver_id;

    IF v_cur_ver_status IS NOT NULL THEN
      IF v_cur_req_status IN ('submitted_for_review', 'changes_requested')
        AND v_cur_ver_status::text <> v_cur_req_status::text THEN
        RAISE EXCEPTION 'timetable_requests.status (%) must match linked timetable_versions.status (%)', v_cur_req_status, v_cur_ver_status USING ERRCODE = 'P0001';
      END IF;
      IF v_cur_req_status = 'approved'
        AND v_cur_ver_status NOT IN ('approved', 'published', 'archived') THEN
        RAISE EXCEPTION 'Approved timetable_request (%) requires linked timetable_version in approved/published/archived (got %)', v_cur_req_status, v_cur_ver_status USING ERRCODE = 'P0001';
      END IF;
      IF v_cur_req_status = 'cancelled' AND v_cur_ver_status = 'submitted_for_review' THEN
        RAISE EXCEPTION 'Cancelled timetable_request cannot leave linked timetable_version in submitted_for_review' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'timetable_versions' THEN
    SELECT tv.status INTO v_cur_ver_status
    FROM public.timetable_versions tv
    WHERE tv.id = NEW.id;

    IF NOT FOUND THEN
      RETURN NULL;
    END IF;

    FOR v_req IN
      SELECT tr.status
      FROM public.timetable_requests tr
      WHERE tr.resulting_version_id = NEW.id
    LOOP
      IF v_req.status IN ('submitted_for_review', 'changes_requested')
        AND v_cur_ver_status::text <> v_req.status::text THEN
        RAISE EXCEPTION 'timetable_versions.status (%) must match linked timetable_requests.status (%)', v_cur_ver_status, v_req.status USING ERRCODE = 'P0001';
      END IF;
      IF v_req.status = 'approved'
        AND v_cur_ver_status NOT IN ('approved', 'published', 'archived') THEN
        RAISE EXCEPTION 'Approved timetable_request requires linked timetable_version in approved/published/archived (got %)', v_cur_ver_status USING ERRCODE = 'P0001';
      END IF;
      IF v_req.status = 'cancelled' AND v_cur_ver_status = 'submitted_for_review' THEN
        RAISE EXCEPTION 'Cancelled timetable_request cannot leave linked timetable_version in submitted_for_review' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.check_timetable_request_version_consistency() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.check_timetable_request_version_consistency() FROM PUBLIC, anon, authenticated, service_role;

CREATE CONSTRAINT TRIGGER trg_tr_version_consistency
  AFTER INSERT OR UPDATE ON public.timetable_requests
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_timetable_request_version_consistency();

CREATE CONSTRAINT TRIGGER trg_tv_request_consistency
  AFTER UPDATE OF status ON public.timetable_versions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_timetable_request_version_consistency();

-- Personal timetable strict student-only ownership trigger (no Main Admin exception)
CREATE OR REPLACE FUNCTION public.stamp_personal_timetable_student()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_student_id uuid;
BEGIN
  v_student_id := public.current_student_id();
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Only an active enrolled student may own personal timetable entries' USING ERRCODE = '42501';
  END IF;
  NEW.student_id := v_student_id;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.stamp_personal_timetable_student() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.stamp_personal_timetable_student() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_pte_owner
  BEFORE INSERT OR UPDATE ON public.personal_timetable_entries
  FOR EACH ROW EXECUTE FUNCTION public.stamp_personal_timetable_student();

-- Device token & notification preferences ownership trigger
CREATE OR REPLACE FUNCTION public.stamp_notification_user_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'device_tokens' THEN
    IF NEW.platform <> OLD.platform OR NEW.push_token <> OLD.push_token THEN
      RAISE EXCEPTION 'platform and push_token are immutable' USING ERRCODE = '42501';
    END IF;
    IF current_user = 'service_role' THEN
      IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'service_role cannot reassign device_tokens.user_id' USING ERRCODE = '42501';
      END IF;
      NEW.user_id := OLD.user_id;
      RETURN NEW;
    END IF;
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authenticated user required' USING ERRCODE = '42501';
  END IF;
  NEW.user_id := auth.uid();
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.stamp_notification_user_id() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.stamp_notification_user_id() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_dt_owner
  BEFORE INSERT OR UPDATE ON public.device_tokens
  FOR EACH ROW EXECUTE FUNCTION public.stamp_notification_user_id();

CREATE TRIGGER trg_unp_owner
  BEFORE INSERT OR UPDATE ON public.user_notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.stamp_notification_user_id();

-- Outbox state machine, lease ownership & crash recovery trigger
CREATE OR REPLACE FUNCTION public.enforce_outbox_before_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.idempotency_key <> OLD.idempotency_key OR NEW.event_type <> OLD.event_type THEN
    RAISE EXCEPTION 'Immutable outbox fields cannot be modified' USING ERRCODE = '42501';
  END IF;

  -- Claiming from pending or failed
  IF OLD.status IN ('pending', 'failed') AND NEW.status = 'processing' THEN
    IF OLD.attempts >= OLD.max_attempts THEN
      RAISE EXCEPTION 'Outbox job has reached max_attempts (%)' , OLD.max_attempts USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status = 'failed' AND OLD.next_attempt_at > clock_timestamp() THEN
      RAISE EXCEPTION 'Failed outbox job is not yet due for retry' USING ERRCODE = 'P0001';
    END IF;
    NEW.attempts := OLD.attempts + 1;
    NEW.claim_token := COALESCE(NEW.claim_token, gen_random_uuid());
    NEW.locked_until := COALESCE(NEW.locked_until, clock_timestamp() + interval '5 minutes');
    RETURN NEW;

  -- Expired lease reclaim OR lease renewal on processing
  ELSIF OLD.status = 'processing' AND NEW.status = 'processing' THEN
    IF OLD.locked_until < clock_timestamp() THEN
      -- Reclaiming expired lease requires rotating claim_token (e.g. via claim_notification_outbox_jobs).
      -- Renewal keeps claim_token unchanged; returning NULL skips the update so renew RPC returns false.
      IF NEW.claim_token IS NULL OR NEW.claim_token = OLD.claim_token THEN
        RETURN NULL;
      END IF;
      IF OLD.attempts >= OLD.max_attempts THEN
        RAISE EXCEPTION 'Expired processing job at max_attempts must transition to dead_letter' USING ERRCODE = 'P0001';
      END IF;
      NEW.attempts := OLD.attempts + 1;
      IF NEW.locked_until IS NOT DISTINCT FROM OLD.locked_until OR NEW.locked_until < clock_timestamp() THEN
        NEW.locked_until := clock_timestamp() + interval '5 minutes';
      END IF;
      RETURN NEW;
    ELSE
      -- Active lease renewal requires matching claim_token
      IF NEW.claim_token IS DISTINCT FROM OLD.claim_token THEN
        RAISE EXCEPTION 'Stale or mismatched claim_token on lease renewal' USING ERRCODE = '42501';
      END IF;
      NEW.attempts := OLD.attempts;
      RETURN NEW;
    END IF;

  -- Completion / failure / dead_letter from processing
  ELSIF OLD.status = 'processing' AND NEW.status IN ('sent', 'failed', 'dead_letter') THEN
    IF NEW.status = 'dead_letter' AND OLD.locked_until < clock_timestamp() AND OLD.attempts >= OLD.max_attempts THEN
      NEW.claim_token := NULL;
      NEW.locked_until := NULL;
      NEW.attempts := OLD.attempts;
      RETURN NEW;
    END IF;
    -- If the lease expired after UPDATE WHERE evaluation and before trigger execution,
    -- return NULL so the row is left untouched and the worker RPC returns false.
    IF OLD.locked_until < clock_timestamp() THEN
      RETURN NULL;
    END IF;
    IF NEW.status = 'failed' AND OLD.attempts >= OLD.max_attempts THEN
      RAISE EXCEPTION 'Outbox job at max_attempts must transition to dead_letter' USING ERRCODE = 'P0001';
    END IF;
    NEW.claim_token := NULL;
    NEW.locked_until := NULL;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid outbox status transition: % -> %', OLD.status, NEW.status USING ERRCODE = '42501';
END;
$$;

ALTER FUNCTION public.enforce_outbox_before_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_outbox_before_update() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_outbox_before_update
  BEFORE UPDATE ON public.notification_outbox
  FOR EACH ROW EXECUTE FUNCTION public.enforce_outbox_before_update();

-- Narrowly scoped outbox worker RPCs (service_role only; enforces claim_token & state checks)
CREATE OR REPLACE FUNCTION public.claim_notification_outbox_jobs(
  p_limit integer DEFAULT 10,
  p_lease_seconds integer DEFAULT 300
)
RETURNS SETOF public.notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 100' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds < 1 OR p_lease_seconds > 3600 THEN
    RAISE EXCEPTION 'p_lease_seconds must be between 1 and 3600' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH candidate AS (
    SELECT nox.id
    FROM public.notification_outbox nox
    WHERE nox.attempts < nox.max_attempts
      AND (
        nox.status = 'pending'
        OR (nox.status = 'failed' AND nox.next_attempt_at <= clock_timestamp())
        OR (nox.status = 'processing' AND nox.locked_until < clock_timestamp())
      )
    ORDER BY nox.created_at ASC, nox.id ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notification_outbox nox
  SET
    status = 'processing',
    claim_token = gen_random_uuid(),
    locked_until = clock_timestamp() + make_interval(secs => p_lease_seconds),
    last_error = NULL
  FROM candidate
  WHERE nox.id = candidate.id
  RETURNING nox.*;
END;
$$;

ALTER FUNCTION public.claim_notification_outbox_jobs(integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_notification_outbox_jobs(integer, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_notification_outbox_jobs(integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.renew_notification_outbox_lease(
  p_job_id uuid,
  p_claim_token uuid,
  p_lease_seconds integer DEFAULT 300
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_locked_until timestamptz;
BEGIN
  IF p_job_id IS NULL OR p_claim_token IS NULL THEN
    RETURN false;
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds < 1 OR p_lease_seconds > 3600 THEN
    RAISE EXCEPTION 'p_lease_seconds must be between 1 and 3600' USING ERRCODE = '22023';
  END IF;

  -- Acquire row lock first, then evaluate wall-clock clock_timestamp() so transactions
  -- that waited on a lock past lease expiry cannot succeed with a stale now().
  SELECT nox.locked_until
  INTO v_locked_until
  FROM public.notification_outbox nox
  WHERE nox.id = p_job_id
    AND nox.status = 'processing'
    AND nox.claim_token = p_claim_token
  FOR UPDATE;

  IF NOT FOUND OR v_locked_until < clock_timestamp() THEN
    RETURN false;
  END IF;

  UPDATE public.notification_outbox
  SET locked_until = clock_timestamp() + make_interval(secs => p_lease_seconds)
  WHERE id = p_job_id
    AND status = 'processing'
    AND claim_token = p_claim_token
    AND locked_until >= clock_timestamp();

  RETURN FOUND;
END;
$$;

ALTER FUNCTION public.renew_notification_outbox_lease(uuid, uuid, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.renew_notification_outbox_lease(uuid, uuid, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.renew_notification_outbox_lease(uuid, uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.complete_notification_outbox_job(
  p_job_id uuid,
  p_claim_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_locked_until timestamptz;
BEGIN
  IF p_job_id IS NULL OR p_claim_token IS NULL THEN
    RETURN false;
  END IF;

  SELECT nox.locked_until
  INTO v_locked_until
  FROM public.notification_outbox nox
  WHERE nox.id = p_job_id
    AND nox.status = 'processing'
    AND nox.claim_token = p_claim_token
  FOR UPDATE;

  IF NOT FOUND OR v_locked_until < clock_timestamp() THEN
    RETURN false;
  END IF;

  UPDATE public.notification_outbox
  SET
    status = 'sent',
    last_error = NULL
  WHERE id = p_job_id
    AND status = 'processing'
    AND claim_token = p_claim_token
    AND locked_until >= clock_timestamp();

  RETURN FOUND;
END;
$$;

ALTER FUNCTION public.complete_notification_outbox_job(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.complete_notification_outbox_job(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_notification_outbox_job(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.fail_notification_outbox_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_error text DEFAULT NULL,
  p_retry_delay_seconds integer DEFAULT 60
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_locked_until timestamptz;
  v_attempts integer;
  v_max_attempts integer;
BEGIN
  IF p_job_id IS NULL OR p_claim_token IS NULL THEN
    RETURN false;
  END IF;
  IF p_retry_delay_seconds IS NULL OR p_retry_delay_seconds < 0 OR p_retry_delay_seconds > 86400 THEN
    RAISE EXCEPTION 'p_retry_delay_seconds must be between 0 and 86400' USING ERRCODE = '22023';
  END IF;

  SELECT nox.locked_until, nox.attempts, nox.max_attempts
  INTO v_locked_until, v_attempts, v_max_attempts
  FROM public.notification_outbox nox
  WHERE nox.id = p_job_id
    AND nox.status = 'processing'
    AND nox.claim_token = p_claim_token
  FOR UPDATE;

  IF NOT FOUND OR v_locked_until < clock_timestamp() THEN
    RETURN false;
  END IF;

  IF v_attempts >= v_max_attempts THEN
    UPDATE public.notification_outbox
    SET
      status = 'dead_letter',
      last_error = p_error
    WHERE id = p_job_id
      AND status = 'processing'
      AND claim_token = p_claim_token
      AND locked_until >= clock_timestamp();
  ELSE
    UPDATE public.notification_outbox
    SET
      status = 'failed',
      last_error = p_error,
      next_attempt_at = clock_timestamp() + make_interval(secs => p_retry_delay_seconds)
    WHERE id = p_job_id
      AND status = 'processing'
      AND claim_token = p_claim_token
      AND locked_until >= clock_timestamp();
  END IF;

  RETURN FOUND;
END;
$$;

ALTER FUNCTION public.fail_notification_outbox_job(uuid, uuid, text, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fail_notification_outbox_job(uuid, uuid, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fail_notification_outbox_job(uuid, uuid, text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.dead_letter_expired_outbox_jobs()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.notification_outbox
  SET status = 'dead_letter'
  WHERE status = 'processing'
    AND locked_until < clock_timestamp()
    AND attempts >= max_attempts;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

ALTER FUNCTION public.dead_letter_expired_outbox_jobs() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.dead_letter_expired_outbox_jobs() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dead_letter_expired_outbox_jobs() TO service_role;

-- 13. Explicit REVOKE & minimal GRANTs for all 9 new tables
REVOKE ALL ON public.timetable_versions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.timetable_entries FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.timetable_files FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.timetable_requests FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.personal_timetable_entries FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.notification_outbox FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.device_tokens FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.user_notification_preferences FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT, INSERT, DELETE ON public.timetable_versions TO authenticated;
GRANT UPDATE (status) ON public.timetable_versions TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.timetable_entries TO authenticated;
GRANT UPDATE (subject_id, faculty_id, day_of_week, starts_at, ends_at, room) ON public.timetable_entries TO authenticated;

GRANT SELECT ON public.timetable_files TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.timetable_files TO service_role;

-- Tighten Phase 1D submission_answers client UPDATE grant: file_path is server-managed
REVOKE UPDATE (file_path)
ON public.submission_answers
FROM authenticated;

REVOKE UPDATE
ON public.submission_answers
FROM authenticated;

GRANT UPDATE (text_answer)
ON public.submission_answers
TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.timetable_requests TO authenticated;
GRANT UPDATE (assigned_faculty_id, resulting_version_id, instructions, due_at, status) ON public.timetable_requests TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.personal_timetable_entries TO authenticated;
GRANT UPDATE (title, day_of_week, starts_at, ends_at, reminder_minutes, timezone) ON public.personal_timetable_entries TO authenticated;

GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT INSERT ON public.notifications TO service_role;

GRANT SELECT, INSERT ON public.notification_outbox TO service_role;

GRANT SELECT, INSERT, DELETE ON public.device_tokens TO authenticated;
GRANT UPDATE (is_active, last_seen_at) ON public.device_tokens TO authenticated;
GRANT SELECT, UPDATE (is_active) ON public.device_tokens TO service_role;

GRANT SELECT, INSERT ON public.user_notification_preferences TO authenticated;
GRANT UPDATE (push_enabled, email_enabled, muted_types) ON public.user_notification_preferences TO authenticated;
GRANT SELECT ON public.user_notification_preferences TO service_role;

-- 14. RLS Policies

-- timetable_versions
CREATE POLICY tv_select ON public.timetable_versions
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_cr_for_section(section_id)
    OR public.is_assigned_faculty_in_section(section_id)
    OR (status = 'published' AND public.has_historical_enrollment(section_id))
  );

CREATE POLICY tv_insert ON public.timetable_versions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR public.has_section_permission(section_id, 'section.manage_timetable')
    OR (
      public.has_faculty_permission('faculty.manage_timetable')
      AND public.is_assigned_faculty_in_section(section_id)
    )
  );

CREATE POLICY tv_update ON public.timetable_versions
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      status IN ('draft', 'changes_requested')
      AND (
        public.has_section_permission(section_id, 'section.manage_timetable')
        OR (
          public.has_faculty_permission('faculty.manage_timetable')
          AND public.is_assigned_faculty_in_section(section_id)
        )
      )
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      status IN ('draft', 'submitted_for_review')
      AND (
        public.has_section_permission(section_id, 'section.manage_timetable')
        OR (
          public.has_faculty_permission('faculty.manage_timetable')
          AND public.is_assigned_faculty_in_section(section_id)
        )
      )
    )
  );

CREATE POLICY tv_delete ON public.timetable_versions
  FOR DELETE TO authenticated
  USING (
    status IN ('draft', 'changes_requested')
    AND (
      public.is_main_admin()
      OR public.has_section_permission(section_id, 'section.manage_timetable')
      OR (
        public.has_faculty_permission('faculty.manage_timetable')
        AND public.is_assigned_faculty_in_section(section_id)
      )
    )
  );

-- timetable_entries
CREATE POLICY te_select ON public.timetable_entries
  FOR SELECT TO authenticated
  USING (public.is_timetable_version_visible(timetable_version_id));

CREATE POLICY te_insert ON public.timetable_entries
  FOR INSERT TO authenticated
  WITH CHECK (public.is_timetable_version_editable(timetable_version_id));

CREATE POLICY te_update ON public.timetable_entries
  FOR UPDATE TO authenticated
  USING (public.is_timetable_version_editable(timetable_version_id))
  WITH CHECK (public.is_timetable_version_editable(timetable_version_id));

CREATE POLICY te_delete ON public.timetable_entries
  FOR DELETE TO authenticated
  USING (public.is_timetable_version_editable(timetable_version_id));

-- timetable_files (read-only to authenticated; writes are server-only via service_role)
CREATE POLICY tf_select ON public.timetable_files
  FOR SELECT TO authenticated
  USING (public.is_timetable_version_visible(timetable_version_id));

-- timetable_requests
CREATE POLICY tr_select ON public.timetable_requests
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (assigned_faculty_id = public.current_faculty_id() AND public.is_active_user())
    OR public.has_section_permission(section_id, 'section.manage_timetable')
  );

CREATE POLICY tr_insert ON public.timetable_requests
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY tr_update ON public.timetable_requests
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      assigned_faculty_id = public.current_faculty_id()
      AND public.is_active_user()
      AND status IN ('requested', 'in_progress', 'changes_requested')
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      assigned_faculty_id = public.current_faculty_id()
      AND public.is_active_user()
      AND status IN ('in_progress', 'submitted_for_review')
    )
  );

CREATE POLICY tr_delete ON public.timetable_requests
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- personal_timetable_entries (student-only; no Main Admin access)
CREATE POLICY pte_select ON public.personal_timetable_entries
  FOR SELECT TO authenticated
  USING (student_id = public.current_student_id() AND public.is_active_user());

CREATE POLICY pte_insert ON public.personal_timetable_entries
  FOR INSERT TO authenticated
  WITH CHECK (student_id = public.current_student_id() AND public.is_active_user());

CREATE POLICY pte_update ON public.personal_timetable_entries
  FOR UPDATE TO authenticated
  USING (student_id = public.current_student_id() AND public.is_active_user())
  WITH CHECK (student_id = public.current_student_id() AND public.is_active_user());

CREATE POLICY pte_delete ON public.personal_timetable_entries
  FOR DELETE TO authenticated
  USING (student_id = public.current_student_id() AND public.is_active_user());

-- notifications
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user());

CREATE POLICY notifications_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user())
  WITH CHECK (user_id = auth.uid() AND public.is_active_user());

-- device_tokens
CREATE POLICY dt_select ON public.device_tokens
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user());

CREATE POLICY dt_insert ON public.device_tokens
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active_user());

CREATE POLICY dt_update ON public.device_tokens
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user())
  WITH CHECK (user_id = auth.uid() AND public.is_active_user());

CREATE POLICY dt_delete ON public.device_tokens
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user());

-- user_notification_preferences
CREATE POLICY unp_select ON public.user_notification_preferences
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user());

CREATE POLICY unp_insert ON public.user_notification_preferences
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active_user());

CREATE POLICY unp_update ON public.user_notification_preferences
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND public.is_active_user())
  WITH CHECK (user_id = auth.uid() AND public.is_active_user());

-- 15. 4 Private Storage Buckets & DB-Relationship-Backed SELECT Policies (Server-Only Writes)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'learning-materials',
    'learning-materials',
    false,
    26214400,
    ARRAY[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'image/png',
      'image/jpeg',
      'image/webp'
    ]
  ),
  (
    'assignment-submissions',
    'assignment-submissions',
    false,
    20971520,
    ARRAY[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'image/png',
      'image/jpeg',
      'image/webp'
    ]
  ),
  (
    'official-timetables',
    'official-timetables',
    false,
    10485760,
    ARRAY['application/pdf', 'image/png', 'image/jpeg']
  ),
  (
    'profile-avatars',
    'profile-avatars',
    false,
    2097152,
    ARRAY['image/png', 'image/jpeg', 'image/webp']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY learning_materials_objects_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'learning-materials' AND public.can_read_learning_material_object(name));

CREATE POLICY assignment_submissions_objects_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'assignment-submissions' AND public.can_read_assignment_submission_object(name));

CREATE POLICY official_timetables_objects_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'official-timetables' AND public.can_read_official_timetable_object(name));

CREATE POLICY profile_avatars_objects_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'profile-avatars' AND public.can_read_profile_avatar_object(name));

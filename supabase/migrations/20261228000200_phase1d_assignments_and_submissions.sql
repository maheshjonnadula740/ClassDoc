-- Phase 1D: Assignments, Answer Keys, Submissions, Grades & Submission Events
-- Reuses existing public.audit_actor_type, public.set_updated_at(), and public.set_created_or_uploaded_by().
-- Apply only against local Supabase stack during Phase 1D validation.

-- 1. New Enums (public.audit_actor_type already exists from Phase 1B-1)
CREATE TYPE public.assignment_status AS ENUM ('draft', 'published', 'closed', 'evaluated', 'archived');
CREATE TYPE public.submission_status AS ENUM ('draft', 'submitted', 'late', 'returned_for_revision', 'resubmitted', 'evaluated');
CREATE TYPE public.question_type AS ENUM ('mcq', 'short_answer', 'long_answer', 'file_upload');
CREATE TYPE public.marks_release_policy AS ENUM ('immediate', 'after_evaluation', 'manual_release');

-- 2. assignments
CREATE TABLE public.assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  academic_term_id uuid NOT NULL REFERENCES public.academic_terms(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL,
  instructions text,
  attachment_path text,
  status public.assignment_status NOT NULL DEFAULT 'draft',
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_assignments_id_subject_term UNIQUE (id, subject_id, academic_term_id)
);

CREATE INDEX idx_assignments_subject_term ON public.assignments (subject_id, academic_term_id);
CREATE INDEX idx_assignments_created_by ON public.assignments (created_by);
CREATE INDEX idx_assignments_status ON public.assignments (status);

CREATE TRIGGER trg_assignments_updated_at
  BEFORE UPDATE ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_assignments_actor
  BEFORE INSERT ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_created_or_uploaded_by();

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments FORCE ROW LEVEL SECURITY;

-- 3. assignment_section_targets
CREATE TABLE public.assignment_section_targets (
  assignment_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  opens_at timestamptz,
  due_at timestamptz,
  late_until timestamptz,
  allow_late boolean NOT NULL DEFAULT false,
  allow_resubmission boolean NOT NULL DEFAULT false,
  max_attempts integer NOT NULL DEFAULT 1,
  marks_release_policy public.marks_release_policy NOT NULL DEFAULT 'after_evaluation',
  marks_released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (assignment_id, section_id),
  CONSTRAINT fk_ast_assignment
    FOREIGN KEY (assignment_id, subject_id, academic_term_id)
    REFERENCES public.assignments(id, subject_id, academic_term_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ast_subject_offering
    FOREIGN KEY (subject_id, section_id, academic_term_id)
    REFERENCES public.subject_offerings(subject_id, section_id, academic_term_id)
    ON DELETE RESTRICT,
  CONSTRAINT ast_max_attempts_chk CHECK (max_attempts >= 1),
  CONSTRAINT ast_opens_due_chk CHECK (opens_at IS NULL OR due_at IS NULL OR opens_at <= due_at),
  CONSTRAINT ast_due_late_chk CHECK (late_until IS NULL OR due_at IS NULL OR late_until >= due_at)
);

CREATE INDEX idx_assign_targets_section_term ON public.assignment_section_targets (section_id, academic_term_id);
CREATE INDEX idx_assign_targets_due_at ON public.assignment_section_targets (due_at);

CREATE TRIGGER trg_assignment_section_targets_updated_at
  BEFORE UPDATE ON public.assignment_section_targets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.assignment_section_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_section_targets FORCE ROW LEVEL SECURITY;

-- 4. assignment_questions
CREATE TABLE public.assignment_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  question_type public.question_type NOT NULL,
  prompt text NOT NULL,
  marks numeric(8,2) NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 1,
  options_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT aq_marks_chk CHECK (marks >= 0),
  CONSTRAINT aq_sort_order_chk CHECK (sort_order >= 1),
  CONSTRAINT uq_assignment_questions_id_assignment UNIQUE (id, assignment_id)
);

CREATE INDEX idx_assignment_questions_assignment ON public.assignment_questions (assignment_id, sort_order);

CREATE TRIGGER trg_assignment_questions_updated_at
  BEFORE UPDATE ON public.assignment_questions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.assignment_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_questions FORCE ROW LEVEL SECURITY;

-- 5. assignment_question_keys (isolated from students and CR Admins)
CREATE TABLE public.assignment_question_keys (
  question_id uuid PRIMARY KEY REFERENCES public.assignment_questions(id) ON DELETE CASCADE,
  answer_key jsonb,
  grading_rubric text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_assignment_question_keys_updated_at
  BEFORE UPDATE ON public.assignment_question_keys
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.assignment_question_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_question_keys FORCE ROW LEVEL SECURITY;

-- 6. submissions
CREATE TABLE public.submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  section_id uuid NOT NULL,
  status public.submission_status NOT NULL DEFAULT 'draft',
  submitted_at timestamptz,
  attempt_number integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_submissions_target
    FOREIGN KEY (assignment_id, section_id)
    REFERENCES public.assignment_section_targets(assignment_id, section_id)
    ON DELETE RESTRICT,
  CONSTRAINT submissions_attempt_chk CHECK (attempt_number >= 1),
  CONSTRAINT uq_submissions_id_assignment UNIQUE (id, assignment_id),
  CONSTRAINT uq_submissions_assignment_student_attempt UNIQUE (assignment_id, student_id, attempt_number)
);

-- At most one active draft per student per assignment
CREATE UNIQUE INDEX uq_submission_single_draft
  ON public.submissions (assignment_id, student_id)
  WHERE status = 'draft';

CREATE INDEX idx_submissions_assignment_section ON public.submissions (assignment_id, section_id);
CREATE INDEX idx_submissions_student_id ON public.submissions (student_id);
CREATE INDEX idx_submissions_status ON public.submissions (status);

CREATE TRIGGER trg_submissions_updated_at
  BEFORE UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions FORCE ROW LEVEL SECURITY;

-- 7. submission_answers
CREATE TABLE public.submission_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  question_id uuid NOT NULL,
  text_answer text,
  file_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_sa_submission
    FOREIGN KEY (submission_id, assignment_id)
    REFERENCES public.submissions(id, assignment_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_sa_question
    FOREIGN KEY (question_id, assignment_id)
    REFERENCES public.assignment_questions(id, assignment_id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_submission_answers_unique UNIQUE (submission_id, question_id)
);

CREATE INDEX idx_sa_submission_id ON public.submission_answers (submission_id);
CREATE INDEX idx_sa_question_id ON public.submission_answers (question_id);

CREATE TRIGGER trg_submission_answers_updated_at
  BEFORE UPDATE ON public.submission_answers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.submission_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_answers FORCE ROW LEVEL SECURITY;

-- 8. submission_grades (separated from submissions so RLS hides unreleased marks/feedback)
CREATE TABLE public.submission_grades (
  submission_id uuid PRIMARY KEY REFERENCES public.submissions(id) ON DELETE CASCADE,
  total_marks numeric(8,2),
  feedback text,
  graded_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  graded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sg_total_marks_chk CHECK (total_marks IS NULL OR total_marks >= 0)
);

CREATE TRIGGER trg_submission_grades_updated_at
  BEFORE UPDATE ON public.submission_grades
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.submission_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_grades FORCE ROW LEVEL SECURITY;

-- 9. submission_answer_grades
CREATE TABLE public.submission_answer_grades (
  submission_answer_id uuid PRIMARY KEY REFERENCES public.submission_answers(id) ON DELETE CASCADE,
  awarded_marks numeric(8,2),
  feedback text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sag_awarded_marks_chk CHECK (awarded_marks IS NULL OR awarded_marks >= 0)
);

CREATE TRIGGER trg_submission_answer_grades_updated_at
  BEFORE UPDATE ON public.submission_answer_grades
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.submission_answer_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_answer_grades FORCE ROW LEVEL SECURITY;

-- 10. submission_events (append-only; reuses public.audit_actor_type)
CREATE TABLE public.submission_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_type public.audit_actor_type NOT NULL,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT submission_events_actor_chk CHECK (
    (actor_type = 'user' AND actor_id IS NOT NULL)
    OR (actor_type IN ('system', 'anonymous') AND actor_id IS NULL)
  )
);

CREATE INDEX idx_submission_events_submission ON public.submission_events (submission_id, created_at DESC);

ALTER TABLE public.submission_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_events FORCE ROW LEVEL SECURITY;

-- 11. Narrowly scoped SECURITY DEFINER helper functions (all owned by postgres, fixed search_path, bound to auth.uid())

CREATE OR REPLACE FUNCTION public.is_assignment_published_for_student(p_assignment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_assignment_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.assignments a
      JOIN public.assignment_section_targets ast ON ast.assignment_id = a.id
      WHERE a.id = p_assignment_id
        AND a.status IN ('published', 'closed', 'evaluated', 'archived')
        AND public.has_historical_enrollment(ast.section_id)
    );
$$;

ALTER FUNCTION public.is_assignment_published_for_student(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assignment_published_for_student(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assignment_published_for_student(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_assignment_visible_to_cr(p_assignment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_assignment_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.assignment_section_targets ast
      WHERE ast.assignment_id = p_assignment_id
        AND public.has_section_permission(ast.section_id, 'section.review_assignments')
    );
$$;

ALTER FUNCTION public.is_assignment_visible_to_cr(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assignment_visible_to_cr(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assignment_visible_to_cr(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_assigned_faculty_for_assignment(p_assignment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_assignment_id IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.assignments a
      WHERE a.id = p_assignment_id
        AND (
          public.is_assigned_faculty_for_subject(a.subject_id)
          OR EXISTS (
            SELECT 1
            FROM public.assignment_section_targets ast
            WHERE ast.assignment_id = a.id
              AND public.is_assigned_faculty(ast.subject_id, ast.section_id)
          )
        )
    );
$$;

ALTER FUNCTION public.is_assigned_faculty_for_assignment(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assigned_faculty_for_assignment(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_faculty_for_assignment(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_assigned_faculty_for_assignment_section(p_assignment_id uuid, p_section_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_assignment_id IS NOT NULL
    AND p_section_id IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.assignment_section_targets ast
      WHERE ast.assignment_id = p_assignment_id
        AND ast.section_id = p_section_id
        AND public.is_assigned_faculty(ast.subject_id, ast.section_id)
    );
$$;

ALTER FUNCTION public.is_assigned_faculty_for_assignment_section(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assigned_faculty_for_assignment_section(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_faculty_for_assignment_section(uuid, uuid) TO authenticated;

-- Shared assignment ownership: author + assigned to subject + assigned to ALL targeted sections
CREATE OR REPLACE FUNCTION public.can_faculty_modify_shared_assignment(p_assignment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_assignment_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.assignments a
      WHERE a.id = p_assignment_id
        AND a.created_by = auth.uid()
        AND public.has_faculty_permission('faculty.create_assignments')
        AND public.is_assigned_faculty_for_subject(a.subject_id)
        AND NOT EXISTS (
          SELECT 1
          FROM public.assignment_section_targets ast
          WHERE ast.assignment_id = a.id
            AND NOT public.is_assigned_faculty(ast.subject_id, ast.section_id)
        )
    );
$$;

ALTER FUNCTION public.can_faculty_modify_shared_assignment(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_faculty_modify_shared_assignment(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_faculty_modify_shared_assignment(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_assigned_faculty_for_question(p_question_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_question_id IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.assignment_questions aq
      WHERE aq.id = p_question_id
        AND public.is_assigned_faculty_for_assignment(aq.assignment_id)
    );
$$;

ALTER FUNCTION public.is_assigned_faculty_for_question(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assigned_faculty_for_question(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_faculty_for_question(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_faculty_modify_question(p_question_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_question_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.assignment_questions aq
      WHERE aq.id = p_question_id
        AND public.can_faculty_modify_shared_assignment(aq.assignment_id)
    );
$$;

ALTER FUNCTION public.can_faculty_modify_question(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_faculty_modify_question(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_faculty_modify_question(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_submission_owner(p_submission_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_submission_id IS NOT NULL
    AND public.current_student_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.submissions s
      WHERE s.id = p_submission_id
        AND s.student_id = public.current_student_id()
    );
$$;

ALTER FUNCTION public.is_submission_owner(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_submission_owner(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_submission_owner(uuid) TO authenticated;

-- Student can edit answers only while submission is 'draft' (assignment published)
-- OR 'returned_for_revision' (assignment published or closed so legitimate revisions proceed).
CREATE OR REPLACE FUNCTION public.submission_is_editable_by_student(p_submission_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_submission_id IS NOT NULL
    AND public.current_student_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      WHERE s.id = p_submission_id
        AND s.student_id = public.current_student_id()
        AND s.section_id = public.current_active_section_id()
        AND (
          (s.status = 'draft' AND a.status = 'published')
          OR (s.status = 'returned_for_revision' AND a.status IN ('published', 'closed'))
        )
    );
$$;

ALTER FUNCTION public.submission_is_editable_by_student(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.submission_is_editable_by_student(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submission_is_editable_by_student(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_assigned_faculty_for_submission(p_submission_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_submission_id IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.submissions s
      WHERE s.id = p_submission_id
        AND public.is_assigned_faculty_for_assignment_section(s.assignment_id, s.section_id)
    );
$$;

ALTER FUNCTION public.is_assigned_faculty_for_submission(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assigned_faculty_for_submission(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_faculty_for_submission(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_assigned_faculty_for_submission_answer(p_submission_answer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_submission_answer_id IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.submission_answers sa
      WHERE sa.id = p_submission_answer_id
        AND public.is_assigned_faculty_for_submission(sa.submission_id)
    );
$$;

ALTER FUNCTION public.is_assigned_faculty_for_submission_answer(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assigned_faculty_for_submission_answer(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_faculty_for_submission_answer(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_marks_released_for_submission(p_submission_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_submission_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      JOIN public.assignment_section_targets ast
        ON ast.assignment_id = s.assignment_id AND ast.section_id = s.section_id
      WHERE s.id = p_submission_id
        AND (
          (ast.marks_release_policy = 'immediate' AND s.status = 'evaluated')
          OR (ast.marks_release_policy = 'after_evaluation' AND s.status = 'evaluated' AND a.status = 'evaluated')
          OR (ast.marks_release_policy = 'manual_release' AND ast.marks_released_at IS NOT NULL AND ast.marks_released_at <= now())
        )
    );
$$;

ALTER FUNCTION public.is_marks_released_for_submission(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_marks_released_for_submission(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_marks_released_for_submission(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_submission_answer_owner_released(p_submission_answer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_submission_answer_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.submission_answers sa
      WHERE sa.id = p_submission_answer_id
        AND public.is_submission_owner(sa.submission_id)
        AND public.is_marks_released_for_submission(sa.submission_id)
    );
$$;

ALTER FUNCTION public.is_submission_answer_owner_released(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_submission_answer_owner_released(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_submission_answer_owner_released(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_submission_answer_owner(p_submission_answer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_submission_answer_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.submission_answers sa
      WHERE sa.id = p_submission_answer_id
        AND public.is_submission_owner(sa.submission_id)
    );
$$;

ALTER FUNCTION public.is_submission_answer_owner(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_submission_answer_owner(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_submission_answer_owner(uuid) TO authenticated;

-- 12. Triggers for submission lifecycle, concurrency, grading stamps & append-only events

CREATE OR REPLACE FUNCTION public.enforce_submission_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_student_id uuid;
  v_section_id uuid;
  v_assign_status public.assignment_status;
  v_target public.assignment_section_targets%ROWTYPE;
  v_max_attempt integer;
  v_has_draft boolean;
  v_has_returned boolean;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    -- Derive student identity and active section strictly from authenticated session
    IF NOT public.is_main_admin() THEN
      v_student_id := public.current_student_id();
      v_section_id := public.current_active_section_id();
      IF v_student_id IS NULL OR v_section_id IS NULL THEN
        RAISE EXCEPTION 'Only an active enrolled student may create a submission' USING ERRCODE = '42501';
      END IF;
      NEW.student_id := v_student_id;
      NEW.section_id := v_section_id;
    END IF;
  END IF;

  -- Serialize concurrent inserts for the same (assignment_id, student_id)
  PERFORM pg_advisory_xact_lock(hashtext(NEW.assignment_id::text || ':' || NEW.student_id::text));

  SELECT a.status INTO v_assign_status
  FROM public.assignments a
  WHERE a.id = NEW.assignment_id;

  IF v_assign_status IS NULL OR v_assign_status <> 'published' THEN
    RAISE EXCEPTION 'Assignment is not open for new submissions' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_target
  FROM public.assignment_section_targets ast
  WHERE ast.assignment_id = NEW.assignment_id
    AND ast.section_id = NEW.section_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment is not targeted to student active section' USING ERRCODE = '42501';
  END IF;

  IF v_target.opens_at IS NOT NULL AND now() < v_target.opens_at THEN
    RAISE EXCEPTION 'Assignment is not yet open' USING ERRCODE = 'P0001';
  END IF;

  -- Drafts do not consume extra attempts beyond the single allowed draft
  SELECT COALESCE(MAX(s.attempt_number), 0),
         EXISTS (
           SELECT 1 FROM public.submissions s2
           WHERE s2.assignment_id = NEW.assignment_id
             AND s2.student_id = NEW.student_id
             AND s2.status = 'draft'
         ),
         EXISTS (
           SELECT 1 FROM public.submissions s3
           WHERE s3.assignment_id = NEW.assignment_id
             AND s3.student_id = NEW.student_id
             AND s3.status = 'returned_for_revision'
         )
  INTO v_max_attempt, v_has_draft, v_has_returned
  FROM public.submissions s
  WHERE s.assignment_id = NEW.assignment_id
    AND s.student_id = NEW.student_id;

  IF v_has_draft THEN
    RAISE EXCEPTION 'An active draft already exists for this assignment' USING ERRCODE = '23505';
  END IF;

  IF v_has_returned THEN
    RAISE EXCEPTION 'Revise the returned submission instead of creating a new attempt' USING ERRCODE = 'P0001';
  END IF;

  IF v_max_attempt >= 1 THEN
    IF NOT v_target.allow_resubmission THEN
      RAISE EXCEPTION 'Resubmission is not allowed for this assignment' USING ERRCODE = 'P0001';
    END IF;
    IF v_max_attempt + 1 > v_target.max_attempts THEN
      RAISE EXCEPTION 'Maximum submission attempts (%) exceeded', v_target.max_attempts USING ERRCODE = 'P0001';
    END IF;
  END IF;

  NEW.attempt_number := v_max_attempt + 1;
  NEW.status := 'draft';
  NEW.submitted_at := NULL;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_submission_before_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_submission_before_insert() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_submissions_before_insert
  BEFORE INSERT ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_submission_before_insert();

CREATE OR REPLACE FUNCTION public.enforce_submission_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_assign_status public.assignment_status;
  v_target public.assignment_section_targets%ROWTYPE;
BEGIN
  -- System/migration context or Main Admin
  IF auth.uid() IS NULL OR public.is_main_admin() THEN
    RETURN NEW;
  END IF;

  -- Immutable identity columns guard
  IF NEW.student_id <> OLD.student_id
    OR NEW.assignment_id <> OLD.assignment_id
    OR NEW.section_id <> OLD.section_id
    OR NEW.attempt_number <> OLD.attempt_number THEN
    RAISE EXCEPTION 'Immutable submission fields cannot be modified' USING ERRCODE = '42501';
  END IF;

  SELECT a.status INTO v_assign_status
  FROM public.assignments a
  WHERE a.id = OLD.assignment_id;

  SELECT * INTO v_target
  FROM public.assignment_section_targets ast
  WHERE ast.assignment_id = OLD.assignment_id
    AND ast.section_id = OLD.section_id;

  -- Student path
  IF OLD.student_id = public.current_student_id() THEN
    IF OLD.section_id <> public.current_active_section_id() THEN
      RAISE EXCEPTION 'Cannot update submission outside active section' USING ERRCODE = '42501';
    END IF;

    IF OLD.status = 'draft' AND NEW.status = 'draft' THEN
      IF v_assign_status <> 'published' THEN
        RAISE EXCEPTION 'Assignment is not published' USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    ELSIF OLD.status = 'draft' AND NEW.status IN ('submitted', 'late') THEN
      IF v_assign_status <> 'published' THEN
        RAISE EXCEPTION 'Assignment is not open for submission' USING ERRCODE = 'P0001';
      END IF;
      IF v_target.opens_at IS NOT NULL AND now() < v_target.opens_at THEN
        RAISE EXCEPTION 'Assignment is not yet open' USING ERRCODE = 'P0001';
      END IF;
      IF v_target.due_at IS NULL OR now() <= v_target.due_at THEN
        NEW.status := 'submitted';
      ELSIF v_target.allow_late AND (v_target.late_until IS NULL OR now() <= v_target.late_until) THEN
        NEW.status := 'late';
      ELSE
        RAISE EXCEPTION 'Assignment deadline has passed' USING ERRCODE = 'P0001';
      END IF;
      NEW.submitted_at := now();
      RETURN NEW;
    ELSIF OLD.status = 'returned_for_revision' AND NEW.status = 'resubmitted' THEN
      -- Allow legitimate revision workflow even if assignment has been closed
      IF v_assign_status NOT IN ('published', 'closed') THEN
        RAISE EXCEPTION 'Assignment no longer accepts revisions' USING ERRCODE = 'P0001';
      END IF;
      NEW.submitted_at := now();
      RETURN NEW;
    ELSE
      RAISE EXCEPTION 'Invalid student submission status transition: % -> %', OLD.status, NEW.status USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Faculty path
  IF public.is_assigned_faculty_for_assignment_section(OLD.assignment_id, OLD.section_id) THEN
    IF NOT public.has_faculty_permission('faculty.evaluate_submissions') THEN
      RAISE EXCEPTION 'Faculty lacks faculty.evaluate_submissions permission' USING ERRCODE = '42501';
    END IF;
    IF OLD.status IN ('submitted', 'late', 'resubmitted')
      AND NEW.status IN ('evaluated', 'returned_for_revision') THEN
      NEW.submitted_at := OLD.submitted_at;
      RETURN NEW;
    ELSE
      RAISE EXCEPTION 'Invalid faculty submission status transition: % -> %', OLD.status, NEW.status USING ERRCODE = '42501';
    END IF;
  END IF;

  RAISE EXCEPTION 'Not authorized to update submission' USING ERRCODE = '42501';
END;
$$;

ALTER FUNCTION public.enforce_submission_before_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_submission_before_update() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_submissions_before_update
  BEFORE UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_submission_before_update();

CREATE OR REPLACE FUNCTION public.stamp_submission_grade()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.graded_by := auth.uid();
  END IF;
  NEW.graded_at := now();
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.stamp_submission_grade() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.stamp_submission_grade() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_submission_grades_stamp
  BEFORE INSERT OR UPDATE ON public.submission_grades
  FOR EACH ROW EXECUTE FUNCTION public.stamp_submission_grade();

CREATE OR REPLACE FUNCTION public.record_submission_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_type public.audit_actor_type;
  v_event_type text;
BEGIN
  IF v_actor_id IS NOT NULL THEN
    v_actor_type := 'user'::public.audit_actor_type;
  ELSE
    v_actor_type := 'system'::public.audit_actor_type;
    v_actor_id := NULL;
  END IF;

  -- Only record submitted/post-submission lifecycle transitions so abandoned drafts can be cleanly deleted
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'draft' THEN
    v_event_type := 'submission.status_' || NEW.status::text;
  ELSE
    RETURN NULL;
  END IF;

  INSERT INTO public.submission_events (submission_id, event_type, actor_id, actor_type, metadata)
  VALUES (
    NEW.id,
    v_event_type,
    v_actor_id,
    v_actor_type,
    jsonb_build_object(
      'status', NEW.status,
      'attempt_number', NEW.attempt_number
    )
  );

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.record_submission_event() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_submission_event() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_submissions_audit_event
  AFTER INSERT OR UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.record_submission_event();

CREATE OR REPLACE FUNCTION public.prevent_submission_events_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'submission_events is append-only';
END;
$$;

ALTER FUNCTION public.prevent_submission_events_mutation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prevent_submission_events_mutation() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_submission_events_append_only
  BEFORE UPDATE OR DELETE ON public.submission_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_submission_events_mutation();

-- 13. Explicit REVOKE & minimal GRANTs for all 9 new tables
REVOKE ALL ON public.assignments FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.assignment_section_targets FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.assignment_questions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.assignment_question_keys FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.submissions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.submission_answers FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.submission_grades FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.submission_answer_grades FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.submission_events FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignment_section_targets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignment_questions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignment_question_keys TO authenticated;

-- Column-scoped UPDATE grants to reinforce trigger immutability
GRANT SELECT, INSERT, DELETE ON public.submissions TO authenticated;
GRANT UPDATE (status) ON public.submissions TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.submission_answers TO authenticated;
GRANT UPDATE (text_answer, file_path) ON public.submission_answers TO authenticated;

GRANT SELECT, INSERT ON public.submission_grades TO authenticated;
GRANT UPDATE (total_marks, feedback) ON public.submission_grades TO authenticated;

GRANT SELECT, INSERT ON public.submission_answer_grades TO authenticated;
GRANT UPDATE (awarded_marks, feedback) ON public.submission_answer_grades TO authenticated;

GRANT SELECT ON public.submission_events TO authenticated;

-- 14. RLS Policies

-- assignments
CREATE POLICY assignments_select ON public.assignments
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (created_by = auth.uid() AND public.is_active_user())
    OR public.is_assigned_faculty_for_assignment(id)
    OR public.is_assignment_visible_to_cr(id)
    OR public.is_assignment_published_for_student(id)
  );

CREATE POLICY assignments_insert ON public.assignments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.create_assignments')
      AND public.is_assigned_faculty_for_subject(subject_id)
      AND EXISTS (
        SELECT 1 FROM public.academic_terms t
        WHERE t.id = academic_term_id AND t.is_active = true
      )
    )
  );

CREATE POLICY assignments_update ON public.assignments
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR public.can_faculty_modify_shared_assignment(id)
  )
  WITH CHECK (
    public.is_main_admin()
    OR public.can_faculty_modify_shared_assignment(id)
  );

CREATE POLICY assignments_delete ON public.assignments
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR public.can_faculty_modify_shared_assignment(id)
  );

-- assignment_section_targets (strict per-section faculty control)
CREATE POLICY assign_targets_select ON public.assignment_section_targets
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty(subject_id, section_id)
    OR public.has_section_permission(section_id, 'section.review_assignments')
    OR (
      public.has_historical_enrollment(section_id)
      AND EXISTS (
        SELECT 1 FROM public.assignments a
        WHERE a.id = assignment_id AND a.status IN ('published', 'closed', 'evaluated', 'archived')
      )
    )
  );

CREATE POLICY assign_targets_insert ON public.assignment_section_targets
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.create_assignments')
      AND public.is_assigned_faculty(subject_id, section_id)
    )
  );

CREATE POLICY assign_targets_update ON public.assignment_section_targets
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.create_assignments')
      AND public.is_assigned_faculty(subject_id, section_id)
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.create_assignments')
      AND public.is_assigned_faculty(subject_id, section_id)
    )
  );

CREATE POLICY assign_targets_delete ON public.assignment_section_targets
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.create_assignments')
      AND public.is_assigned_faculty(subject_id, section_id)
    )
  );

-- assignment_questions (same shared-assignment ownership rule)
CREATE POLICY aq_select ON public.assignment_questions
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty_for_assignment(assignment_id)
    OR public.is_assignment_visible_to_cr(assignment_id)
    OR public.is_assignment_published_for_student(assignment_id)
  );

CREATE POLICY aq_insert ON public.assignment_questions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR public.can_faculty_modify_shared_assignment(assignment_id)
  );

CREATE POLICY aq_update ON public.assignment_questions
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR public.can_faculty_modify_shared_assignment(assignment_id)
  )
  WITH CHECK (
    public.is_main_admin()
    OR public.can_faculty_modify_shared_assignment(assignment_id)
  );

CREATE POLICY aq_delete ON public.assignment_questions
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR public.can_faculty_modify_shared_assignment(assignment_id)
  );

-- assignment_question_keys (zero student or CR access; same shared-assignment write rule)
CREATE POLICY aqk_select ON public.assignment_question_keys
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty_for_question(question_id)
  );

CREATE POLICY aqk_insert ON public.assignment_question_keys
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR public.can_faculty_modify_question(question_id)
  );

CREATE POLICY aqk_update ON public.assignment_question_keys
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR public.can_faculty_modify_question(question_id)
  )
  WITH CHECK (
    public.is_main_admin()
    OR public.can_faculty_modify_question(question_id)
  );

CREATE POLICY aqk_delete ON public.assignment_question_keys
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR public.can_faculty_modify_question(question_id)
  );

-- submissions (zero CR access)
CREATE POLICY submissions_select ON public.submissions
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (student_id = public.current_student_id() AND public.is_active_user())
    OR public.is_assigned_faculty_for_assignment_section(assignment_id, section_id)
  );

CREATE POLICY submissions_insert ON public.submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      student_id = public.current_student_id()
      AND section_id = public.current_active_section_id()
      AND status = 'draft'
    )
  );

CREATE POLICY submissions_update ON public.submissions
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      student_id = public.current_student_id()
      AND section_id = public.current_active_section_id()
      AND status IN ('draft', 'returned_for_revision')
    )
    OR (
      public.has_faculty_permission('faculty.evaluate_submissions')
      AND public.is_assigned_faculty_for_assignment_section(assignment_id, section_id)
      AND status IN ('submitted', 'late', 'resubmitted')
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      student_id = public.current_student_id()
      AND section_id = public.current_active_section_id()
      AND status IN ('draft', 'submitted', 'late', 'resubmitted')
    )
    OR (
      public.has_faculty_permission('faculty.evaluate_submissions')
      AND public.is_assigned_faculty_for_assignment_section(assignment_id, section_id)
      AND status IN ('evaluated', 'returned_for_revision')
    )
  );

CREATE POLICY submissions_delete ON public.submissions
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR (student_id = public.current_student_id() AND status = 'draft')
  );

-- submission_answers (editable only in draft or returned_for_revision)
CREATE POLICY sa_select ON public.submission_answers
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_submission_owner(submission_id)
    OR public.is_assigned_faculty_for_submission(submission_id)
  );

CREATE POLICY sa_insert ON public.submission_answers
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR public.submission_is_editable_by_student(submission_id)
  );

CREATE POLICY sa_update ON public.submission_answers
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR public.submission_is_editable_by_student(submission_id)
  )
  WITH CHECK (
    public.is_main_admin()
    OR public.submission_is_editable_by_student(submission_id)
  );

CREATE POLICY sa_delete ON public.submission_answers
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR public.submission_is_editable_by_student(submission_id)
  );

-- submission_grades (students read only when marks_release_policy permits; zero CR access)
CREATE POLICY sg_select ON public.submission_grades
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty_for_submission(submission_id)
    OR (
      public.is_submission_owner(submission_id)
      AND public.is_marks_released_for_submission(submission_id)
    )
  );

CREATE POLICY sg_insert ON public.submission_grades
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.evaluate_submissions')
      AND public.is_assigned_faculty_for_submission(submission_id)
    )
  );

CREATE POLICY sg_update ON public.submission_grades
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.evaluate_submissions')
      AND public.is_assigned_faculty_for_submission(submission_id)
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.evaluate_submissions')
      AND public.is_assigned_faculty_for_submission(submission_id)
    )
  );

-- submission_answer_grades (students read only when marks_release_policy permits; zero CR access)
CREATE POLICY sag_select ON public.submission_answer_grades
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty_for_submission_answer(submission_answer_id)
    OR public.is_submission_answer_owner_released(submission_answer_id)
  );

CREATE POLICY sag_insert ON public.submission_answer_grades
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.evaluate_submissions')
      AND public.is_assigned_faculty_for_submission_answer(submission_answer_id)
    )
  );

CREATE POLICY sag_update ON public.submission_answer_grades
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.evaluate_submissions')
      AND public.is_assigned_faculty_for_submission_answer(submission_answer_id)
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.evaluate_submissions')
      AND public.is_assigned_faculty_for_submission_answer(submission_answer_id)
    )
  );

-- submission_events (append-only; SELECT only for authenticated)
CREATE POLICY se_select ON public.submission_events
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_submission_owner(submission_id)
    OR public.is_assigned_faculty_for_submission(submission_id)
  );

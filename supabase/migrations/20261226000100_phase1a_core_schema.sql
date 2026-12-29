-- Phase 1A: Identity, Terms, Sections, Roles & Enrollment Core Schema
-- Drafting only: do not run against production.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Enums
CREATE TYPE public.app_role AS ENUM ('main_admin', 'cr_admin', 'faculty', 'student');
CREATE TYPE public.user_status AS ENUM ('pending', 'active', 'disabled');
CREATE TYPE public.enrollment_status AS ENUM ('active', 'completed', 'transferred_out', 'withdrawn');

-- 2. Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 3. academic_terms
CREATE TABLE public.academic_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academic_terms_dates_chk CHECK (starts_on < ends_on)
);

CREATE UNIQUE INDEX uq_academic_terms_single_active
  ON public.academic_terms (is_active)
  WHERE is_active = true;

CREATE TRIGGER trg_academic_terms_updated_at
  BEFORE UPDATE ON public.academic_terms
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. departments
CREATE TABLE public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  code text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_departments_updated_at
  BEFORE UPDATE ON public.departments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. sections
CREATE TABLE public.sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  academic_term_id uuid NOT NULL REFERENCES public.academic_terms(id) ON DELETE RESTRICT,
  name text NOT NULL,
  slug text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sections_slug_chk CHECK (slug IN ('a', 'b', 'c')),
  CONSTRAINT uq_sections_slug_term UNIQUE (slug, academic_term_id),
  CONSTRAINT uq_sections_id_term UNIQUE (id, academic_term_id)
);

CREATE INDEX idx_sections_department_id ON public.sections (department_id);
CREATE INDEX idx_sections_academic_term_id ON public.sections (academic_term_id);

CREATE TRIGGER trg_sections_updated_at
  BEFORE UPDATE ON public.sections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. profiles
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  display_name text NOT NULL,
  phone text,
  avatar_path text,
  status public.user_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_profiles_status ON public.profiles (status);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. students
CREATE TABLE public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  roll_number text NOT NULL UNIQUE,
  status public.user_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_students_status ON public.students (status);

CREATE TRIGGER trg_students_updated_at
  BEFORE UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. student_section_enrollments
CREATE TABLE public.student_section_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  starts_on timestamptz NOT NULL DEFAULT now(),
  ends_on timestamptz,
  status public.enrollment_status NOT NULL DEFAULT 'active',
  transfer_reason text,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_enrollments_section_term
    FOREIGN KEY (section_id, academic_term_id)
    REFERENCES public.sections(id, academic_term_id)
    ON DELETE RESTRICT,
  CONSTRAINT enrollments_dates_chk
    CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT enrollments_status_ends_on_chk
    CHECK (
      (status = 'active' AND ends_on IS NULL)
      OR (status <> 'active' AND ends_on IS NOT NULL)
    )
);

CREATE UNIQUE INDEX uq_student_single_active_enrollment
  ON public.student_section_enrollments (student_id)
  WHERE status = 'active';

CREATE INDEX idx_enrollments_student_id ON public.student_section_enrollments (student_id);
CREATE INDEX idx_enrollments_section_term ON public.student_section_enrollments (section_id, academic_term_id);
CREATE INDEX idx_enrollments_status ON public.student_section_enrollments (status);

CREATE TRIGGER trg_student_section_enrollments_updated_at
  BEFORE UPDATE ON public.student_section_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 9. user_roles
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  role public.app_role NOT NULL,
  scope_section_id uuid REFERENCES public.sections(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_roles_cr_scope_chk CHECK (
    (role = 'cr_admin' AND scope_section_id IS NOT NULL)
    OR (role <> 'cr_admin' AND scope_section_id IS NULL)
  ),
  CONSTRAINT uq_user_roles_assignment UNIQUE NULLS NOT DISTINCT (user_id, role, scope_section_id)
);

CREATE UNIQUE INDEX uq_one_cr_per_section
  ON public.user_roles (scope_section_id)
  WHERE role = 'cr_admin';

CREATE INDEX idx_user_roles_user_id ON public.user_roles (user_id);
CREATE INDEX idx_user_roles_scope_section_id ON public.user_roles (scope_section_id);

CREATE TRIGGER trg_user_roles_updated_at
  BEFORE UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 10. role_permissions
CREATE TABLE public.role_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role public.app_role NOT NULL,
  permission_key text NOT NULL,
  CONSTRAINT uq_role_permissions UNIQUE (role, permission_key)
);

-- 11. user_permission_overrides
CREATE TABLE public.user_permission_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  section_id uuid NOT NULL REFERENCES public.sections(id) ON DELETE RESTRICT,
  permission_key text NOT NULL,
  is_granted boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_permission_overrides UNIQUE (user_id, section_id, permission_key)
);

CREATE INDEX idx_user_perm_overrides_user_section
  ON public.user_permission_overrides (user_id, section_id);

CREATE TRIGGER trg_user_permission_overrides_updated_at
  BEFORE UPDATE ON public.user_permission_overrides
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 12. Enable & force RLS immediately so no table is ever exposed before policies are applied
ALTER TABLE public.academic_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_terms FORCE ROW LEVEL SECURITY;

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sections FORCE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students FORCE ROW LEVEL SECURITY;

ALTER TABLE public.student_section_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_section_enrollments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permission_overrides FORCE ROW LEVEL SECURITY;

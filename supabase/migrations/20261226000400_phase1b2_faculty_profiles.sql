-- Phase 1B-2: faculty_profiles and current_faculty_id()
-- Drafting only: do not apply or run against any database without review.

-- 1. faculty_profiles
CREATE TABLE public.faculty_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  employee_code text NOT NULL UNIQUE,
  status public.user_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_faculty_profiles_status ON public.faculty_profiles (status);

CREATE TRIGGER trg_faculty_profiles_updated_at
  BEFORE UPDATE ON public.faculty_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enable & force RLS immediately so the table is default-deny
ALTER TABLE public.faculty_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculty_profiles FORCE ROW LEVEL SECURITY;

-- Explicit minimal grants (no service_role grant needed in Phase 1B-2)
REVOKE ALL ON public.faculty_profiles FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.faculty_profiles TO authenticated;

-- 2. current_faculty_id() helper
CREATE OR REPLACE FUNCTION public.current_faculty_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT fp.id
  FROM public.faculty_profiles fp
  JOIN public.profiles p ON p.id = fp.profile_id
  WHERE fp.profile_id = auth.uid()
    AND p.status = 'active'
    AND fp.status = 'active'
  LIMIT 1;
$$;

ALTER FUNCTION public.current_faculty_id() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.current_faculty_id() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_faculty_id() TO authenticated;

-- 3. RLS policies on faculty_profiles
CREATE POLICY faculty_profiles_select ON public.faculty_profiles
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (
      profile_id = auth.uid()
      AND status = 'active'
      AND public.is_active_user()
    )
  );

CREATE POLICY faculty_profiles_insert ON public.faculty_profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY faculty_profiles_update ON public.faculty_profiles
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY faculty_profiles_delete ON public.faculty_profiles
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

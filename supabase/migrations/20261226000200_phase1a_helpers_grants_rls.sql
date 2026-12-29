-- Phase 1A: Helpers, Explicit Grants, Default Privileges & RLS Policies
-- Drafting only: do not run against production.

-- 1. Schema privileges & default-deny baseline
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- 2. SECURITY DEFINER helper functions (owned by postgres, fixed search_path, bound to auth.uid())
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.status = 'active'
  );
$$;

ALTER FUNCTION public.is_active_user() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_main_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_active_user()
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.role = 'main_admin'
    );
$$;

ALTER FUNCTION public.is_main_admin() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_main_admin() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_main_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_cr_for_section(p_section_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_section_id IS NOT NULL
    AND public.is_active_user()
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.role = 'cr_admin'
        AND ur.scope_section_id = p_section_id
    );
$$;

ALTER FUNCTION public.is_cr_for_section(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_cr_for_section(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_cr_for_section(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_section_permission(p_section_id uuid, p_perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_section_id IS NULL OR p_perm IS NULL OR NOT public.is_cr_for_section(p_section_id) THEN false
    WHEN EXISTS (
      SELECT 1
      FROM public.user_permission_overrides upo
      WHERE upo.user_id = auth.uid()
        AND upo.section_id = p_section_id
        AND upo.permission_key = p_perm
    ) THEN (
      SELECT upo.is_granted
      FROM public.user_permission_overrides upo
      WHERE upo.user_id = auth.uid()
        AND upo.section_id = p_section_id
        AND upo.permission_key = p_perm
      LIMIT 1
    )
    ELSE EXISTS (
      SELECT 1
      FROM public.role_permissions rp
      WHERE rp.role = 'cr_admin'
        AND rp.permission_key = p_perm
    )
  END;
$$;

ALTER FUNCTION public.has_section_permission(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.has_section_permission(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_section_permission(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.current_student_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id
  FROM public.students s
  JOIN public.profiles p ON p.id = s.profile_id
  WHERE s.profile_id = auth.uid()
    AND p.status = 'active'
    AND s.status = 'active'
  LIMIT 1;
$$;

ALTER FUNCTION public.current_student_id() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.current_student_id() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_student_id() TO authenticated;

CREATE OR REPLACE FUNCTION public.current_active_section_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT e.section_id
  FROM public.student_section_enrollments e
  JOIN public.academic_terms t ON t.id = e.academic_term_id
  WHERE e.student_id = public.current_student_id()
    AND e.status = 'active'
    AND t.is_active = true
  LIMIT 1;
$$;

ALTER FUNCTION public.current_active_section_id() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.current_active_section_id() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_active_section_id() TO authenticated;

CREATE OR REPLACE FUNCTION public.has_historical_enrollment(p_section_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_section_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.student_section_enrollments e
      JOIN public.academic_terms t ON t.id = e.academic_term_id
      WHERE e.student_id = public.current_student_id()
        AND e.section_id = p_section_id
        AND (
          e.status = 'completed'
          OR (e.status = 'active' AND t.is_active = true)
        )
    );
$$;

ALTER FUNCTION public.has_historical_enrollment(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.has_historical_enrollment(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_historical_enrollment(uuid) TO authenticated;

-- 3. Explicit per-table grants for authenticated (gated by RLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.academic_terms TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.departments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sections TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.students TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_section_enrollments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_roles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.role_permissions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_permission_overrides TO authenticated;

-- profiles: no DELETE for authenticated; UPDATE restricted to safe profile columns
GRANT SELECT, INSERT ON public.profiles TO authenticated;
GRANT UPDATE (display_name, phone, avatar_path) ON public.profiles TO authenticated;

-- 4. Explicit minimal grants for service_role (server-only privileged operations)
GRANT SELECT, UPDATE (is_active) ON public.academic_terms TO service_role;
GRANT SELECT ON public.sections TO service_role;
GRANT SELECT, UPDATE (status) ON public.profiles TO service_role;
GRANT SELECT ON public.students TO service_role;
GRANT SELECT, INSERT, UPDATE (status, ends_on, transfer_reason) ON public.student_section_enrollments TO service_role;
GRANT SELECT ON public.user_roles TO service_role;

-- 5. RLS Policies (ENABLE & FORCE ROW LEVEL SECURITY already applied in 20261226000100)

-- academic_terms
CREATE POLICY academic_terms_select ON public.academic_terms
  FOR SELECT TO authenticated
  USING (public.is_active_user());

CREATE POLICY academic_terms_insert ON public.academic_terms
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY academic_terms_update ON public.academic_terms
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY academic_terms_delete ON public.academic_terms
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- departments
CREATE POLICY departments_select ON public.departments
  FOR SELECT TO authenticated
  USING (public.is_active_user());

CREATE POLICY departments_insert ON public.departments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY departments_update ON public.departments
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY departments_delete ON public.departments
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- role_permissions
CREATE POLICY role_permissions_select ON public.role_permissions
  FOR SELECT TO authenticated
  USING (public.is_active_user());

CREATE POLICY role_permissions_insert ON public.role_permissions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY role_permissions_update ON public.role_permissions
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY role_permissions_delete ON public.role_permissions
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- sections
CREATE POLICY sections_select ON public.sections
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_cr_for_section(id)
    OR public.has_historical_enrollment(id)
  );

CREATE POLICY sections_insert ON public.sections
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY sections_update ON public.sections
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY sections_delete ON public.sections
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- profiles
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (id = auth.uid() AND public.is_active_user())
    OR EXISTS (
      SELECT 1
      FROM public.students st
      JOIN public.student_section_enrollments e ON e.student_id = st.id
      JOIN public.academic_terms t ON t.id = e.academic_term_id
      WHERE st.profile_id = profiles.id
        AND e.status = 'active'
        AND t.is_active = true
        AND public.has_section_permission(e.section_id, 'section.view_roster')
    )
  );

CREATE POLICY profiles_insert ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY profiles_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (id = auth.uid() AND public.is_active_user())
  )
  WITH CHECK (
    public.is_main_admin()
    OR (id = auth.uid() AND public.is_active_user())
  );

-- students
CREATE POLICY students_select ON public.students
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (profile_id = auth.uid() AND public.is_active_user())
    OR EXISTS (
      SELECT 1
      FROM public.student_section_enrollments e
      JOIN public.academic_terms t ON t.id = e.academic_term_id
      WHERE e.student_id = students.id
        AND e.status = 'active'
        AND t.is_active = true
        AND public.has_section_permission(e.section_id, 'section.view_roster')
    )
  );

CREATE POLICY students_insert ON public.students
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY students_update ON public.students
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY students_delete ON public.students
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- student_section_enrollments
CREATE POLICY enrollments_select ON public.student_section_enrollments
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (student_id = public.current_student_id() AND public.is_active_user())
    OR (
      status = 'active'
      AND EXISTS (
        SELECT 1
        FROM public.academic_terms t
        WHERE t.id = student_section_enrollments.academic_term_id
          AND t.is_active = true
      )
      AND public.has_section_permission(section_id, 'section.view_roster')
    )
  );

CREATE POLICY enrollments_insert ON public.student_section_enrollments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY enrollments_update ON public.student_section_enrollments
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY enrollments_delete ON public.student_section_enrollments
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- user_roles
CREATE POLICY user_roles_select ON public.user_roles
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (user_id = auth.uid() AND public.is_active_user())
  );

CREATE POLICY user_roles_insert ON public.user_roles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY user_roles_update ON public.user_roles
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY user_roles_delete ON public.user_roles
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- user_permission_overrides
CREATE POLICY user_perm_overrides_select ON public.user_permission_overrides
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (
      user_id = auth.uid()
      AND public.is_active_user()
      AND public.is_cr_for_section(section_id)
    )
  );

CREATE POLICY user_perm_overrides_insert ON public.user_permission_overrides
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY user_perm_overrides_update ON public.user_permission_overrides
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY user_perm_overrides_delete ON public.user_permission_overrides
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

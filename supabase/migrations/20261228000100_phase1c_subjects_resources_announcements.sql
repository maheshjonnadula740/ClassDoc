-- Phase 1C: Subjects, Subject Offerings, Faculty Assignments, Syllabus, Modules, Materials & Announcements
-- Apply only against local Supabase stack during Phase 1C validation.

-- 1. Enum
CREATE TYPE public.publish_status AS ENUM ('draft', 'published', 'archived');

-- 2. subjects (reusable across academic terms)
CREATE TABLE public.subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_subjects_department_id ON public.subjects (department_id);

CREATE TRIGGER trg_subjects_updated_at
  BEFORE UPDATE ON public.subjects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects FORCE ROW LEVEL SECURITY;

-- 3. subject_offerings (connects subjects to sections and academic terms)
CREATE TABLE public.subject_offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_subject_offerings_section_term
    FOREIGN KEY (section_id, academic_term_id)
    REFERENCES public.sections(id, academic_term_id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_subject_offerings_unique UNIQUE (subject_id, section_id, academic_term_id)
);

CREATE INDEX idx_subject_offerings_section_term
  ON public.subject_offerings (section_id, academic_term_id);

CREATE TRIGGER trg_subject_offerings_updated_at
  BEFORE UPDATE ON public.subject_offerings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.subject_offerings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subject_offerings FORCE ROW LEVEL SECURITY;

-- 4. faculty_subject_assignments
CREATE TABLE public.faculty_subject_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id uuid NOT NULL REFERENCES public.faculty_profiles(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL,
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_fsa_subject_offering
    FOREIGN KEY (subject_id, section_id, academic_term_id)
    REFERENCES public.subject_offerings(subject_id, section_id, academic_term_id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_faculty_subject_assignment UNIQUE (faculty_id, subject_id, section_id, academic_term_id)
);

CREATE INDEX idx_fsa_faculty_id ON public.faculty_subject_assignments (faculty_id);
CREATE INDEX idx_fsa_offering ON public.faculty_subject_assignments (subject_id, section_id, academic_term_id);

CREATE TRIGGER trg_faculty_subject_assignments_updated_at
  BEFORE UPDATE ON public.faculty_subject_assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.faculty_subject_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculty_subject_assignments FORCE ROW LEVEL SECURITY;

-- 5. syllabus_versions
CREATE TABLE public.syllabus_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_offering_id uuid NOT NULL REFERENCES public.subject_offerings(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  file_path text,
  status public.publish_status NOT NULL DEFAULT 'draft',
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_syllabus_offering_version UNIQUE (subject_offering_id, version)
);

CREATE UNIQUE INDEX uq_syllabus_single_published
  ON public.syllabus_versions (subject_offering_id)
  WHERE status = 'published';

CREATE INDEX idx_syllabus_versions_offering ON public.syllabus_versions (subject_offering_id);

CREATE TRIGGER trg_syllabus_versions_updated_at
  BEFORE UPDATE ON public.syllabus_versions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.syllabus_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.syllabus_versions FORCE ROW LEVEL SECURITY;

-- 6. modules
CREATE TABLE public.modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  syllabus_version_id uuid REFERENCES public.syllabus_versions(id) ON DELETE RESTRICT,
  module_number integer NOT NULL CHECK (module_number > 0),
  title text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_modules_subject_number UNIQUE (subject_id, module_number),
  CONSTRAINT uq_modules_id_subject UNIQUE (id, subject_id)
);

CREATE INDEX idx_modules_syllabus_version ON public.modules (syllabus_version_id);

CREATE TRIGGER trg_modules_updated_at
  BEFORE UPDATE ON public.modules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modules FORCE ROW LEVEL SECURITY;

-- 7. materials
CREATE TABLE public.materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  academic_term_id uuid NOT NULL REFERENCES public.academic_terms(id) ON DELETE RESTRICT,
  module_id uuid,
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text,
  file_path text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  status public.publish_status NOT NULL DEFAULT 'draft',
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_materials_module_subject
    FOREIGN KEY (module_id, subject_id)
    REFERENCES public.modules(id, subject_id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_materials_id_subject_term UNIQUE (id, subject_id, academic_term_id)
);

CREATE INDEX idx_materials_subject_term ON public.materials (subject_id, academic_term_id);
CREATE INDEX idx_materials_uploaded_by ON public.materials (uploaded_by);
CREATE INDEX idx_materials_status ON public.materials (status);

CREATE TRIGGER trg_materials_updated_at
  BEFORE UPDATE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materials FORCE ROW LEVEL SECURITY;

-- 8. material_section_targets
CREATE TABLE public.material_section_targets (
  material_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (material_id, section_id),
  CONSTRAINT fk_mst_material
    FOREIGN KEY (material_id, subject_id, academic_term_id)
    REFERENCES public.materials(id, subject_id, academic_term_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_mst_subject_offering
    FOREIGN KEY (subject_id, section_id, academic_term_id)
    REFERENCES public.subject_offerings(subject_id, section_id, academic_term_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_mst_section_term ON public.material_section_targets (section_id, academic_term_id);
CREATE INDEX idx_mst_offering ON public.material_section_targets (subject_id, section_id, academic_term_id);

ALTER TABLE public.material_section_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.material_section_targets FORCE ROW LEVEL SECURITY;

-- 9. announcements
CREATE TABLE public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_term_id uuid NOT NULL REFERENCES public.academic_terms(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title text NOT NULL,
  body text NOT NULL,
  is_global boolean NOT NULL DEFAULT false,
  status public.publish_status NOT NULL DEFAULT 'draft',
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_announcements_id_term UNIQUE (id, academic_term_id)
);

CREATE INDEX idx_announcements_term_status ON public.announcements (academic_term_id, status);
CREATE INDEX idx_announcements_created_by ON public.announcements (created_by);

CREATE TRIGGER trg_announcements_updated_at
  BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements FORCE ROW LEVEL SECURITY;

-- 10. announcement_section_targets
CREATE TABLE public.announcement_section_targets (
  announcement_id uuid NOT NULL,
  section_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, section_id),
  CONSTRAINT fk_ast_announcement
    FOREIGN KEY (announcement_id, academic_term_id)
    REFERENCES public.announcements(id, academic_term_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ast_section_term
    FOREIGN KEY (section_id, academic_term_id)
    REFERENCES public.sections(id, academic_term_id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_ann_targets_section_term ON public.announcement_section_targets (section_id, academic_term_id);

ALTER TABLE public.announcement_section_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_section_targets FORCE ROW LEVEL SECURITY;

-- 11. Anti-forgery actor attribution trigger for syllabus_versions, materials, announcements
CREATE OR REPLACE FUNCTION public.set_created_or_uploaded_by()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF TG_TABLE_NAME = 'materials' THEN
      NEW.uploaded_by := auth.uid();
    ELSE
      NEW.created_by := auth.uid();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.set_created_or_uploaded_by() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_created_or_uploaded_by() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_syllabus_versions_actor
  BEFORE INSERT ON public.syllabus_versions
  FOR EACH ROW EXECUTE FUNCTION public.set_created_or_uploaded_by();

CREATE TRIGGER trg_materials_actor
  BEFORE INSERT ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.set_created_or_uploaded_by();

CREATE TRIGGER trg_announcements_actor
  BEFORE INSERT ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.set_created_or_uploaded_by();

-- 12. SECURITY DEFINER faculty & permission helpers
CREATE OR REPLACE FUNCTION public.is_assigned_faculty(p_subject_id uuid, p_section_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_subject_id IS NOT NULL
    AND p_section_id IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.faculty_subject_assignments fsa
      JOIN public.academic_terms t ON t.id = fsa.academic_term_id
      WHERE fsa.faculty_id = public.current_faculty_id()
        AND fsa.subject_id = p_subject_id
        AND fsa.section_id = p_section_id
        AND t.is_active = true
    );
$$;

ALTER FUNCTION public.is_assigned_faculty(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assigned_faculty(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_faculty(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_assigned_faculty_for_subject(p_subject_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_subject_id IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.faculty_subject_assignments fsa
      JOIN public.academic_terms t ON t.id = fsa.academic_term_id
      WHERE fsa.faculty_id = public.current_faculty_id()
        AND fsa.subject_id = p_subject_id
        AND t.is_active = true
    );
$$;

ALTER FUNCTION public.is_assigned_faculty_for_subject(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assigned_faculty_for_subject(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_faculty_for_subject(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_assigned_faculty_in_section(p_section_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_section_id IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.faculty_subject_assignments fsa
      JOIN public.academic_terms t ON t.id = fsa.academic_term_id
      WHERE fsa.faculty_id = public.current_faculty_id()
        AND fsa.section_id = p_section_id
        AND t.is_active = true
    );
$$;

ALTER FUNCTION public.is_assigned_faculty_in_section(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_assigned_faculty_in_section(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_faculty_in_section(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_faculty_permission(p_perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_perm IS NOT NULL
    AND public.current_faculty_id() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.role_permissions rp
      WHERE rp.role = 'faculty'
        AND rp.permission_key = p_perm
    );
$$;

ALTER FUNCTION public.has_faculty_permission(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.has_faculty_permission(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_faculty_permission(text) TO authenticated;

-- Parent-lookup helpers to prevent mutual RLS recursion between materials/announcements and their target tables
CREATE OR REPLACE FUNCTION public.is_material_published(p_material_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_material_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.materials m
      WHERE m.id = p_material_id AND m.status = 'published'
    );
$$;

ALTER FUNCTION public.is_material_published(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_material_published(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_material_published(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_material_uploader(p_material_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_material_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.materials m
      WHERE m.id = p_material_id AND m.uploaded_by = auth.uid()
    );
$$;

ALTER FUNCTION public.is_material_uploader(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_material_uploader(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_material_uploader(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_announcement_published(p_announcement_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_announcement_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.announcements a
      WHERE a.id = p_announcement_id AND a.status = 'published'
    );
$$;

ALTER FUNCTION public.is_announcement_published(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_announcement_published(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_announcement_published(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_announcement_editable_by_caller(p_announcement_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_announcement_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.announcements a
      WHERE a.id = p_announcement_id
        AND a.created_by = auth.uid()
        AND a.is_global = false
    );
$$;

ALTER FUNCTION public.is_announcement_editable_by_caller(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_announcement_editable_by_caller(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_announcement_editable_by_caller(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_announcement_author(p_announcement_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_announcement_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.announcements a
      WHERE a.id = p_announcement_id AND a.created_by = auth.uid()
    );
$$;

ALTER FUNCTION public.is_announcement_author(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_announcement_author(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_announcement_author(uuid) TO authenticated;

-- 13. Explicit REVOKE & minimal GRANTs for all 9 new tables
REVOKE ALL ON public.subjects FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.subject_offerings FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.faculty_subject_assignments FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.syllabus_versions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.modules FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.materials FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.material_section_targets FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.announcements FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.announcement_section_targets FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.subjects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subject_offerings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.faculty_subject_assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.syllabus_versions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.materials TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.material_section_targets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.announcements TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.announcement_section_targets TO authenticated;

-- 14. Update Phase 1A/1B SELECT policies to include assigned faculty & section faculty visibility
DROP POLICY IF EXISTS sections_select ON public.sections;
CREATE POLICY sections_select ON public.sections
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_cr_for_section(id)
    OR public.has_historical_enrollment(id)
    OR public.is_assigned_faculty_in_section(id)
  );

DROP POLICY IF EXISTS faculty_profiles_select ON public.faculty_profiles;
CREATE POLICY faculty_profiles_select ON public.faculty_profiles
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (
      profile_id = auth.uid()
      AND status = 'active'
      AND public.is_active_user()
    )
    OR (
      status = 'active'
      AND public.is_active_user()
      AND EXISTS (
        SELECT 1
        FROM public.faculty_subject_assignments fsa
        WHERE fsa.faculty_id = faculty_profiles.id
          AND (
            public.is_cr_for_section(fsa.section_id)
            OR public.has_historical_enrollment(fsa.section_id)
          )
      )
    )
  );

DROP POLICY IF EXISTS profiles_select ON public.profiles;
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
        AND (
          public.has_section_permission(e.section_id, 'section.view_roster')
          OR public.is_assigned_faculty_in_section(e.section_id)
        )
    )
  );

DROP POLICY IF EXISTS students_select ON public.students;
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
        AND (
          public.has_section_permission(e.section_id, 'section.view_roster')
          OR public.is_assigned_faculty_in_section(e.section_id)
        )
    )
  );

DROP POLICY IF EXISTS enrollments_select ON public.student_section_enrollments;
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
      AND (
        public.has_section_permission(section_id, 'section.view_roster')
        OR public.is_assigned_faculty_in_section(section_id)
      )
    )
  );

-- 15. RLS policies for Phase 1C tables

-- subjects
CREATE POLICY subjects_select ON public.subjects
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty_for_subject(id)
    OR EXISTS (
      SELECT 1
      FROM public.subject_offerings so
      WHERE so.subject_id = subjects.id
        AND (
          public.is_cr_for_section(so.section_id)
          OR public.has_historical_enrollment(so.section_id)
        )
    )
  );

CREATE POLICY subjects_insert ON public.subjects
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY subjects_update ON public.subjects
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY subjects_delete ON public.subjects
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- subject_offerings
CREATE POLICY subject_offerings_select ON public.subject_offerings
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty(subject_id, section_id)
    OR public.is_cr_for_section(section_id)
    OR public.has_historical_enrollment(section_id)
  );

CREATE POLICY subject_offerings_insert ON public.subject_offerings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY subject_offerings_update ON public.subject_offerings
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY subject_offerings_delete ON public.subject_offerings
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- faculty_subject_assignments
CREATE POLICY fsa_select ON public.faculty_subject_assignments
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (faculty_id = public.current_faculty_id() AND public.is_active_user())
    OR public.is_cr_for_section(section_id)
    OR public.has_historical_enrollment(section_id)
  );

CREATE POLICY fsa_insert ON public.faculty_subject_assignments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_main_admin());

CREATE POLICY fsa_update ON public.faculty_subject_assignments
  FOR UPDATE TO authenticated
  USING (public.is_main_admin())
  WITH CHECK (public.is_main_admin());

CREATE POLICY fsa_delete ON public.faculty_subject_assignments
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- syllabus_versions
CREATE POLICY syllabus_versions_select ON public.syllabus_versions
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR EXISTS (
      SELECT 1
      FROM public.subject_offerings so
      WHERE so.id = syllabus_versions.subject_offering_id
        AND (
          public.is_assigned_faculty(so.subject_id, so.section_id)
          OR public.is_cr_for_section(so.section_id)
          OR (status = 'published' AND public.has_historical_enrollment(so.section_id))
        )
    )
  );

CREATE POLICY syllabus_versions_insert ON public.syllabus_versions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.manage_subjects')
      AND EXISTS (
        SELECT 1
        FROM public.subject_offerings so
        WHERE so.id = subject_offering_id
          AND public.is_assigned_faculty(so.subject_id, so.section_id)
      )
    )
  );

CREATE POLICY syllabus_versions_update ON public.syllabus_versions
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.manage_subjects')
      AND EXISTS (
        SELECT 1
        FROM public.subject_offerings so
        WHERE so.id = syllabus_versions.subject_offering_id
          AND public.is_assigned_faculty(so.subject_id, so.section_id)
      )
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.manage_subjects')
      AND EXISTS (
        SELECT 1
        FROM public.subject_offerings so
        WHERE so.id = subject_offering_id
          AND public.is_assigned_faculty(so.subject_id, so.section_id)
      )
    )
  );

CREATE POLICY syllabus_versions_delete ON public.syllabus_versions
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- modules
CREATE POLICY modules_select ON public.modules
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty_for_subject(subject_id)
    OR EXISTS (
      SELECT 1
      FROM public.subject_offerings so
      WHERE so.subject_id = modules.subject_id
        AND (
          public.is_cr_for_section(so.section_id)
          OR public.has_historical_enrollment(so.section_id)
        )
    )
  );

CREATE POLICY modules_insert ON public.modules
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.manage_subjects')
      AND public.is_assigned_faculty_for_subject(subject_id)
    )
  );

CREATE POLICY modules_update ON public.modules
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.manage_subjects')
      AND public.is_assigned_faculty_for_subject(subject_id)
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.manage_subjects')
      AND public.is_assigned_faculty_for_subject(subject_id)
    )
  );

CREATE POLICY modules_delete ON public.modules
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- materials
CREATE POLICY materials_select ON public.materials
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (uploaded_by = auth.uid() AND public.is_assigned_faculty_for_subject(subject_id))
    OR EXISTS (
      SELECT 1
      FROM public.material_section_targets mst
      WHERE mst.material_id = materials.id
        AND (
          public.is_assigned_faculty(mst.subject_id, mst.section_id)
          OR (status = 'published' AND public.has_historical_enrollment(mst.section_id))
          OR (
            public.is_cr_for_section(mst.section_id)
            AND (status = 'published' OR public.has_section_permission(mst.section_id, 'section.manage_materials'))
          )
        )
    )
  );

CREATE POLICY materials_insert ON public.materials
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.publish_materials')
      AND public.is_assigned_faculty_for_subject(subject_id)
      AND EXISTS (
        SELECT 1 FROM public.academic_terms t
        WHERE t.id = academic_term_id AND t.is_active = true
      )
    )
  );

CREATE POLICY materials_update ON public.materials
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      uploaded_by = auth.uid()
      AND public.has_faculty_permission('faculty.publish_materials')
      AND public.is_assigned_faculty_for_subject(subject_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.material_section_targets mst
      WHERE mst.material_id = materials.id
        AND public.has_section_permission(mst.section_id, 'section.manage_materials')
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      uploaded_by = auth.uid()
      AND public.has_faculty_permission('faculty.publish_materials')
      AND public.is_assigned_faculty_for_subject(subject_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.material_section_targets mst
      WHERE mst.material_id = materials.id
        AND public.has_section_permission(mst.section_id, 'section.manage_materials')
    )
  );

CREATE POLICY materials_delete ON public.materials
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      uploaded_by = auth.uid()
      AND public.has_faculty_permission('faculty.publish_materials')
      AND public.is_assigned_faculty_for_subject(subject_id)
    )
  );

-- material_section_targets
CREATE POLICY mst_select ON public.material_section_targets
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR public.is_assigned_faculty(subject_id, section_id)
    OR public.is_cr_for_section(section_id)
    OR (
      public.has_historical_enrollment(section_id)
      AND public.is_material_published(material_id)
    )
  );

CREATE POLICY mst_insert ON public.material_section_targets
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.publish_materials')
      AND public.is_assigned_faculty(subject_id, section_id)
      AND public.is_material_uploader(material_id)
    )
  );

CREATE POLICY mst_delete ON public.material_section_targets
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      public.has_faculty_permission('faculty.publish_materials')
      AND public.is_assigned_faculty(subject_id, section_id)
      AND public.is_material_uploader(material_id)
    )
  );

-- announcements
CREATE POLICY announcements_select ON public.announcements
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (created_by = auth.uid() AND public.is_active_user())
    OR (is_global = true AND status = 'published' AND public.is_active_user())
    OR EXISTS (
      SELECT 1
      FROM public.announcement_section_targets ast
      WHERE ast.announcement_id = announcements.id
        AND (
          (status = 'published' AND public.has_historical_enrollment(ast.section_id))
          OR (status = 'published' AND public.is_assigned_faculty_in_section(ast.section_id))
          OR (
            public.is_cr_for_section(ast.section_id)
            AND (status = 'published' OR public.has_section_permission(ast.section_id, 'section.manage_announcements'))
          )
        )
    )
  );

CREATE POLICY announcements_insert ON public.announcements
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      is_global = false
      AND public.is_active_user()
      AND (
        public.current_faculty_id() IS NOT NULL
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          WHERE ur.user_id = auth.uid()
            AND ur.role = 'cr_admin'
            AND public.has_section_permission(ur.scope_section_id, 'section.manage_announcements')
        )
      )
      AND EXISTS (
        SELECT 1 FROM public.academic_terms t
        WHERE t.id = academic_term_id AND t.is_active = true
      )
    )
  );

CREATE POLICY announcements_update ON public.announcements
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      is_global = false
      AND created_by = auth.uid()
      AND public.is_active_user()
      AND (
        public.current_faculty_id() IS NOT NULL
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          WHERE ur.user_id = auth.uid()
            AND ur.role = 'cr_admin'
            AND public.has_section_permission(ur.scope_section_id, 'section.manage_announcements')
        )
      )
    )
  )
  WITH CHECK (
    public.is_main_admin()
    OR (
      is_global = false
      AND created_by = auth.uid()
      AND public.is_active_user()
    )
  );

CREATE POLICY announcements_delete ON public.announcements
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      is_global = false
      AND created_by = auth.uid()
      AND status = 'draft'
      AND public.is_active_user()
    )
  );

-- announcement_section_targets
CREATE POLICY ast_select ON public.announcement_section_targets
  FOR SELECT TO authenticated
  USING (
    public.is_main_admin()
    OR (public.is_announcement_author(announcement_id) AND public.is_active_user())
    OR public.is_assigned_faculty_in_section(section_id)
    OR public.is_cr_for_section(section_id)
    OR (
      public.has_historical_enrollment(section_id)
      AND public.is_announcement_published(announcement_id)
    )
  );

CREATE POLICY ast_insert ON public.announcement_section_targets
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR (
      public.is_announcement_editable_by_caller(announcement_id)
      AND (
        public.is_assigned_faculty_in_section(section_id)
        OR public.has_section_permission(section_id, 'section.manage_announcements')
      )
    )
  );

CREATE POLICY ast_delete ON public.announcement_section_targets
  FOR DELETE TO authenticated
  USING (
    public.is_main_admin()
    OR (
      public.is_announcement_editable_by_caller(announcement_id)
      AND (
        public.is_assigned_faculty_in_section(section_id)
        OR public.has_section_permission(section_id, 'section.manage_announcements')
      )
    )
  );

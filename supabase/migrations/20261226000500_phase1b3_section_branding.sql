-- Phase 1B-3: section_branding, get_public_section_branding RPC, audit trigger & section-branding Storage bucket
-- Drafting only: do not apply or run against any database without review.

-- 1. section_branding table
CREATE TABLE public.section_branding (
  section_id uuid PRIMARY KEY REFERENCES public.sections(id) ON DELETE RESTRICT,
  banner_path text,
  logo_path text,
  accent_color text,
  welcome_message text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT section_branding_accent_color_chk CHECK (
    accent_color IS NULL OR accent_color ~ '^#[0-9A-Fa-f]{6}$'
  ),
  CONSTRAINT section_branding_welcome_message_chk CHECK (
    welcome_message IS NULL OR char_length(welcome_message) <= 500
  ),
  CONSTRAINT section_branding_banner_path_chk CHECK (
    banner_path IS NULL
    OR (
      banner_path ~ ('^' || section_id::text || '/[^/]+$')
      AND split_part(banner_path, '/', 2) NOT IN ('.', '..')
    )
  ),
  CONSTRAINT section_branding_logo_path_chk CHECK (
    logo_path IS NULL
    OR (
      logo_path ~ ('^' || section_id::text || '/[^/]+$')
      AND split_part(logo_path, '/', 2) NOT IN ('.', '..')
    )
  )
);

CREATE TRIGGER trg_section_branding_updated_at
  BEFORE UPDATE ON public.section_branding
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Anti-forgery updated_by trigger
CREATE OR REPLACE FUNCTION public.set_section_branding_updated_by()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.set_section_branding_updated_by() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_section_branding_updated_by() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_section_branding_updated_by
  BEFORE INSERT OR UPDATE ON public.section_branding
  FOR EACH ROW EXECUTE FUNCTION public.set_section_branding_updated_by();

-- 3. Fail-closed audit trigger on section_branding
CREATE OR REPLACE FUNCTION public.audit_section_branding_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_type public.audit_actor_type;
  v_action text;
  v_section_id uuid;
  v_before jsonb := NULL;
  v_after jsonb := NULL;
BEGIN
  IF v_actor_id IS NOT NULL THEN
    v_actor_type := 'user'::public.audit_actor_type;
  ELSE
    v_actor_type := 'system'::public.audit_actor_type;
    v_actor_id := NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_action := 'section_branding.created';
    v_section_id := NEW.section_id;
    v_after := jsonb_build_object(
      'section_id', NEW.section_id,
      'banner_path', NEW.banner_path,
      'logo_path', NEW.logo_path,
      'accent_color', NEW.accent_color,
      'welcome_message', NEW.welcome_message
    );
  ELSIF TG_OP = 'UPDATE' THEN
    v_action := 'section_branding.updated';
    v_section_id := NEW.section_id;
    v_before := jsonb_build_object(
      'section_id', OLD.section_id,
      'banner_path', OLD.banner_path,
      'logo_path', OLD.logo_path,
      'accent_color', OLD.accent_color,
      'welcome_message', OLD.welcome_message
    );
    v_after := jsonb_build_object(
      'section_id', NEW.section_id,
      'banner_path', NEW.banner_path,
      'logo_path', NEW.logo_path,
      'accent_color', NEW.accent_color,
      'welcome_message', NEW.welcome_message
    );
  ELSIF TG_OP = 'DELETE' THEN
    v_action := 'section_branding.deleted';
    v_section_id := OLD.section_id;
    v_before := jsonb_build_object(
      'section_id', OLD.section_id,
      'banner_path', OLD.banner_path,
      'logo_path', OLD.logo_path,
      'accent_color', OLD.accent_color,
      'welcome_message', OLD.welcome_message
    );
  END IF;

  INSERT INTO public.audit_logs (
    actor_id,
    actor_type,
    action,
    entity_type,
    entity_id,
    section_id,
    before_json,
    after_json
  ) VALUES (
    v_actor_id,
    v_actor_type,
    v_action,
    'section_branding',
    v_section_id::text,
    v_section_id,
    v_before,
    v_after
  );

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.audit_section_branding_changes() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.audit_section_branding_changes() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_section_branding_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.section_branding
  FOR EACH ROW EXECUTE FUNCTION public.audit_section_branding_changes();

-- 4. Enable & force RLS + explicit grants on section_branding
ALTER TABLE public.section_branding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.section_branding FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.section_branding FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.section_branding TO authenticated;

CREATE POLICY section_branding_select ON public.section_branding
  FOR SELECT TO authenticated
  USING (public.is_active_user());

CREATE POLICY section_branding_insert ON public.section_branding
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_main_admin()
    OR public.has_section_permission(section_id, 'section.manage_branding')
  );

CREATE POLICY section_branding_update ON public.section_branding
  FOR UPDATE TO authenticated
  USING (
    public.is_main_admin()
    OR public.has_section_permission(section_id, 'section.manage_branding')
  )
  WITH CHECK (
    public.is_main_admin()
    OR public.has_section_permission(section_id, 'section.manage_branding')
  );

CREATE POLICY section_branding_delete ON public.section_branding
  FOR DELETE TO authenticated
  USING (public.is_main_admin());

-- 5. Pre-login public branding RPC
CREATE OR REPLACE FUNCTION public.get_public_section_branding(p_slug text)
RETURNS TABLE (
  section_id uuid,
  section_name text,
  section_slug text,
  accent_color text,
  welcome_message text,
  banner_path text,
  logo_path text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    s.id AS section_id,
    s.name AS section_name,
    s.slug AS section_slug,
    sb.accent_color,
    sb.welcome_message,
    sb.banner_path,
    sb.logo_path
  FROM public.sections s
  JOIN public.academic_terms t ON t.id = s.academic_term_id
  LEFT JOIN public.section_branding sb ON sb.section_id = s.id
  WHERE p_slug IN ('a', 'b', 'c')
    AND s.slug = p_slug
    AND s.is_active = true
    AND t.is_active = true
  LIMIT 1;
$$;

ALTER FUNCTION public.get_public_section_branding(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_public_section_branding(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_section_branding(text) TO anon, authenticated;

-- 6. section-branding Storage bucket (public for known-URL downloads; server-only writes)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'section-branding',
  'section-branding',
  true,
  2097152,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.storage_branding_section_id(p_name text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_name IS NOT NULL
      AND split_part(p_name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    THEN (split_part(p_name, '/', 1))::uuid
    ELSE NULL
  END;
$$;

ALTER FUNCTION public.storage_branding_section_id(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.storage_branding_section_id(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.storage_branding_section_id(text) TO authenticated;

-- Read-only listing policy for authenticated Main Admins and authorized CRs;
-- Zero authenticated/anon INSERT, UPDATE, or DELETE policies (server-only via service_role).
CREATE POLICY section_branding_objects_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'section-branding'
    AND (
      public.is_main_admin()
      OR public.has_section_permission(
        public.storage_branding_section_id(name),
        'section.manage_branding'
      )
    )
  );

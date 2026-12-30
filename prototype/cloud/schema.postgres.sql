-- ClassHub Lean PostgreSQL / Supabase Schema
-- Readable replacement for the 6,666-line baseline: 11 tables + clear RLS.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  semester text NOT NULL
);

CREATE TABLE users (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text UNIQUE NOT NULL,
  role text NOT NULL CHECK (role IN ('student', 'cr_admin', 'faculty', 'main_admin')),
  section_id uuid REFERENCES sections(id),
  roll_number text
);

CREATE TABLE subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  faculty_id uuid NOT NULL REFERENCES users(id)
);

CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  author_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE announcement_targets (
  announcement_id uuid NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  PRIMARY KEY (announcement_id, section_id)
);

CREATE TABLE materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('notes', 'slides', 'pdf', 'link')),
  url text NOT NULL, -- Cloudflare R2 / CDN URL
  uploaded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE material_targets (
  material_id uuid NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  PRIMARY KEY (material_id, section_id)
);

CREATE TABLE assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  title text NOT NULL,
  instructions text NOT NULL,
  max_marks integer NOT NULL CHECK (max_marks BETWEEN 1 AND 1000),
  due_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assignment_targets (
  assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  PRIMARY KEY (assignment_id, section_id)
);

CREATE TABLE submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer_text text NOT NULL,
  file_url text, -- Optional Cloudflare R2 submission object URL
  marks integer CHECK (marks >= 0),
  feedback text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  graded_at timestamptz,
  UNIQUE (assignment_id, student_id)
);

CREATE TABLE timetable_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  day text NOT NULL CHECK (day IN ('Mon', 'Tue', 'Wed', 'Thu', 'Fri')),
  start_time text NOT NULL,
  end_time text NOT NULL,
  room text NOT NULL
);

-- Lightweight CMS pages
CREATE TABLE cms_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  body text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft', 'published')),
  author_id uuid NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Minimal RLS examples (enable on all tables in production)
ALTER TABLE sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cms_pages ENABLE ROW LEVEL SECURITY;

CREATE POLICY sections_read ON sections FOR SELECT TO authenticated USING (true);
CREATE POLICY users_read_self ON users FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY cms_read_published ON cms_pages FOR SELECT TO authenticated USING (status = 'published');
CREATE POLICY submissions_read_own ON submissions FOR SELECT TO authenticated
  USING (student_id = auth.uid());

-- Enforce @vvitu.ac.in email domain at the database level on Supabase signup
CREATE OR REPLACE FUNCTION public.enforce_vvitu_email_domain()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF lower(NEW.email) NOT LIKE '%@vvitu.ac.in' THEN
    RAISE EXCEPTION 'Only @vvitu.ac.in email addresses are allowed.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_vvitu_email ON auth.users;
CREATE TRIGGER trg_enforce_vvitu_email
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.enforce_vvitu_email_domain();

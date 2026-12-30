-- ClassHub Lean TiDB / MySQL-Compatible Schema
-- Equivalent to schema.postgres.sql for serverless TiDB deployments.
-- Note: TiDB does not have Postgres RLS, so enforce access in prototype/auth.mjs (API layer).

CREATE TABLE sections (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  semester VARCHAR(64) NOT NULL
);

CREATE TABLE users (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  role ENUM('student', 'cr_admin', 'faculty', 'main_admin') NOT NULL,
  section_id VARCHAR(64),
  roll_number VARCHAR(32),
  FOREIGN KEY (section_id) REFERENCES sections(id)
);

CREATE TABLE subjects (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  faculty_id VARCHAR(64) NOT NULL,
  FOREIGN KEY (faculty_id) REFERENCES users(id)
);

CREATE TABLE announcements (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  author_id VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (author_id) REFERENCES users(id)
);

CREATE TABLE announcement_targets (
  announcement_id VARCHAR(64) NOT NULL,
  section_id VARCHAR(64) NOT NULL,
  PRIMARY KEY (announcement_id, section_id),
  FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE,
  FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
);

CREATE TABLE materials (
  id VARCHAR(64) PRIMARY KEY,
  subject_id VARCHAR(64) NOT NULL,
  title VARCHAR(200) NOT NULL,
  kind ENUM('notes', 'slides', 'pdf', 'link') NOT NULL,
  url VARCHAR(1024) NOT NULL,
  uploaded_by VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by) REFERENCES users(id)
);

CREATE TABLE material_targets (
  material_id VARCHAR(64) NOT NULL,
  section_id VARCHAR(64) NOT NULL,
  PRIMARY KEY (material_id, section_id),
  FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE,
  FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
);

CREATE TABLE assignments (
  id VARCHAR(64) PRIMARY KEY,
  subject_id VARCHAR(64) NOT NULL,
  title VARCHAR(200) NOT NULL,
  instructions TEXT NOT NULL,
  max_marks INT NOT NULL,
  due_at DATETIME NOT NULL,
  created_by VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE assignment_targets (
  assignment_id VARCHAR(64) NOT NULL,
  section_id VARCHAR(64) NOT NULL,
  PRIMARY KEY (assignment_id, section_id),
  FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
);

CREATE TABLE submissions (
  id VARCHAR(64) PRIMARY KEY,
  assignment_id VARCHAR(64) NOT NULL,
  student_id VARCHAR(64) NOT NULL,
  answer_text TEXT NOT NULL,
  file_url VARCHAR(1024),
  marks INT,
  feedback TEXT,
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  graded_at DATETIME,
  UNIQUE KEY uq_assignment_student (assignment_id, student_id),
  FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE timetable_entries (
  id VARCHAR(64) PRIMARY KEY,
  section_id VARCHAR(64) NOT NULL,
  subject_id VARCHAR(64) NOT NULL,
  day ENUM('Mon', 'Tue', 'Wed', 'Thu', 'Fri') NOT NULL,
  start_time VARCHAR(8) NOT NULL,
  end_time VARCHAR(8) NOT NULL,
  room VARCHAR(64) NOT NULL,
  FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE,
  FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
);

CREATE TABLE cms_pages (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(120) NOT NULL UNIQUE,
  title VARCHAR(200) NOT NULL,
  summary VARCHAR(400) NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  status ENUM('draft', 'published') NOT NULL,
  author_id VARCHAR(64) NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (author_id) REFERENCES users(id)
);

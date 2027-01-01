import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(password || ''), salt, 64);
  const key = Buffer.from(keyHex, 'hex');
  return derived.length === key.length && crypto.timingSafeEqual(derived, key);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.CLASSHUB_DB || path.join(__dirname, 'classhub.sqlite');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sections (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      semester TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student', 'cr_admin', 'faculty', 'main_admin')),
      section_id TEXT REFERENCES sections(id),
      roll_number TEXT
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      faculty_id TEXT NOT NULL REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      author_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcement_targets (
      announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
      section_id TEXT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      PRIMARY KEY (announcement_id, section_id)
    );

    CREATE TABLE IF NOT EXISTS materials (
      id TEXT PRIMARY KEY,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('notes', 'slides', 'pdf', 'link')),
      url TEXT NOT NULL,
      uploaded_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS material_targets (
      material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
      section_id TEXT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      PRIMARY KEY (material_id, section_id)
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      instructions TEXT NOT NULL,
      max_marks INTEGER NOT NULL CHECK (max_marks > 0),
      due_at TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assignment_targets (
      assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
      section_id TEXT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      PRIMARY KEY (assignment_id, section_id)
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      answer_text TEXT NOT NULL,
      marks INTEGER,
      feedback TEXT,
      submitted_at TEXT NOT NULL,
      graded_at TEXT,
      UNIQUE (assignment_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS timetable_entries (
      id TEXT PRIMARY KEY,
      section_id TEXT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      day TEXT NOT NULL CHECK (day IN ('Mon', 'Tue', 'Wed', 'Thu', 'Fri')),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      room TEXT NOT NULL
    );
  `);

  const existing = db.prepare('SELECT COUNT(*) AS count FROM sections').get();
  if (existing.count === 0) {
    seedDb();
  }
  ensureSectionCTimetable();
  ensurePasswordColumn();
}

function ensurePasswordColumn() {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('password_hash')) {
    db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT;');
  }
  const missing = db.prepare("SELECT id FROM users WHERE password_hash IS NULL OR password_hash = ''").all();
  if (missing.length > 0) {
    const upd = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
    for (const row of missing) {
      // Local demo password for studying auth flow; never use a shared default in production.
      upd.run(hashPassword('classhub123'), row.id);
    }
  }
}

function ensureSectionCTimetable() {
  const countC = db.prepare("SELECT COUNT(*) AS c FROM timetable_entries WHERE section_id = 'sec-c'").get().c;
  if (countC > 0) return;
  const insertTt = db.prepare(
    'INSERT OR IGNORE INTO timetable_entries (id, section_id, subject_id, day, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const secC = [
    ['Mon', '11:30', '12:30', 'sub-ml', '303'],
    ['Tue', '09:00', '10:00', 'sub-dbms', '303'],
    ['Wed', '11:30', '12:30', 'sub-nlp', '304'],
    ['Thu', '10:15', '11:15', 'sub-ml', '303'],
    ['Fri', '14:00', '15:00', 'sub-dbms', 'Lab 1'],
  ];
  secC.forEach(([day, start, end, sub, room], i) => insertTt.run(`tt-c-${i}`, 'sec-c', sub, day, start, end, room));
}

function seedDb() {
  const insertSection = db.prepare('INSERT INTO sections (id, slug, name, semester) VALUES (?, ?, ?, ?)');
  insertSection.run('sec-a', 'a', 'CSE (AI & ML) — Section A', 'Sem 5 · 2026');
  insertSection.run('sec-b', 'b', 'CSE (AI & ML) — Section B', 'Sem 5 · 2026');
  insertSection.run('sec-c', 'c', 'CSE (AI & ML) — Section C', 'Sem 5 · 2026');

  const insertUser = db.prepare(
    'INSERT INTO users (id, name, email, role, section_id, roll_number) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertUser.run('u-student-a', 'Ananya Reddy', 'ananya@classhub.edu', 'student', 'sec-a', '23AIML014');
  insertUser.run('u-student-b', 'Karthik Nair', 'karthik@classhub.edu', 'student', 'sec-b', '23AIML118');
  insertUser.run('u-cr-a', 'Rohan Verma', 'rohan.cr@classhub.edu', 'cr_admin', 'sec-a', '23AIML002');
  insertUser.run('u-faculty-1', 'Dr. Meera Rao', 'meera.rao@classhub.edu', 'faculty', null, null);
  insertUser.run('u-faculty-2', 'Prof. Arvind Iyer', 'arvind.iyer@classhub.edu', 'faculty', null, null);
  insertUser.run('u-admin', 'System Admin', 'admin@classhub.edu', 'main_admin', null, null);

  const insertSubject = db.prepare('INSERT INTO subjects (id, code, name, faculty_id) VALUES (?, ?, ?, ?)');
  insertSubject.run('sub-ml', 'AI301', 'Machine Learning', 'u-faculty-1');
  insertSubject.run('sub-dbms', 'CS302', 'Database Systems', 'u-faculty-2');
  insertSubject.run('sub-nlp', 'AI304', 'Natural Language Processing', 'u-faculty-1');

  const now = new Date();
  const daysFromNow = (d) => new Date(now.getTime() + d * 86400_000).toISOString();
  const daysAgo = (d) => new Date(now.getTime() - d * 86400_000).toISOString();

  const insertAnnouncement = db.prepare(
    'INSERT INTO announcements (id, title, body, author_id, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const insertAnnouncementTarget = db.prepare(
    'INSERT INTO announcement_targets (announcement_id, section_id) VALUES (?, ?)'
  );

  insertAnnouncement.run(
    'ann-1',
    'Mid-semester syllabus finalized',
    'Units 1 through 3 are included for Machine Learning and Database Systems. Updated slide decks are in Materials.',
    'u-faculty-1',
    daysAgo(2)
  );
  ['sec-a', 'sec-b', 'sec-c'].forEach((s) => insertAnnouncementTarget.run('ann-1', s));

  insertAnnouncement.run(
    'ann-2',
    'Section A lab moved to Room 402',
    'Thursday morning ML lab will be held in Room 402 instead of Lab 2 due to workstation maintenance.',
    'u-cr-a',
    daysAgo(1)
  );
  insertAnnouncementTarget.run('ann-2', 'sec-a');

  const insertMaterial = db.prepare(
    'INSERT INTO materials (id, subject_id, title, kind, url, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertMaterialTarget = db.prepare(
    'INSERT INTO material_targets (material_id, section_id) VALUES (?, ?)'
  );

  insertMaterial.run(
    'mat-1',
    'sub-ml',
    'Unit 2 — Bias, Variance & Regularization',
    'slides',
    'https://example.edu/ml/unit-2-slides.pdf',
    'u-faculty-1',
    daysAgo(4)
  );
  ['sec-a', 'sec-b', 'sec-c'].forEach((s) => insertMaterialTarget.run('mat-1', s));

  insertMaterial.run(
    'mat-2',
    'sub-dbms',
    'Indexing & B+ Trees Reference Sheet',
    'pdf',
    'https://example.edu/dbms/bplus-trees.pdf',
    'u-faculty-2',
    daysAgo(3)
  );
  ['sec-a', 'sec-b'].forEach((s) => insertMaterialTarget.run('mat-2', s));

  insertMaterial.run(
    'mat-3',
    'sub-nlp',
    'Tokenization & Attention Walkthrough',
    'notes',
    'https://example.edu/nlp/attention-notes',
    'u-faculty-1',
    daysAgo(1)
  );
  ['sec-a', 'sec-b', 'sec-c'].forEach((s) => insertMaterialTarget.run('mat-3', s));

  const insertAssignment = db.prepare(
    'INSERT INTO assignments (id, subject_id, title, instructions, max_marks, due_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertAssignmentTarget = db.prepare(
    'INSERT INTO assignment_targets (assignment_id, section_id) VALUES (?, ?)'
  );

  insertAssignment.run(
    'asg-1',
    'sub-ml',
    'Regularization Comparison Write-up',
    'Compare L1 and L2 regularization behavior on correlated features. Include a brief explanation of sparsity and coefficient shrinkage (150-300 words).',
    20,
    daysFromNow(3),
    'u-faculty-1',
    daysAgo(5)
  );
  ['sec-a', 'sec-b', 'sec-c'].forEach((s) => insertAssignmentTarget.run('asg-1', s));

  insertAssignment.run(
    'asg-2',
    'sub-dbms',
    'Query Plan Analysis',
    'Explain when a composite B-tree index is chosen over a sequential scan. Give one example where column order changes index usability.',
    15,
    daysFromNow(6),
    'u-faculty-2',
    daysAgo(2)
  );
  ['sec-a', 'sec-b'].forEach((s) => insertAssignmentTarget.run('asg-2', s));

  const insertSubmission = db.prepare(
    'INSERT INTO submissions (id, assignment_id, student_id, answer_text, marks, feedback, submitted_at, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertSubmission.run(
    'subm-1',
    'asg-1',
    'u-student-b',
    'L1 regularization adds an absolute-value penalty that drives weak or redundant feature weights exactly to zero, producing sparse models. L2 squares weights, shrinking correlated features together smoothly without eliminating them.',
    18,
    'Clear distinction between sparsity and shrinkage. Mentioning geometry (diamond vs sphere) would make it complete.',
    daysAgo(1),
    daysAgo(0)
  );

  const insertTt = db.prepare(
    'INSERT INTO timetable_entries (id, section_id, subject_id, day, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const secA = [
    ['Mon', '09:00', '10:00', 'sub-ml', '301'],
    ['Mon', '10:15', '11:15', 'sub-dbms', '301'],
    ['Tue', '09:00', '10:00', 'sub-nlp', '304'],
    ['Tue', '11:30', '12:30', 'sub-ml', '301'],
    ['Wed', '10:15', '11:15', 'sub-dbms', '302'],
    ['Wed', '14:00', '15:00', 'sub-nlp', 'Lab 1'],
    ['Thu', '09:00', '11:00', 'sub-ml', '402'],
    ['Fri', '10:15', '11:15', 'sub-dbms', '301'],
    ['Fri', '11:30', '12:30', 'sub-nlp', '304'],
  ];
  secA.forEach(([day, start, end, sub, room], i) => insertTt.run(`tt-a-${i}`, 'sec-a', sub, day, start, end, room));

  const secB = [
    ['Mon', '10:15', '11:15', 'sub-ml', '302'],
    ['Tue', '10:15', '11:15', 'sub-dbms', '302'],
    ['Wed', '09:00', '10:00', 'sub-nlp', '304'],
    ['Thu', '11:30', '12:30', 'sub-ml', '302'],
    ['Fri', '09:00', '10:00', 'sub-dbms', '302'],
  ];
  secB.forEach(([day, start, end, sub, room], i) => insertTt.run(`tt-b-${i}`, 'sec-b', sub, day, start, end, room));
}

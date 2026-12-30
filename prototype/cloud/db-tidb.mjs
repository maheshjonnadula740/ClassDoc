/**
 * Complete TiDB Cloud Starter repository (MySQL-compatible, TLS required).
 * Zero hardcoded seed/demo records — every read and write hits live TiDB.
 */

import crypto from 'node:crypto';
import { config } from '../config.mjs';
import { ROLE_META, can, hasMinRank, permissionsSnapshot, rankOf } from '../rbac.mjs';

let pool = null;

export function isTidbConfigured() {
  return config.dbDriver === 'tidb' && Boolean(config.databaseUrl);
}

export async function getTidbPool() {
  if (!isTidbConfigured()) {
    throw new Error('TiDB is not configured. Set DB_DRIVER=tidb and DATABASE_URL in prototype/.env.');
  }
  if (pool) return pool;
  const mysql = await import('mysql2/promise');
  pool = mysql.createPool({
    uri: config.databaseUrl,
    waitForConnections: true,
    connectionLimit: 5,
    ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
  });
  return pool;
}

export async function pingTidb() {
  const p = await getTidbPool();
  const [rows] = await p.query('SELECT 1 AS ok, VERSION() AS version');
  return rows[0];
}

function ph(arr) {
  return arr.map(() => '?').join(',');
}

function slugify(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export async function listSectionsTidb() {
  const p = await getTidbPool();
  const [rows] = await p.query('SELECT id, slug, name, semester FROM sections ORDER BY slug');
  return rows;
}

export async function validSectionIdsTidb(raw) {
  if (!Array.isArray(raw)) return null;
  const unique = [...new Set(raw.map((id) => String(id || '').trim()).filter(Boolean))];
  if (unique.length === 0) return null;
  const sections = await listSectionsTidb();
  const known = new Set(sections.map((s) => s.id));
  if (!unique.every((id) => known.has(id))) return null;
  return unique;
}

export async function upsertUserFromSupabaseAuth(authUser) {
  const p = await getTidbPool();
  const email = String(authUser.email || '').trim().toLowerCase();
  const localPart = email.split('@')[0] || 'student';
  const rollNumber = localPart.toUpperCase();
  const name = authUser.user_metadata?.name || rollNumber;

  const [existing] = await p.execute(
    'SELECT id, name, email, role, section_id, roll_number FROM users WHERE id = ? OR email = ? LIMIT 1',
    [authUser.id, email]
  );
  if (existing.length > 0) return existing[0];

  const sectionSlug = authUser.user_metadata?.section_slug || null;
  let sectionId = null;
  if (sectionSlug) {
    const [secRows] = await p.execute('SELECT id FROM sections WHERE slug = ? LIMIT 1', [sectionSlug]);
    sectionId = secRows[0]?.id || null;
  }

  await p.execute(
    'INSERT INTO users (id, name, email, role, section_id, roll_number) VALUES (?, ?, ?, ?, ?, ?)',
    [authUser.id, name, email, 'student', sectionId, rollNumber]
  );
  return { id: authUser.id, name, email, role: 'student', section_id: sectionId, roll_number: rollNumber };
}

export async function loadStateTidb(user, urlSectionId, stackStatus) {
  const p = await getTidbPool();
  const sections = await listSectionsTidb();
  const allowedSections = hasMinRank(user, 'faculty')
    ? sections.map((s) => s.id)
    : user.section_id
      ? [user.section_id]
      : [];

  const [usersRows] = hasMinRank(user, 'faculty')
    ? await p.query('SELECT id, name, email, role, section_id, roll_number FROM users ORDER BY role, name')
    : [[user]];
  const users = usersRows.map((u) => ({ ...u, rank: rankOf(u) }));

  const [subjects] = await p.query(
    `SELECT s.id, s.code, s.name, s.faculty_id, u.name AS faculty_name
     FROM subjects s
     JOIN users u ON u.id = s.faculty_id
     ORDER BY s.code`
  );

  let announcements = [];
  let materials = [];
  let assignments = [];

  if (allowedSections.length > 0) {
    const secFilter = ph(allowedSections);

    const [annRows] = await p.execute(
      `SELECT DISTINCT a.id, a.title, a.body, a.author_id, u.name AS author_name, u.role AS author_role, a.created_at
       FROM announcements a
       JOIN announcement_targets t ON t.announcement_id = a.id
       JOIN users u ON u.id = a.author_id
       WHERE t.section_id IN (${secFilter}) OR a.author_id = ?
       ORDER BY a.created_at DESC`,
      [...allowedSections, user.id]
    );
    for (const a of annRows) {
      const [targets] = await p.execute(
        'SELECT section_id FROM announcement_targets WHERE announcement_id = ? ORDER BY section_id',
        [a.id]
      );
      announcements.push({
        ...a,
        section_ids: targets.map((r) => r.section_id),
        can_delete: can(user, 'announcement.delete', { authorId: a.author_id }),
      });
    }

    const [matRows] = await p.execute(
      `SELECT DISTINCT m.id, m.subject_id, s.code AS subject_code, s.name AS subject_name, s.faculty_id AS subject_faculty_id,
              m.title, m.kind, m.url, m.uploaded_by, u.name AS uploaded_by_name, m.created_at
       FROM materials m
       JOIN material_targets t ON t.material_id = m.id
       JOIN subjects s ON s.id = m.subject_id
       JOIN users u ON u.id = m.uploaded_by
       WHERE t.section_id IN (${secFilter})
       ORDER BY m.created_at DESC`,
      allowedSections
    );
    for (const m of matRows) {
      const [targets] = await p.execute(
        'SELECT section_id FROM material_targets WHERE material_id = ? ORDER BY section_id',
        [m.id]
      );
      materials.push({
        ...m,
        section_ids: targets.map((r) => r.section_id),
        can_delete: can(user, 'material.manage', { subjectFacultyId: m.subject_faculty_id }),
      });
    }

    const [asgRows] = await p.execute(
      `SELECT DISTINCT a.id, a.subject_id, s.code AS subject_code, s.name AS subject_name, s.faculty_id AS subject_faculty_id,
              a.title, a.instructions, a.max_marks, a.due_at, a.created_by, a.created_at
       FROM assignments a
       JOIN assignment_targets t ON t.assignment_id = a.id
       JOIN subjects s ON s.id = a.subject_id
       WHERE t.section_id IN (${secFilter})
       ORDER BY a.due_at ASC`,
      allowedSections
    );
    for (const a of asgRows) {
      const canGrade = can(user, 'assignment.grade', { subjectFacultyId: a.subject_faculty_id });
      const [targets] = await p.execute(
        'SELECT section_id FROM assignment_targets WHERE assignment_id = ? ORDER BY section_id',
        [a.id]
      );
      let mySubmission = null;
      if (user.role === 'student' || user.role === 'cr_admin') {
        const [mine] = await p.execute(
          'SELECT id, answer_text, marks, feedback, submitted_at, graded_at FROM submissions WHERE assignment_id = ? AND student_id = ? LIMIT 1',
          [a.id, user.id]
        );
        mySubmission = mine[0] || null;
      }
      let submissions = [];
      if (canGrade) {
        const [subs] = await p.execute(
          `SELECT sub.id, sub.student_id, u.name AS student_name, u.roll_number, u.section_id,
                  sub.answer_text, sub.marks, sub.feedback, sub.submitted_at, sub.graded_at
           FROM submissions sub
           JOIN users u ON u.id = sub.student_id
           WHERE sub.assignment_id = ?
           ORDER BY sub.submitted_at DESC`,
          [a.id]
        );
        submissions = subs;
      }
      assignments.push({
        ...a,
        section_ids: targets.map((r) => r.section_id),
        can_grade: canGrade,
        my_submission: mySubmission,
        submissions,
      });
    }
  }

  const requestedSection = urlSectionId && allowedSections.includes(urlSectionId) ? urlSectionId : null;
  const timetableSectionId = requestedSection || user.section_id || sections[0]?.id || null;
  const [timetable] = timetableSectionId
    ? await p.execute(
        `SELECT t.id, t.section_id, t.day, t.start_time, t.end_time, t.room,
                s.code AS subject_code, s.name AS subject_name, u.name AS faculty_name
         FROM timetable_entries t
         JOIN subjects s ON s.id = t.subject_id
         JOIN users u ON u.id = s.faculty_id
         WHERE t.section_id = ?
         ORDER BY CASE t.day WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3 WHEN 'Thu' THEN 4 ELSE 5 END, t.start_time`,
        [timetableSectionId]
      )
    : [[]];

  const cmsPages = await listCmsPagesTidb(user);

  return {
    user,
    permissions: permissionsSnapshot(user),
    role_meta: ROLE_META,
    users,
    sections,
    subjects,
    allowed_sections: allowedSections,
    announcements,
    materials,
    assignments,
    timetable,
    timetable_section_id: timetableSectionId,
    cms_pages: cmsPages,
    stack: { ...stackStatus, cms: 'tidb-pages' },
  };
}

export async function createAnnouncementTidb(user, { title, body, sectionIds }) {
  const p = await getTidbPool();
  const id = `ann-${crypto.randomUUID().slice(0, 8)}`;
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('INSERT INTO announcements (id, title, body, author_id) VALUES (?, ?, ?, ?)', [
      id,
      title,
      body,
      user.id,
    ]);
    for (const sid of sectionIds) {
      await conn.execute(
        'INSERT IGNORE INTO announcement_targets (announcement_id, section_id) VALUES (?, ?)',
        [id, sid]
      );
    }
    await conn.commit();
    return { id };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function deleteAnnouncementTidb(user, id) {
  const p = await getTidbPool();
  const [rows] = await p.execute('SELECT id, author_id FROM announcements WHERE id = ? LIMIT 1', [id]);
  if (rows.length === 0) return { status: 404 };
  if (!can(user, 'announcement.delete', { authorId: rows[0].author_id })) return { status: 403 };
  await p.execute('DELETE FROM announcements WHERE id = ?', [id]);
  return { status: 200 };
}

export async function createMaterialTidb(user, { subjectId, title, kind, url, sectionIds }) {
  const p = await getTidbPool();
  const [subRows] = await p.execute('SELECT faculty_id FROM subjects WHERE id = ? LIMIT 1', [subjectId]);
  if (!can(user, 'material.manage', { subjectFacultyId: subRows[0]?.faculty_id })) return { status: 403 };
  const id = `mat-${crypto.randomUUID().slice(0, 8)}`;
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      'INSERT INTO materials (id, subject_id, title, kind, url, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)',
      [id, subjectId, title, kind, url, user.id]
    );
    for (const sid of sectionIds) {
      await conn.execute('INSERT IGNORE INTO material_targets (material_id, section_id) VALUES (?, ?)', [id, sid]);
    }
    await conn.commit();
    return { status: 201, id };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function deleteMaterialTidb(user, id) {
  const p = await getTidbPool();
  const [rows] = await p.execute(
    'SELECT m.id, s.faculty_id FROM materials m JOIN subjects s ON s.id = m.subject_id WHERE m.id = ? LIMIT 1',
    [id]
  );
  if (rows.length === 0) return { status: 404 };
  if (!can(user, 'material.manage', { subjectFacultyId: rows[0].faculty_id })) return { status: 403 };
  await p.execute('DELETE FROM materials WHERE id = ?', [id]);
  return { status: 200 };
}

export async function createAssignmentTidb(user, { subjectId, title, instructions, maxMarks, dueAt, sectionIds }) {
  const p = await getTidbPool();
  const [subRows] = await p.execute('SELECT faculty_id FROM subjects WHERE id = ? LIMIT 1', [subjectId]);
  if (!can(user, 'assignment.create', { subjectFacultyId: subRows[0]?.faculty_id })) return { status: 403 };
  const id = `asg-${crypto.randomUUID().slice(0, 8)}`;
  const mysqlDue = new Date(dueAt).toISOString().slice(0, 19).replace('T', ' ');
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      'INSERT INTO assignments (id, subject_id, title, instructions, max_marks, due_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, subjectId, title, instructions, maxMarks, mysqlDue, user.id]
    );
    for (const sid of sectionIds) {
      await conn.execute('INSERT IGNORE INTO assignment_targets (assignment_id, section_id) VALUES (?, ?)', [id, sid]);
    }
    await conn.commit();
    return { status: 201, id };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function submitAssignmentTidb(user, assignmentId, answerText) {
  const p = await getTidbPool();
  const [targets] = await p.execute(
    'SELECT 1 FROM assignment_targets WHERE assignment_id = ? AND section_id = ? LIMIT 1',
    [assignmentId, user.section_id]
  );
  if (targets.length === 0) return { status: 403 };
  const [existing] = await p.execute(
    'SELECT id FROM submissions WHERE assignment_id = ? AND student_id = ? LIMIT 1',
    [assignmentId, user.id]
  );
  if (existing.length > 0) {
    await p.execute('UPDATE submissions SET answer_text = ?, submitted_at = CURRENT_TIMESTAMP WHERE id = ?', [
      answerText,
      existing[0].id,
    ]);
    return { status: 200, id: existing[0].id, updated: true };
  }
  const id = `subm-${crypto.randomUUID().slice(0, 8)}`;
  await p.execute('INSERT INTO submissions (id, assignment_id, student_id, answer_text) VALUES (?, ?, ?, ?)', [
    id,
    assignmentId,
    user.id,
    answerText,
  ]);
  return { status: 201, id };
}

export async function gradeSubmissionTidb(user, submissionId, marks, feedback) {
  const p = await getTidbPool();
  const [rows] = await p.execute(
    `SELECT sub.id, a.max_marks, s.faculty_id
     FROM submissions sub
     JOIN assignments a ON a.id = sub.assignment_id
     JOIN subjects s ON s.id = a.subject_id
     WHERE sub.id = ? LIMIT 1`,
    [submissionId]
  );
  if (rows.length === 0) return { status: 404 };
  if (!can(user, 'assignment.grade', { subjectFacultyId: rows[0].faculty_id })) return { status: 403 };
  if (!Number.isInteger(marks) || marks < 0 || marks > rows[0].max_marks) {
    return { status: 400, error: `Marks must be a whole number between 0 and ${rows[0].max_marks}.` };
  }
  await p.execute('UPDATE submissions SET marks = ?, feedback = ?, graded_at = CURRENT_TIMESTAMP WHERE id = ?', [
    marks,
    feedback,
    submissionId,
  ]);
  return { status: 200 };
}

export async function listCmsPagesTidb(user) {
  const p = await getTidbPool();
  const canSeeDrafts = hasMinRank(user, 'cr_admin');
  const sql = canSeeDrafts
    ? `SELECT p.id, p.slug, p.title, p.summary, p.body, p.status, p.author_id, u.name AS author_name, p.updated_at
       FROM cms_pages p JOIN users u ON u.id = p.author_id ORDER BY p.updated_at DESC`
    : `SELECT p.id, p.slug, p.title, p.summary, p.body, p.status, p.author_id, u.name AS author_name, p.updated_at
       FROM cms_pages p JOIN users u ON u.id = p.author_id WHERE p.status = 'published' ORDER BY p.updated_at DESC`;
  const [rows] = await p.query(sql);
  return rows.map((pg) => ({
    ...pg,
    can_edit: hasMinRank(user, 'faculty') || pg.author_id === user.id,
  }));
}

export async function createCmsPageTidb(user, { title, summary, body, status }) {
  const p = await getTidbPool();
  const cleanTitle = String(title || '').trim();
  const cleanBody = String(body || '').trim();
  const cleanSummary = String(summary || '').trim();
  const cleanStatus = status === 'draft' ? 'draft' : 'published';
  if (!cleanTitle || !cleanBody) throw new Error('Title and content are required.');
  const baseSlug = slugify(cleanTitle) || `page-${crypto.randomUUID().slice(0, 6)}`;
  const [existing] = await p.execute('SELECT id FROM cms_pages WHERE slug = ? LIMIT 1', [baseSlug]);
  const slug = existing.length > 0 ? `${baseSlug}-${crypto.randomUUID().slice(0, 4)}` : baseSlug;
  const id = `page-${crypto.randomUUID().slice(0, 8)}`;
  await p.execute(
    'INSERT INTO cms_pages (id, slug, title, summary, body, status, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, slug, cleanTitle, cleanSummary, cleanBody, cleanStatus, user.id]
  );
  return { id, slug };
}

export async function deleteCmsPageTidb(id) {
  const p = await getTidbPool();
  const [rows] = await p.execute('SELECT id FROM cms_pages WHERE id = ? LIMIT 1', [id]);
  if (rows.length === 0) return false;
  await p.execute('DELETE FROM cms_pages WHERE id = ?', [id]);
  return true;
}

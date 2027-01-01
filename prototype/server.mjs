import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, initDb } from './db.mjs';
import {
  allowedSectionIdsForUser,
  authenticateLocalCredentials,
  canCreateAssignment,
  canDeleteAnnouncement,
  canGradeAssignment,
  canManageMaterial,
  canPostAnnouncement,
  clearSessionCookieHeader,
  getCurrentUser,
  sessionCookieHeader,
} from './auth.mjs';
import { ROLE_META, can, permissionsSnapshot, rankOf } from './rbac.mjs';

import { config, isR2Enabled, isSupabaseAuthEnabled, publicStackStatus } from './config.mjs';
import {
  buildOAuthUrl,
  clearSupabaseCookieHeader,
  signInWithPassword,
  signUpWithPassword,
  supabaseCookieHeader,
} from './cloud/auth-supabase.mjs';
import { createR2PresignedPutUrl, sanitizeObjectKey } from './cloud/storage-r2.mjs';
import { canEditCms, createCmsPage, deleteCmsPage, initCms, listCmsPages } from './cloud/cms.mjs';
import {
  createAnnouncementTidb,
  createAssignmentTidb,
  createCmsPageTidb,
  createMaterialTidb,
  deleteAnnouncementTidb,
  deleteCmsPageTidb,
  deleteMaterialTidb,
  gradeSubmissionTidb,
  isTidbConfigured,
  listCmsPagesTidb,
  listSectionsTidb,
  loadStateTidb,
  pingTidb,
  submitAssignmentTidb,
  validSectionIdsTidb,
} from './cloud/db-tidb.mjs';
import { resolveSupabaseUser } from './cloud/auth-middleware.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = config.port;

initDb();
initCms();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function placeholders(arr) {
  return arr.map(() => '?').join(',');
}

function isSafeHttpUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function validSectionIds(raw) {
  if (!Array.isArray(raw)) return null;
  const unique = [...new Set(raw.map((id) => String(id || '').trim()).filter(Boolean))];
  if (unique.length === 0) return null;
  const known = new Set(db.prepare('SELECT id FROM sections').all().map((r) => r.id));
  if (!unique.every((id) => known.has(id))) return null;
  return unique;
}

function parseIsoDate(raw) {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function loadState(user, urlSectionId = null) {
  const sections = db.prepare('SELECT id, slug, name, semester FROM sections ORDER BY slug').all();
  const users = db
    .prepare('SELECT id, name, email, role, section_id, roll_number FROM users ORDER BY role, name')
    .all()
    .map((u) => ({ ...u, rank: rankOf(u) }));
  const subjects = db
    .prepare(
      `SELECT s.id, s.code, s.name, s.faculty_id, u.name AS faculty_name
       FROM subjects s
       JOIN users u ON u.id = s.faculty_id
       ORDER BY s.code`
    )
    .all();

  const allowedSections = allowedSectionIdsForUser(user);
  const secFilter = placeholders(allowedSections);

  const announcements = allowedSections.length
    ? db
        .prepare(
          `SELECT DISTINCT a.id, a.title, a.body, a.author_id, u.name AS author_name, u.role AS author_role, a.created_at
           FROM announcements a
           JOIN announcement_targets t ON t.announcement_id = a.id
           JOIN users u ON u.id = a.author_id
           WHERE t.section_id IN (${secFilter}) OR a.author_id = ?
           ORDER BY a.created_at DESC`
        )
        .all(...allowedSections, user.id)
        .map((a) => ({
          ...a,
          section_ids: db
            .prepare('SELECT section_id FROM announcement_targets WHERE announcement_id = ? ORDER BY section_id')
            .all(a.id)
            .map((r) => r.section_id),
          can_delete: canDeleteAnnouncement(user, a),
        }))
    : [];

  const materials = allowedSections.length
    ? db
        .prepare(
          `SELECT DISTINCT m.id, m.subject_id, s.code AS subject_code, s.name AS subject_name,
                  m.title, m.kind, m.url, m.uploaded_by, u.name AS uploaded_by_name, m.created_at
           FROM materials m
           JOIN material_targets t ON t.material_id = m.id
           JOIN subjects s ON s.id = m.subject_id
           JOIN users u ON u.id = m.uploaded_by
           WHERE t.section_id IN (${secFilter})
           ORDER BY m.created_at DESC`
        )
        .all(...allowedSections)
        .map((m) => ({
          ...m,
          section_ids: db
            .prepare('SELECT section_id FROM material_targets WHERE material_id = ? ORDER BY section_id')
            .all(m.id)
            .map((r) => r.section_id),
          can_delete: canManageMaterial(user, m.subject_id),
        }))
    : [];

  const assignments = allowedSections.length
    ? db
        .prepare(
          `SELECT DISTINCT a.id, a.subject_id, s.code AS subject_code, s.name AS subject_name,
                  a.title, a.instructions, a.max_marks, a.due_at, a.created_by, a.created_at
           FROM assignments a
           JOIN assignment_targets t ON t.assignment_id = a.id
           JOIN subjects s ON s.id = a.subject_id
           WHERE t.section_id IN (${secFilter})
           ORDER BY a.due_at ASC`
        )
        .all(...allowedSections)
        .map((a) => {
          const canGrade = canGradeAssignment(user, a.id);
          const mySubmission =
            user.role === 'student' || user.role === 'cr_admin'
              ? db
                  .prepare(
                    `SELECT id, answer_text, marks, feedback, submitted_at, graded_at
                     FROM submissions
                     WHERE assignment_id = ? AND student_id = ?`
                  )
                  .get(a.id, user.id) || null
              : null;

          const submissions = canGrade
            ? db
                .prepare(
                  `SELECT sub.id, sub.student_id, u.name AS student_name, u.roll_number, u.section_id,
                          sub.answer_text, sub.marks, sub.feedback, sub.submitted_at, sub.graded_at
                   FROM submissions sub
                   JOIN users u ON u.id = sub.student_id
                   WHERE sub.assignment_id = ?
                   ORDER BY sub.submitted_at DESC`
                )
                .all(a.id)
            : [];

          return {
            ...a,
            section_ids: db
              .prepare('SELECT section_id FROM assignment_targets WHERE assignment_id = ? ORDER BY section_id')
              .all(a.id)
              .map((r) => r.section_id),
            can_grade: canGrade,
            my_submission: mySubmission,
            submissions,
          };
        })
    : [];

  const requestedSection = urlSectionId && allowedSections.includes(urlSectionId) ? urlSectionId : null;
  const timetableSectionId = requestedSection || user.section_id || 'sec-a';
  const timetable = db
    .prepare(
      `SELECT t.id, t.section_id, t.day, t.start_time, t.end_time, t.room,
              s.code AS subject_code, s.name AS subject_name, u.name AS faculty_name
       FROM timetable_entries t
       JOIN subjects s ON s.id = t.subject_id
       JOIN users u ON u.id = s.faculty_id
       WHERE t.section_id = ?
       ORDER BY CASE t.day WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3 WHEN 'Thu' THEN 4 ELSE 5 END, t.start_time`
    )
    .all(timetableSectionId);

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
    cms_pages: listCmsPages(user),
    stack: publicStackStatus(),
  };
}

function isHttpsRequest(req) {
  return process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
}

async function handleApi(req, res, url) {
  const supabaseUser = await resolveSupabaseUser(req);
  const { pathname } = url;
  const secure = isHttpsRequest(req);

  // Public config & health routes
  if (req.method === 'GET' && pathname === '/api/config') {
    const sections = isTidbConfigured() ? await listSectionsTidb() : db.prepare('SELECT id, slug, name FROM sections ORDER BY slug').all();
    return sendJson(res, 200, { ...publicStackStatus(), sections });
  }

  if (req.method === 'GET' && pathname === '/api/health/tidb') {
    if (!isTidbConfigured()) {
      return sendJson(res, 501, {
        ok: false,
        error: 'TiDB not configured yet. Set DB_DRIVER=tidb and DATABASE_URL in prototype/.env.',
      });
    }
    try {
      const info = await pingTidb();
      return sendJson(res, 200, { ok: true, tidb: info });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: err.message });
    }
  }

  // --- Real Supabase Auth + OAuth routes (active when SUPABASE_URL & SUPABASE_ANON_KEY are set) ---
  if (req.method === 'POST' && pathname === '/api/auth/signup') {
    if (!isSupabaseAuthEnabled()) {
      return sendJson(res, 501, {
        error: `Supabase Auth is not configured. Domain filter is active for @${config.allowedEmailDomain}.`,
      });
    }
    const body = await readJson(req);
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    const name = String(body.name || '').trim();
    const section_slug = String(body.section_slug || '').trim().toLowerCase();
    if (!email || !password) return sendJson(res, 400, { error: 'Email and password are required.' });
    if (password.length < 6) return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
    try {
      const result = await signUpWithPassword(email, password, { name, section_slug });
      return sendJson(res, 201, { ok: true, user: { id: result.user?.id, email: result.user?.email } });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/auth/login') {
    if (!isSupabaseAuthEnabled()) {
      return sendJson(res, 501, {
        error: 'Supabase Auth is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in prototype/.env.',
      });
    }
    const body = await readJson(req);
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    if (!email || !password) return sendJson(res, 400, { error: 'Email and password are required.' });
    try {
      const session = await signInWithPassword(email, password);
      return sendJson(
        res,
        200,
        { ok: true, user: { id: session.user?.id, email: session.user?.email } },
        { 'Set-Cookie': supabaseCookieHeader(session.access_token, session.expires_in || 3600, secure) }
      );
    } catch (err) {
      return sendJson(res, 401, { error: err.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Set-Cookie': [clearSupabaseCookieHeader(secure), clearSessionCookieHeader()],
    });
    return res.end(JSON.stringify({ ok: true }));
  }

  const oauthMatch = pathname.match(/^\/api\/auth\/oauth\/([a-z0-9-]+)$/);
  if (req.method === 'GET' && oauthMatch) {
    const provider = oauthMatch[1];
    const redirectTo = `http://${req.headers.host || `127.0.0.1:${PORT}`}/`;
    const oauthUrl = buildOAuthUrl(provider, redirectTo);
    if (!oauthUrl) {
      return sendJson(res, 400, { error: `OAuth provider '${provider}' is not enabled or Supabase is unconfigured.` });
    }
    res.writeHead(302, { Location: oauthUrl });
    return res.end();
  }

  // Require verified Supabase Auth session (no default hardcoded user fallback)
  const user = supabaseUser;
  if (!user) {
    return sendJson(res, 401, { error: 'Authentication required. Please sign in with your @vvitu.ac.in account.' });
  }

  if (req.method === 'GET' && pathname === '/api/state') {
    if (isTidbConfigured()) {
      return sendJson(res, 200, await loadStateTidb(user, url.searchParams.get('timetable_section'), publicStackStatus()));
    }
    return sendJson(res, 200, loadState(user, url.searchParams.get('timetable_section')));
  }

  if (req.method === 'GET' && pathname === '/api/auth/me') {
    return sendJson(res, 200, { user, permissions: permissionsSnapshot(user) });
  }

  // Real local scrypt password verification + HMAC-signed session cookie (demo mode only)
  if (req.method === 'POST' && pathname === '/api/auth/local/login') {
    if (!config.demoMode) {
      return sendJson(res, 403, { error: 'Local demo login is disabled when DEMO_MODE=false.' });
    }
    const body = await readJson(req);
    const authed = authenticateLocalCredentials(body.email, body.password);
    if (!authed) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }
    return sendJson(
      res,
      200,
      { ok: true, user: authed },
      { 'Set-Cookie': sessionCookieHeader(authed.id) }
    );
  }

  // --- Cloudflare R2 + CDN/CDS presigned upload URL ---
  if (req.method === 'POST' && pathname === '/api/storage/presign') {
    if (!can(user, 'storage.presign')) {
      return sendJson(res, 403, { error: 'Only faculty, CR admins, or Main Admin can request upload URLs.' });
    }
    if (!isR2Enabled()) {
      return sendJson(res, 501, {
        error: 'Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET in prototype/.env.',
      });
    }
    const body = await readJson(req);
    const filename = sanitizeObjectKey(body.filename || 'document.pdf');
    const contentType = String(body.content_type || 'application/octet-stream').trim();
    const key = `materials/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID().slice(0, 8)}-${filename}`;
    const presigned = createR2PresignedPutUrl({ key, contentType, expiresIn: 300 });
    return sendJson(res, 200, presigned);
  }

  // --- Lightweight CMS pages ---
  if (req.method === 'GET' && pathname === '/api/cms/pages') {
    const pages = isTidbConfigured() ? await listCmsPagesTidb(user) : listCmsPages(user);
    return sendJson(res, 200, { pages });
  }

  if (req.method === 'POST' && pathname === '/api/cms/pages') {
    if (!can(user, 'cms.edit')) {
      return sendJson(res, 403, { error: 'Only faculty, CR admins, or Main Admin can publish pages.' });
    }
    const body = await readJson(req);
    try {
      const created = isTidbConfigured() ? await createCmsPageTidb(user, body) : createCmsPage(user, body);
      return sendJson(res, 201, created);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  const cmsDeleteMatch = pathname.match(/^\/api\/cms\/pages\/([^/]+)$/);
  if (req.method === 'DELETE' && cmsDeleteMatch) {
    if (!can(user, 'cms.edit')) return sendJson(res, 403, { error: 'Forbidden' });
    const ok = isTidbConfigured() ? await deleteCmsPageTidb(cmsDeleteMatch[1]) : deleteCmsPage(cmsDeleteMatch[1]);
    if (!ok) return sendJson(res, 404, { error: 'Page not found' });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/session') {
    if (!config.demoMode) {
      return sendJson(res, 403, { error: 'Demo account switching is disabled when DEMO_MODE=false.' });
    }
    const body = await readJson(req);
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(body.user_id);
    if (!target) return sendJson(res, 404, { error: 'User not found' });
    return sendJson(res, 200, { ok: true, user_id: target.id }, { 'Set-Cookie': sessionCookieHeader(target.id) });
  }

  if (req.method === 'POST' && pathname === '/api/announcements') {
    const body = await readJson(req);
    const title = String(body.title || '').trim();
    const text = String(body.body || '').trim();
    const sectionIds = isTidbConfigured() ? await validSectionIdsTidb(body.section_ids) : validSectionIds(body.section_ids);
    if (!title || !text || !sectionIds) {
      return sendJson(res, 400, { error: 'Title, message, and valid target sections are required.' });
    }
    if (!canPostAnnouncement(user, sectionIds)) {
      return sendJson(res, 403, { error: 'You are not allowed to post to those sections.' });
    }
    if (isTidbConfigured()) {
      const created = await createAnnouncementTidb(user, { title, body: text, sectionIds });
      return sendJson(res, 201, created);
    }
    const id = `ann-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare('INSERT INTO announcements (id, title, body, author_id, created_at) VALUES (?, ?, ?, ?, ?)').run(
      id,
      title,
      text,
      user.id,
      new Date().toISOString()
    );
    const insTarget = db.prepare('INSERT OR IGNORE INTO announcement_targets (announcement_id, section_id) VALUES (?, ?)');
    for (const sid of sectionIds) insTarget.run(id, sid);
    return sendJson(res, 201, { id });
  }

  const annDeleteMatch = pathname.match(/^\/api\/announcements\/([^/]+)$/);
  if (req.method === 'DELETE' && annDeleteMatch) {
    if (isTidbConfigured()) {
      const resDel = await deleteAnnouncementTidb(user, annDeleteMatch[1]);
      if (resDel.status === 404) return sendJson(res, 404, { error: 'Announcement not found' });
      if (resDel.status === 403) return sendJson(res, 403, { error: 'Forbidden' });
      return sendJson(res, 200, { ok: true });
    }
    const ann = db.prepare('SELECT id, author_id FROM announcements WHERE id = ?').get(annDeleteMatch[1]);
    if (!ann) return sendJson(res, 404, { error: 'Announcement not found' });
    if (!canDeleteAnnouncement(user, ann)) return sendJson(res, 403, { error: 'Forbidden' });
    db.prepare('DELETE FROM announcements WHERE id = ?').run(ann.id);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/materials') {
    const body = await readJson(req);
    const subjectId = String(body.subject_id || '');
    const title = String(body.title || '').trim();
    const kind = String(body.kind || 'notes');
    const link = String(body.url || '').trim();
    const sectionIds = isTidbConfigured() ? await validSectionIdsTidb(body.section_ids) : validSectionIds(body.section_ids);
    const allowedKinds = ['notes', 'slides', 'pdf', 'link'];
    if (!subjectId || !title || !link || !sectionIds || !allowedKinds.includes(kind)) {
      return sendJson(res, 400, { error: 'All material fields and valid target sections are required.' });
    }
    if (!isSafeHttpUrl(link)) {
      return sendJson(res, 400, { error: 'Material URL must start with http:// or https://.' });
    }
    if (isTidbConfigured()) {
      const out = await createMaterialTidb(user, { subjectId, title, kind, url: link, sectionIds });
      if (out.status === 403) return sendJson(res, 403, { error: 'Only assigned faculty or Main Admin can publish materials for this subject.' });
      return sendJson(res, 201, { id: out.id });
    }
    if (!canManageMaterial(user, subjectId)) {
      return sendJson(res, 403, { error: 'Only assigned faculty or Main Admin can publish materials for this subject.' });
    }
    const id = `mat-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      'INSERT INTO materials (id, subject_id, title, kind, url, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, subjectId, title, kind, link, user.id, new Date().toISOString());
    const insTarget = db.prepare('INSERT OR IGNORE INTO material_targets (material_id, section_id) VALUES (?, ?)');
    for (const sid of sectionIds) insTarget.run(id, sid);
    return sendJson(res, 201, { id });
  }

  const matDeleteMatch = pathname.match(/^\/api\/materials\/([^/]+)$/);
  if (req.method === 'DELETE' && matDeleteMatch) {
    if (isTidbConfigured()) {
      const out = await deleteMaterialTidb(user, matDeleteMatch[1]);
      if (out.status === 404) return sendJson(res, 404, { error: 'Material not found' });
      if (out.status === 403) return sendJson(res, 403, { error: 'Forbidden' });
      return sendJson(res, 200, { ok: true });
    }
    const mat = db.prepare('SELECT id, subject_id FROM materials WHERE id = ?').get(matDeleteMatch[1]);
    if (!mat) return sendJson(res, 404, { error: 'Material not found' });
    if (!canManageMaterial(user, mat.subject_id)) return sendJson(res, 403, { error: 'Forbidden' });
    db.prepare('DELETE FROM materials WHERE id = ?').run(mat.id);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/assignments') {
    const body = await readJson(req);
    const subjectId = String(body.subject_id || '');
    const title = String(body.title || '').trim();
    const instructions = String(body.instructions || '').trim();
    const maxMarks = Number(body.max_marks);
    const dueAt = parseIsoDate(body.due_at);
    const sectionIds = isTidbConfigured() ? await validSectionIdsTidb(body.section_ids) : validSectionIds(body.section_ids);
    if (!subjectId || !title || !instructions || !dueAt || !sectionIds) {
      return sendJson(res, 400, { error: 'All assignment fields, a valid due date, and valid target sections are required.' });
    }
    if (!Number.isInteger(maxMarks) || maxMarks <= 0 || maxMarks > 1000) {
      return sendJson(res, 400, { error: 'Max marks must be a whole number between 1 and 1000.' });
    }
    if (isTidbConfigured()) {
      const out = await createAssignmentTidb(user, { subjectId, title, instructions, maxMarks, dueAt, sectionIds });
      if (out.status === 403) return sendJson(res, 403, { error: 'Only assigned faculty or Main Admin can create assignments for this subject.' });
      return sendJson(res, 201, { id: out.id });
    }
    if (!canCreateAssignment(user, subjectId)) {
      return sendJson(res, 403, { error: 'Only assigned faculty or Main Admin can create assignments for this subject.' });
    }
    const id = `asg-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO assignments (id, subject_id, title, instructions, max_marks, due_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, subjectId, title, instructions, maxMarks, dueAt, user.id, new Date().toISOString());
    const insTarget = db.prepare('INSERT OR IGNORE INTO assignment_targets (assignment_id, section_id) VALUES (?, ?)');
    for (const sid of sectionIds) insTarget.run(id, sid);
    return sendJson(res, 201, { id });
  }

  const submitMatch = pathname.match(/^\/api\/assignments\/([^/]+)\/submit$/);
  if (req.method === 'POST' && submitMatch) {
    if (user.role !== 'student' && user.role !== 'cr_admin') {
      return sendJson(res, 403, { error: 'Only students submit assignments.' });
    }
    const assignmentId = submitMatch[1];
    const body = await readJson(req);
    const answerText = String(body.answer_text || '').trim();
    if (!answerText) return sendJson(res, 400, { error: 'Answer cannot be empty.' });
    if (isTidbConfigured()) {
      const out = await submitAssignmentTidb(user, assignmentId, answerText);
      if (out.status === 403) return sendJson(res, 403, { error: 'Assignment is not targeted to your section.' });
      return sendJson(res, out.status, { id: out.id, updated: out.updated });
    }
    const targeted = db
      .prepare('SELECT 1 FROM assignment_targets WHERE assignment_id = ? AND section_id = ?')
      .get(assignmentId, user.section_id);
    if (!targeted) return sendJson(res, 403, { error: 'Assignment is not targeted to your section.' });

    const existing = db
      .prepare('SELECT id FROM submissions WHERE assignment_id = ? AND student_id = ?')
      .get(assignmentId, user.id);

    const now = new Date().toISOString();
    if (existing) {
      db.prepare('UPDATE submissions SET answer_text = ?, submitted_at = ? WHERE id = ?').run(
        answerText,
        now,
        existing.id
      );
      return sendJson(res, 200, { id: existing.id, updated: true });
    }
    const id = `subm-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      'INSERT INTO submissions (id, assignment_id, student_id, answer_text, submitted_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, assignmentId, user.id, answerText, now);
    return sendJson(res, 201, { id });
  }

  const gradeMatch = pathname.match(/^\/api\/submissions\/([^/]+)\/grade$/);
  if (req.method === 'POST' && gradeMatch) {
    const body = await readJson(req);
    const marks = Number(body.marks);
    const feedback = String(body.feedback || '').trim();
    if (isTidbConfigured()) {
      const out = await gradeSubmissionTidb(user, gradeMatch[1], marks, feedback);
      if (out.status === 404) return sendJson(res, 404, { error: 'Submission not found' });
      if (out.status === 403) return sendJson(res, 403, { error: 'Forbidden' });
      if (out.status === 400) return sendJson(res, 400, { error: out.error });
      return sendJson(res, 200, { ok: true });
    }
    const sub = db
      .prepare(
        `SELECT s.id, s.assignment_id, a.max_marks
         FROM submissions s
         JOIN assignments a ON a.id = s.assignment_id
         WHERE s.id = ?`
      )
      .get(gradeMatch[1]);
    if (!sub) return sendJson(res, 404, { error: 'Submission not found' });
    if (!canGradeAssignment(user, sub.assignment_id)) {
      return sendJson(res, 403, { error: 'Forbidden' });
    }
    if (!Number.isFinite(marks) || !Number.isInteger(marks) || marks < 0 || marks > sub.max_marks) {
      return sendJson(res, 400, { error: `Marks must be a whole number between 0 and ${sub.max_marks}.` });
    }
    db.prepare('UPDATE submissions SET marks = ?, feedback = ?, graded_at = ? WHERE id = ?').run(
      marks,
      feedback,
      new Date().toISOString(),
      sub.id
    );
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

function serveStatic(res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(PUBLIC_DIR, path.normalize(safePath));
  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      return await handleApi(req, res, url);
    }
    return serveStatic(res, url.pathname);
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`ClassHub prototype running at http://127.0.0.1:${PORT}`);
});

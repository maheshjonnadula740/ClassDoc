import crypto from 'node:crypto';
import { db, verifyPassword } from './db.mjs';
import { can, hasMinRank, rankOf } from './rbac.mjs';

const COOKIE_NAME = 'classhub_session';
const DEFAULT_USER_ID = 'u-student-a';

// Ephemeral per-process fallback secret if SESSION_SECRET is unset.
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function signPayload(value) {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
  return `${value}.${sig}`;
}

function verifySignedPayload(token) {
  if (!token || !token.includes('.')) return null;
  const idx = token.lastIndexOf('.');
  const value = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return value;
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

export function getUserById(userId) {
  const row = db
    .prepare('SELECT id, name, email, role, section_id, roll_number FROM users WHERE id = ?')
    .get(userId);
  return row ? { ...row, rank: rankOf(row) } : null;
}

export function getCurrentUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const verifiedUserId = verifySignedPayload(cookies[COOKIE_NAME]);
  if (verifiedUserId) {
    const user = getUserById(verifiedUserId);
    if (user) return user;
  }
  return getUserById(DEFAULT_USER_ID);
}

export function sessionCookieHeader(userId) {
  const signed = signPayload(userId);
  return `${COOKIE_NAME}=${encodeURIComponent(signed)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`;
}

export function clearSessionCookieHeader() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function authenticateLocalCredentials(email, password) {
  const row = db
    .prepare('SELECT id, name, email, role, section_id, roll_number, password_hash FROM users WHERE lower(email) = lower(?)')
    .get(String(email || '').trim());
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    section_id: row.section_id,
    roll_number: row.roll_number,
    rank: rankOf(row),
  };
}

// Thin domain wrappers backed by the unified rank/RBAC matrix in rbac.mjs.

export function allowedSectionIdsForUser(user) {
  if (hasMinRank(user, 'faculty')) {
    return db.prepare('SELECT id FROM sections').all().map((r) => r.id);
  }
  return user.section_id ? [user.section_id] : [];
}

export function canPostAnnouncement(user, targetSectionIds) {
  return can(user, 'announcement.create', { sectionIds: targetSectionIds });
}

export function canDeleteAnnouncement(user, announcement) {
  return can(user, 'announcement.delete', { authorId: announcement.author_id });
}

export function canManageMaterial(user, subjectId) {
  const subject = db.prepare('SELECT faculty_id FROM subjects WHERE id = ?').get(subjectId);
  return can(user, 'material.manage', { subjectFacultyId: subject?.faculty_id });
}

export function canCreateAssignment(user, subjectId) {
  const subject = db.prepare('SELECT faculty_id FROM subjects WHERE id = ?').get(subjectId);
  return can(user, 'assignment.create', { subjectFacultyId: subject?.faculty_id });
}

export function canGradeAssignment(user, assignmentId) {
  const row = db
    .prepare(
      `SELECT s.faculty_id
       FROM assignments a
       JOIN subjects s ON s.id = a.subject_id
       WHERE a.id = ?`
    )
    .get(assignmentId);
  return can(user, 'assignment.grade', { subjectFacultyId: row?.faculty_id });
}

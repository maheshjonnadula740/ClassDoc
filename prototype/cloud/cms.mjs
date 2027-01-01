import crypto from 'node:crypto';
import { db } from '../db.mjs';

export function initCms() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cms_pages (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
      author_id TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL
    );
  `);

  const count = db.prepare('SELECT COUNT(*) AS c FROM cms_pages').get().c;
  if (count === 0) {
    const ins = db.prepare(
      'INSERT INTO cms_pages (id, slug, title, summary, body, status, author_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const now = new Date().toISOString();
    ins.run(
      'page-guide',
      'semester-guide',
      'Semester 5 Academic Guide',
      'Key dates, grading weights, and submission rules for Sections A, B, and C.',
      'Internal assessments carry 40% weightage (20% mid-sem, 10% assignments, 10% lab evaluation). End-semester exams carry 60%.\n\nSubmit assignments directly in the Assignments tab before 23:59 IST on the listed due date.',
      'published',
      'u-admin',
      now
    );
    ins.run(
      'page-labs',
      'lab-safety-and-setup',
      'ML & DBMS Lab Setup',
      'Software versions and dataset access instructions for lab sessions.',
      'Bring your laptop with Python 3.12+ and PostgreSQL 17 client tools installed.\n\nLarge datasets and slide decks are served via the course CDN links published under Materials.',
      'published',
      'u-faculty-1',
      now
    );
  }
}

export function listCmsPages(user) {
  const canSeeDrafts = user.role === 'main_admin' || user.role === 'faculty' || user.role === 'cr_admin';
  const sql = canSeeDrafts
    ? `SELECT p.id, p.slug, p.title, p.summary, p.body, p.status, p.author_id, u.name AS author_name, p.updated_at
       FROM cms_pages p JOIN users u ON u.id = p.author_id ORDER BY p.updated_at DESC`
    : `SELECT p.id, p.slug, p.title, p.summary, p.body, p.status, p.author_id, u.name AS author_name, p.updated_at
       FROM cms_pages p JOIN users u ON u.id = p.author_id WHERE p.status = 'published' ORDER BY p.updated_at DESC`;
  return db.prepare(sql).all().map((p) => ({
    ...p,
    can_edit: user.role === 'main_admin' || user.role === 'faculty' || p.author_id === user.id,
  }));
}

export function canEditCms(user) {
  return user.role === 'main_admin' || user.role === 'faculty' || user.role === 'cr_admin';
}

export function slugify(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function createCmsPage(user, { title, summary, body, status }) {
  const cleanTitle = String(title || '').trim();
  const cleanBody = String(body || '').trim();
  const cleanSummary = String(summary || '').trim();
  const cleanStatus = status === 'draft' ? 'draft' : 'published';
  if (!cleanTitle || !cleanBody) throw new Error('Title and content are required.');

  const baseSlug = slugify(cleanTitle) || `page-${crypto.randomUUID().slice(0, 6)}`;
  const existing = db.prepare('SELECT id FROM cms_pages WHERE slug = ?').get(baseSlug);
  const slug = existing ? `${baseSlug}-${crypto.randomUUID().slice(0, 4)}` : baseSlug;
  const id = `page-${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(
    'INSERT INTO cms_pages (id, slug, title, summary, body, status, author_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, slug, cleanTitle, cleanSummary, cleanBody, cleanStatus, user.id, new Date().toISOString());

  return { id, slug };
}

export function deleteCmsPage(id) {
  const row = db.prepare('SELECT id FROM cms_pages WHERE id = ?').get(id);
  if (!row) return false;
  db.prepare('DELETE FROM cms_pages WHERE id = ?').run(id);
  return true;
}

/**
 * ClassHub Cloudflare Worker entry point.
 *
 * Uses standard Web Fetch APIs for:
 *  - Supabase Auth (@vvitu.ac.in)
 *  - TiDB Cloud Serverless HTTP API (no TCP sockets required!)
 *  - Static asset serving from ./public via env.ASSETS
 *
 * Required secrets (set via Cloudflare Dashboard or `wrangler secret put`):
 *  - SUPABASE_URL
 *  - SUPABASE_ANON_KEY
 *  - DATABASE_URL  (mysql://user:pass@host:4000/classhub)
 */

const ROLE_RANKS = { student: 10, cr_admin: 20, faculty: 30, hod: 35, principal: 38, main_admin: 40 };
const ROLE_META = [
  { role: 'student', rank: 10, label: 'Student', scope: 'Own section', capabilities: 'Read materials, notices, timetable & CMS · Submit assignments' },
  { role: 'cr_admin', rank: 20, label: 'CR Admin', scope: 'Own section', capabilities: 'Student access + Post own-section notices · Draft/publish CMS pages' },
  { role: 'faculty', rank: 30, label: 'Faculty', scope: 'All sections (owned subjects)', capabilities: 'Publish materials · Create & grade own-subject assignments · Promote CRs' },
  { role: 'hod', rank: 35, label: 'HOD', scope: 'Department (all sections)', capabilities: 'Faculty oversight · Approve Faculty & CR positions · Department notices' },
  { role: 'principal', rank: 38, label: 'Principal', scope: 'Institution-wide', capabilities: 'Institutional oversight · Approve HOD, Faculty & CR positions' },
  { role: 'main_admin', rank: 40, label: 'Main Admin', scope: 'Global (all sections & ranks)', capabilities: 'Full control over notices, materials, assignments, grading, CMS & roles' },
];

const rankOf = (roleOrUser) => ROLE_RANKS[typeof roleOrUser === 'string' ? roleOrUser : roleOrUser?.role] ?? 0;
const hasMinRank = (user, minRole) => rankOf(user) >= rankOf(minRole);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

function getCookie(req, name) {
  const header = req.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function isAllowedEmail(email, domain) {
  const clean = String(email || '').trim().toLowerCase();
  const d = String(domain || 'vvitu.ac.in').toLowerCase().replace(/^@/, '');
  return clean.endsWith(`@${d}`) && clean.indexOf('@') > 0;
}

function rollFromEmail(email) {
  const clean = String(email || '').trim();
  const at = clean.indexOf('@');
  return at > 0 ? clean.slice(0, at).toUpperCase() : null;
}

/**
 * Minimal TiDB Cloud Starter HTTP query helper (zero external SDK required).
 */
async function tidbQuery(env, sql, params = []) {
  const dbUrl = env.DATABASE_URL;
  if (!dbUrl) throw new Error('DATABASE_URL secret is not configured.');
  const u = new URL(dbUrl);
  const host = u.hostname;
  const user = decodeURIComponent(u.username);
  const pass = decodeURIComponent(u.password);
  const database = u.pathname.replace(/^\/+/, '') || 'classhub';
  const auth = btoa(`${user}:${pass}`);

  // Inline escaped positional params for TiDB HTTP SQL endpoint
  let i = 0;
  const finalSql = sql.replace(/\?/g, () => {
    const val = params[i++];
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
    if (typeof val === 'boolean') return val ? '1' : '0';
    return `'${String(val).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  });

  const res = await fetch(`https://http-${host}/v1beta/sql`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
      'TiDB-Database': database,
    },
    body: JSON.stringify({ query: finalSql }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `TiDB HTTP error (${res.status})`);
  if (!data.rows || !data.types) return [];
  const cols = data.types.map((t) => t.name);
  return data.rows.map((row) => Object.fromEntries(cols.map((c, idx) => [c, row[idx]])));
}

async function resolveUser(req, env) {
  const token = getCookie(req, 'sb_access_token') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;

  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const authUser = await res.json();
  if (!authUser?.id || !authUser?.email) return null;

  const email = authUser.email.toLowerCase();
  const rows = await tidbQuery(env, 'SELECT id, name, email, role, section_id, roll_number FROM users WHERE id = ? OR email = ? LIMIT 1', [authUser.id, email]);
  if (rows.length > 0) return { ...rows[0], rank: rankOf(rows[0]) };

  const roll = rollFromEmail(email);
  const name = authUser.user_metadata?.name || roll;
  const secSlug = authUser.user_metadata?.section_slug || null;
  let sectionId = null;
  if (secSlug) {
    const secRows = await tidbQuery(env, 'SELECT id FROM sections WHERE slug = ? LIMIT 1', [secSlug]);
    sectionId = secRows[0]?.id || null;
  }
  const allowRows = await tidbQuery(env, 'SELECT role, section_id FROM role_allowlist WHERE email = ? LIMIT 1', [email]);
  const assignedRole = allowRows[0]?.role || 'student';
  const assignedSectionId = allowRows[0]?.section_id || sectionId;
  await tidbQuery(env, 'INSERT INTO users (id, name, email, role, section_id, roll_number) VALUES (?, ?, ?, ?, ?, ?)', [authUser.id, name, email, assignedRole, assignedSectionId, roll]);
  if (allowRows.length > 0) {
    await tidbQuery(env, 'UPDATE role_allowlist SET claimed_at = CURRENT_TIMESTAMP WHERE email = ?', [email]);
  }
  return { id: authUser.id, name, email, role: assignedRole, section_id: assignedSectionId, roll_number: roll, rank: rankOf(assignedRole) };
}

function can(user, action, resource = {}) {
  if (!user) return false;
  if (user.role === 'main_admin') return true;
  if (action === 'announcement.create') {
    const ids = resource.sectionIds || [];
    return ids.length > 0 && (hasMinRank(user, 'faculty') || (user.role === 'cr_admin' && ids.every((id) => id === user.section_id)));
  }
  if (action === 'announcement.delete') return resource.authorId === user.id;
  if (action === 'cms.edit') return hasMinRank(user, 'cr_admin');
  return false;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(req);
    }

    try {
      const domain = env.ALLOWED_EMAIL_DOMAIN || 'vvitu.ac.in';

      if (req.method === 'GET' && pathname === '/api/config') {
        const sections = env.DATABASE_URL
          ? await tidbQuery(env, 'SELECT id, slug, name, semester FROM sections ORDER BY slug').catch(() => [])
          : [];
        return json({
          auth: env.SUPABASE_URL ? 'supabase' : 'unconfigured',
          allowed_email_domain: domain,
          demo_mode: false,
          oauth_providers: ['google', 'github'],
          db: env.DATABASE_URL ? 'tidb' : 'unconfigured',
          storage: 'supabase-storage',
          cdn: 'supabase-cdn',
          cms: 'tidb-pages',
          sections,
        });
      }

      if (req.method === 'GET' && pathname === '/api/health/tidb') {
        const rows = await tidbQuery(env, 'SELECT 1 AS ok, VERSION() AS version');
        return json({ ok: true, tidb: rows[0] });
      }

      if (req.method === 'POST' && pathname === '/api/auth/signup') {
        const body = await req.json().catch(() => ({}));
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!isAllowedEmail(email, domain)) return json({ error: `Only @${domain} email addresses are allowed.` }, 400);
        if (password.length < 6) return json({ error: 'Password must be at least 6 characters.' }, 400);
        const res = await fetch(`${env.SUPABASE_URL}/auth/v1/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: env.SUPABASE_ANON_KEY },
          body: JSON.stringify({
            email,
            password,
            data: { name: String(body.name || '').trim() || rollFromEmail(email), roll_number: rollFromEmail(email), section_slug: body.section_slug || null },
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return json({ error: data.msg || data.message || data.error_description || `Signup failed (${res.status}).` }, 400);
        return json({ ok: true, user: { id: data.user?.id || data.id, email: data.user?.email || data.email } }, 201);
      }

      if (req.method === 'POST' && pathname === '/api/auth/login') {
        const body = await req.json().catch(() => ({}));
        const res = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: env.SUPABASE_ANON_KEY },
          body: JSON.stringify({ email: String(body.email || '').trim(), password: String(body.password || '') }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return json({ error: data.msg || data.message || data.error_description || `Invalid email or password (${res.status}).` }, 401);
        return json(
          { ok: true, user: { id: data.user?.id, email: data.user?.email } },
          200,
          { 'Set-Cookie': `sb_access_token=${encodeURIComponent(data.access_token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${data.expires_in || 3600}` }
        );
      }

      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        return json({ ok: true }, 200, { 'Set-Cookie': 'sb_access_token=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
      }

      const user = await resolveUser(req, env);
      if (!user) return json({ error: 'Authentication required. Please sign in with your @vvitu.ac.in account.' }, 401);

      if (req.method === 'GET' && pathname === '/api/state') {
        const sections = await tidbQuery(env, 'SELECT id, slug, name, semester FROM sections ORDER BY slug');
        const allowed = hasMinRank(user, 'faculty') ? sections.map((s) => s.id) : user.section_id ? [user.section_id] : [];
        const canSeeDrafts = hasMinRank(user, 'cr_admin');
        const announcements = await tidbQuery(env, `SELECT a.id, a.title, a.body, a.author_id, u.name AS author_name, u.role AS author_role, a.created_at FROM announcements a JOIN users u ON u.id = a.author_id ORDER BY a.created_at DESC`);
        const enrichedAnn = [];
        for (const a of announcements) {
          const ts = await tidbQuery(env, 'SELECT section_id FROM announcement_targets WHERE announcement_id = ?', [a.id]);
          const sectionIds = ts.map((r) => r.section_id);
          if (hasMinRank(user, 'faculty') || a.author_id === user.id || sectionIds.some((id) => allowed.includes(id))) {
            enrichedAnn.push({ ...a, section_ids: sectionIds, can_delete: can(user, 'announcement.delete', { authorId: a.author_id }) });
          }
        }
        const subjects = await tidbQuery(env, 'SELECT s.id, s.code, s.name, s.faculty_id, u.name AS faculty_name FROM subjects s JOIN users u ON u.id = s.faculty_id ORDER BY s.code');
        const cmsPages = await tidbQuery(
          env,
          canSeeDrafts
            ? `SELECT p.id, p.slug, p.title, p.summary, p.body, p.status, p.author_id, u.name AS author_name, p.updated_at FROM cms_pages p JOIN users u ON u.id = p.author_id ORDER BY p.updated_at DESC`
            : `SELECT p.id, p.slug, p.title, p.summary, p.body, p.status, p.author_id, u.name AS author_name, p.updated_at FROM cms_pages p JOIN users u ON u.id = p.author_id WHERE p.status = 'published' ORDER BY p.updated_at DESC`
        );
        const ttSec = url.searchParams.get('timetable_section');
        const timetableSectionId = (ttSec && allowed.includes(ttSec) ? ttSec : null) || user.section_id || sections[0]?.id || null;
        const timetable = timetableSectionId
          ? await tidbQuery(env, `SELECT t.id, t.section_id, t.day, t.start_time, t.end_time, t.room, s.code AS subject_code, s.name AS subject_name, u.name AS faculty_name FROM timetable_entries t JOIN subjects s ON s.id = t.subject_id JOIN users u ON u.id = s.faculty_id WHERE t.section_id = ? ORDER BY t.start_time`, [timetableSectionId])
          : [];

        return json({
          user,
          permissions: {
            rank: user.rank,
            can_post_announcement: hasMinRank(user, 'cr_admin'),
            can_publish_material: hasMinRank(user, 'faculty'),
            can_create_assignment: hasMinRank(user, 'faculty'),
            can_edit_cms: can(user, 'cms.edit'),
            is_global_scope: hasMinRank(user, 'faculty'),
          },
          role_meta: ROLE_META,
          users: hasMinRank(user, 'faculty') ? await tidbQuery(env, 'SELECT id, name, email, role, section_id, roll_number FROM users ORDER BY role, name') : [user],
          sections,
          subjects,
          allowed_sections: allowed,
          announcements: enrichedAnn,
          materials: [],
          assignments: [],
          timetable,
          timetable_section_id: timetableSectionId,
          cms_pages: cmsPages.map((p) => ({ ...p, can_edit: hasMinRank(user, 'faculty') || p.author_id === user.id })),
          stack: { auth: 'supabase', allowed_email_domain: domain, demo_mode: false, db: 'tidb', storage: 'supabase-storage', cdn: 'supabase-cdn', cms: 'tidb-pages' },
        });
      }

      if (req.method === 'POST' && pathname === '/api/announcements') {
        const body = await req.json().catch(() => ({}));
        const title = String(body.title || '').trim();
        const text = String(body.body || '').trim();
        const sectionIds = Array.isArray(body.section_ids) ? [...new Set(body.section_ids.filter(Boolean))] : [];
        if (!title || !text || sectionIds.length === 0) return json({ error: 'Title, message, and sections are required.' }, 400);
        if (!can(user, 'announcement.create', { sectionIds })) return json({ error: 'Forbidden' }, 403);
        const id = `ann-${crypto.randomUUID().slice(0, 8)}`;
        await tidbQuery(env, 'INSERT INTO announcements (id, title, body, author_id) VALUES (?, ?, ?, ?)', [id, title, text, user.id]);
        for (const sid of sectionIds) {
          await tidbQuery(env, 'INSERT IGNORE INTO announcement_targets (announcement_id, section_id) VALUES (?, ?)', [id, sid]);
        }
        return json({ id }, 201);
      }

      const annDel = pathname.match(/^\/api\/announcements\/([^/]+)$/);
      if (req.method === 'DELETE' && annDel) {
        const rows = await tidbQuery(env, 'SELECT id, author_id FROM announcements WHERE id = ? LIMIT 1', [annDel[1]]);
        if (rows.length === 0) return json({ error: 'Not found' }, 404);
        if (!can(user, 'announcement.delete', { authorId: rows[0].author_id })) return json({ error: 'Forbidden' }, 403);
        await tidbQuery(env, 'DELETE FROM announcements WHERE id = ?', [annDel[1]]);
        return json({ ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/cms/pages') {
        if (!can(user, 'cms.edit')) return json({ error: 'Forbidden' }, 403);
        const body = await req.json().catch(() => ({}));
        const title = String(body.title || '').trim();
        const content = String(body.body || '').trim();
        if (!title || !content) return json({ error: 'Title and content are required.' }, 400);
        const id = `page-${crypto.randomUUID().slice(0, 8)}`;
        const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${id.slice(-4)}`;
        await tidbQuery(env, 'INSERT INTO cms_pages (id, slug, title, summary, body, status, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)', [
          id, slug, title, String(body.summary || '').trim(), content, body.status === 'draft' ? 'draft' : 'published', user.id,
        ]);
        return json({ id, slug }, 201);
      }

      const cmsDel = pathname.match(/^\/api\/cms\/pages\/([^/]+)$/);
      if (req.method === 'DELETE' && cmsDel) {
        if (!can(user, 'cms.edit')) return json({ error: 'Forbidden' }, 403);
        await tidbQuery(env, 'DELETE FROM cms_pages WHERE id = ?', [cmsDel[1]]);
        return json({ ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/subjects') {
        if (!hasMinRank(user, 'main_admin')) return json({ error: 'Only Main Admin can add subjects.' }, 403);
        const body = await req.json().catch(() => ({}));
        const code = String(body.code || '').trim().toUpperCase();
        const name = String(body.name || '').trim();
        const facultyId = String(body.faculty_id || user.id).trim();
        if (!code || !name) return json({ error: 'Subject code and name are required.' }, 400);
        const id = `sub-${code.toLowerCase().replace(/[^a-z0-9]+/g, '')}-${crypto.randomUUID().slice(0, 4)}`;
        await tidbQuery(env, 'INSERT INTO subjects (id, code, name, faculty_id) VALUES (?, ?, ?, ?)', [id, code, name, facultyId]);
        return json({ id }, 201);
      }

      if (req.method === 'POST' && pathname === '/api/timetable') {
        if (!hasMinRank(user, 'faculty')) return json({ error: 'Only faculty or Main Admin can edit timetables.' }, 403);
        const body = await req.json().catch(() => ({}));
        const sectionId = String(body.section_id || '').trim();
        const subjectId = String(body.subject_id || '').trim();
        const day = String(body.day || '').trim();
        const startTime = String(body.start_time || '').trim();
        const endTime = String(body.end_time || '').trim();
        const room = String(body.room || '').trim();
        if (!sectionId || !subjectId || !['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(day) || !startTime || !endTime || !room) {
          return json({ error: 'All timetable fields are required.' }, 400);
        }
        const id = `tt-${crypto.randomUUID().slice(0, 8)}`;
        await tidbQuery(
          env,
          'INSERT INTO timetable_entries (id, section_id, subject_id, day, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [id, sectionId, subjectId, day, startTime, endTime, room]
        );
        return json({ id }, 201);
      }

      if (req.method === 'GET' && pathname === '/api/admin/allowlist') {
        if (!hasMinRank(user, 'faculty')) return json({ error: 'Forbidden' }, 403);
        const rows = await tidbQuery(
          env,
          'SELECT email, role, section_id, approved_by, created_at, claimed_at FROM role_allowlist ORDER BY created_at DESC'
        );
        return json({ allowlist: rows });
      }

      if (req.method === 'POST' && pathname === '/api/admin/allowlist') {
        if (!hasMinRank(user, 'faculty')) return json({ error: 'Forbidden' }, 403);
        const body = await req.json().catch(() => ({}));
        const email = String(body.email || '').trim().toLowerCase();
        const targetRole = String(body.role || '').trim();
        const sectionId = body.section_id ? String(body.section_id).trim() : null;
        if (!isAllowedEmail(email, domain)) return json({ error: `Email must end with @${domain}.` }, 400);
        if (!ROLE_RANKS[targetRole]) return json({ error: 'Invalid role.' }, 400);
        if (rankOf(user) <= rankOf(targetRole)) {
          return json({ error: 'You can only pre-approve or promote roles strictly below your own rank.' }, 403);
        }
        await tidbQuery(
          env,
          `INSERT INTO role_allowlist (email, role, section_id, approved_by)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE role = VALUES(role), section_id = VALUES(section_id), approved_by = VALUES(approved_by)`,
          [email, targetRole, sectionId, user.email]
        );
        // Immediately elevate existing registered user if present
        const existing = await tidbQuery(env, 'SELECT id FROM users WHERE lower(email) = ? LIMIT 1', [email]);
        if (existing.length > 0) {
          await tidbQuery(env, 'UPDATE users SET role = ?, section_id = COALESCE(?, section_id) WHERE id = ?', [
            targetRole,
            sectionId,
            existing[0].id,
          ]);
          await tidbQuery(env, 'UPDATE role_allowlist SET claimed_at = CURRENT_TIMESTAMP WHERE email = ?', [email]);
        }
        return json({ ok: true, email, role: targetRole, immediate: existing.length > 0 }, 201);
      }

      const allowDel = pathname.match(/^\/api\/admin\/allowlist\/([^/]+)$/);
      if (req.method === 'DELETE' && allowDel) {
        if (!hasMinRank(user, 'faculty')) return json({ error: 'Forbidden' }, 403);
        const targetEmail = decodeURIComponent(allowDel[1]).toLowerCase();
        const rows = await tidbQuery(env, 'SELECT role FROM role_allowlist WHERE email = ? LIMIT 1', [targetEmail]);
        if (rows.length === 0) return json({ error: 'Not found' }, 404);
        if (rankOf(user) <= rankOf(rows[0].role)) return json({ error: 'Forbidden' }, 403);
        await tidbQuery(env, 'DELETE FROM role_allowlist WHERE email = ?', [targetEmail]);
        return json({ ok: true });
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Internal server error' }, 500);
    }
  },
};

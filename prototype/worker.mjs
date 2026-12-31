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
 * Optional Backblaze B2 secrets (replaces Supabase Storage when set):
 *  - B2_KEY_ID
 *  - B2_APPLICATION_KEY
 *  - B2_BUCKET_NAME (set in wrangler.jsonc vars)
 */

let _b2AuthCache = { keyId: null, bucketName: null, data: null, expiresAt: 0 };

function b2Configured(env) {
  return Boolean(env.B2_KEY_ID && env.B2_APPLICATION_KEY && env.B2_BUCKET_NAME);
}

function encodeB2Path(filePath) {
  return filePath.split('/').map((seg) => encodeURIComponent(seg)).join('/');
}

function isInternalFileUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return (
    /^\/files\/(materials|submissions)\//.test(rawUrl) ||
    /^\/api\/storage\/(file|signed)\?/.test(rawUrl) ||
    /^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/materials\//.test(rawUrl)
  );
}

function extractInternalObject(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const f = rawUrl.match(/^\/files\/(materials|submissions)\/([a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+)$/);
  if (f) return { bucket: f[1], path: f[2] };
  const sb = rawUrl.match(/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/(materials)\/([a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+)$/);
  if (sb) return { bucket: sb[1], path: sb[2] };
  const af = rawUrl.match(/^\/api\/storage\/file\?bucket=(materials)&path=([^&]+)$/);
  if (af) return { bucket: af[1], path: decodeURIComponent(af[2]) };
  const asg = rawUrl.match(/^\/api\/storage\/signed\?bucket=(submissions)&path=([^&]+)$/);
  if (asg) return { bucket: asg[1], path: decodeURIComponent(asg[2]) };
  return null;
}

function cleanFileUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  const sbPublic = rawUrl.match(/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/(materials)\/(.+)$/);
  if (sbPublic) return `/files/${sbPublic[1]}/${sbPublic[2]}`;
  const apiFile = rawUrl.match(/^\/api\/storage\/file\?bucket=(materials)&path=([^&]+)$/);
  if (apiFile) return `/files/${apiFile[1]}/${decodeURIComponent(apiFile[2])}`;
  const apiSigned = rawUrl.match(/^\/api\/storage\/signed\?bucket=(submissions)&path=([^&]+)$/);
  if (apiSigned) return `/files/${apiSigned[1]}/${decodeURIComponent(apiSigned[2])}`;
  return rawUrl;
}

async function sha1Hex(arrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-1', arrayBuffer);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function b2Authorize(env) {
  const now = Date.now();
  if (
    _b2AuthCache.data &&
    _b2AuthCache.keyId === env.B2_KEY_ID &&
    _b2AuthCache.bucketName === env.B2_BUCKET_NAME &&
    _b2AuthCache.expiresAt > now
  ) {
    return _b2AuthCache.data;
  }

  const basic = btoa(`${env.B2_KEY_ID}:${env.B2_APPLICATION_KEY}`);
  const authRes = await fetch('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', {
    method: 'GET',
    headers: { Authorization: `Basic ${basic}` },
  });
  const authData = await authRes.json().catch(() => ({}));
  if (!authRes.ok || !authData.authorizationToken || !authData.apiInfo?.storageApi) {
    throw new Error(authData.message || `Backblaze B2 auth failed (${authRes.status}).`);
  }

  const storageApi = authData.apiInfo.storageApi;
  let bucketId = storageApi.bucketId || null;
  if (!bucketId) {
    const listRes = await fetch(`${storageApi.apiUrl}/b2api/v3/b2_list_buckets`, {
      method: 'POST',
      headers: { Authorization: authData.authorizationToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: authData.accountId, bucketName: env.B2_BUCKET_NAME }),
    });
    const listData = await listRes.json().catch(() => ({}));
    if (!listRes.ok || !listData.buckets?.length) {
      throw new Error(listData.message || `Backblaze B2 bucket "${env.B2_BUCKET_NAME}" not found or inaccessible.`);
    }
    bucketId = listData.buckets[0].bucketId;
  }

  const result = {
    token: authData.authorizationToken,
    apiUrl: storageApi.apiUrl,
    downloadUrl: storageApi.downloadUrl,
    bucketId,
  };
  _b2AuthCache = {
    keyId: env.B2_KEY_ID,
    bucketName: env.B2_BUCKET_NAME,
    data: result,
    expiresAt: now + 20 * 60 * 60 * 1000, // 20h (tokens valid for 24h)
  };
  return result;
}

async function b2UploadFile(env, fileName, buffer, contentType) {
  const auth = await b2Authorize(env);
  const upUrlRes = await fetch(`${auth.apiUrl}/b2api/v3/b2_get_upload_url`, {
    method: 'POST',
    headers: { Authorization: auth.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bucketId: auth.bucketId }),
  });
  const upUrlData = await upUrlRes.json().catch(() => ({}));
  if (!upUrlRes.ok || !upUrlData.uploadUrl) {
    throw new Error(upUrlData.message || `Backblaze B2 get_upload_url failed (${upUrlRes.status}).`);
  }

  const digest = await sha1Hex(buffer);
  const uploadRes = await fetch(upUrlData.uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: upUrlData.authorizationToken,
      'X-Bz-File-Name': encodeB2Path(fileName),
      'Content-Type': contentType || 'b2/x-auto',
      'X-Bz-Content-Sha1': digest,
    },
    body: buffer,
  });
  const uploadData = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok) {
    throw new Error(uploadData.message || `Backblaze B2 upload failed (${uploadRes.status}).`);
  }
  return uploadData;
}

async function b2DownloadResponse(env, fileName, isPublicMaterial = false) {
  const auth = await b2Authorize(env);
  const url = `${auth.downloadUrl}/file/${encodeURIComponent(env.B2_BUCKET_NAME)}/${encodeB2Path(fileName)}`;
  const res = await fetch(url, {
    headers: { Authorization: auth.token },
  });
  if (!res.ok) return res;
  const safeFile = (fileName.split('/').pop() || 'file').replace(/"/g, '');
  const headers = new Headers();
  headers.set('Content-Type', res.headers.get('Content-Type') || 'application/octet-stream');
  headers.set('Content-Disposition', `inline; filename="${safeFile}"`);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set(
    'Cache-Control',
    isPublicMaterial ? 'public, max-age=86400, s-maxage=604800' : 'private, max-age=60, no-transform'
  );
  return new Response(res.body, { status: 200, headers });
}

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

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https:; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

function withSecurityHeaders(response) {
  const res = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.headers.set(k, v);
  return res;
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...headers },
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
    return `'${String(val)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\0/g, '\\0')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\x1a/g, '\\Z')}'`;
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

function cleanText(raw, maxLen = 4000) {
  return String(raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function isSafeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (/^\/(files\/(materials|submissions)\/[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+|m\/[a-zA-Z0-9_-]+|tt\/[a-zA-Z0-9_-]+)$/.test(s)) {
    return true;
  }
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseIsoMysql(raw) {
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 19).replace('T', ' ');
}

function isSafeGoogleFormUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'https:') return false;
    return (
      u.hostname === 'forms.gle' ||
      (u.hostname === 'docs.google.com' && u.pathname.startsWith('/forms/'))
    );
  } catch {
    return false;
  }
}

async function auditLog(env, actorEmail, action, target, detail = '') {
  try {
    await tidbQuery(
      env,
      'INSERT INTO audit_logs (id, actor_email, action, target, detail) VALUES (?, ?, ?, ?, ?)',
      [`aud-${crypto.randomUUID().slice(0, 8)}`, actorEmail, action, target, String(detail).slice(0, 500)]
    );
  } catch {
    // Non-blocking audit log write
  }
}

function can(user, action, resource = {}) {
  if (!user) return false;
  // Strictly faculty-only assignment creation (even main_admin cannot create assignments)
  if (action === 'assignment.create') {
    return user.role === 'faculty' && resource.subjectFacultyId === user.id;
  }
  if (user.role === 'main_admin') return true;
  if (action === 'announcement.create') {
    const ids = resource.sectionIds || [];
    return ids.length > 0 && (hasMinRank(user, 'faculty') || (user.role === 'cr_admin' && ids.every((id) => id === user.section_id)));
  }
  if (action === 'announcement.delete') return resource.authorId === user.id;
  if (action === 'material.manage' || action === 'assignment.grade') {
    return hasMinRank(user, 'faculty') && resource.subjectFacultyId === user.id;
  }
  if (action === 'assignment.submit') {
    return (user.role === 'student' || user.role === 'cr_admin') && Boolean(resource.isTargeted);
  }
  if (action === 'cms.edit') return hasMinRank(user, 'cr_admin');
  return false;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/') && !pathname.startsWith('/files/') && !pathname.startsWith('/m/') && !pathname.startsWith('/tt/')) {
      return withSecurityHeaders(await env.ASSETS.fetch(req));
    }

    // CSRF Origin guard for cookie-authenticated state-changing requests
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
      const origin = req.headers.get('origin');
      if (origin && origin !== url.origin) {
        return json({ error: 'Cross-origin request blocked.' }, 403);
      }
    }

    try {
      const domain = env.ALLOWED_EMAIL_DOMAIN || 'vvitu.ac.in';

      if (req.method === 'GET' && pathname === '/api/config') {
        const sections = env.DATABASE_URL
          ? await tidbQuery(env, 'SELECT id, slug, name, semester FROM sections ORDER BY slug').catch(() => [])
          : [];
        const branchRows = env.DATABASE_URL
          ? await tidbQuery(env, 'SELECT DISTINCT branch FROM college_students WHERE branch IS NOT NULL AND branch != \'\' ORDER BY branch').catch(() => [])
          : [];
        const branches = branchRows.length > 0 ? branchRows.map((r) => r.branch) : ['CSE (AI & ML)'];
        return json({
          auth: env.SUPABASE_URL ? 'supabase' : 'unconfigured',
          allowed_email_domain: domain,
          demo_mode: false,
          db: env.DATABASE_URL ? 'tidb' : 'unconfigured',
          storage: b2Configured(env) ? 'backblaze-b2' : 'supabase-storage',
          cdn: b2Configured(env) ? 'cloudflare-edge' : 'supabase-cdn',
          cms: 'tidb-pages',
          sections,
          branches,
        });
      }

      if (req.method === 'GET' && pathname === '/api/health/tidb') {
        await tidbQuery(env, 'SELECT 1 AS ok');
        return json({ ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/auth/signup') {
        const body = await req.json().catch(() => ({}));
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const rollNumber = cleanText(body.roll_number || rollFromEmail(email), 32).toUpperCase();
        const branch = cleanText(body.branch || 'CSE (AI & ML)', 64);
        const sectionSlug = cleanText(body.section_slug || '', 16).toLowerCase();
        const sectionId = ['a', 'b', 'c'].includes(sectionSlug) ? `sec-${sectionSlug}` : null;

        if (!isAllowedEmail(email, domain)) return json({ error: `Only @${domain} email addresses are allowed.` }, 400);
        if (password.length < 6) return json({ error: 'Password must be at least 6 characters.' }, 400);

        // Allow pre-approved staff (Faculty / HOD / Principal / Admin) to bypass student roster check
        const staffAllow = await tidbQuery(env, 'SELECT role FROM role_allowlist WHERE email = ? LIMIT 1', [email]);
        const isStaff = staffAllow.length > 0 && ['faculty', 'hod', 'principal', 'main_admin'].includes(staffAllow[0].role);

        if (!isStaff) {
          if (!rollNumber || !branch || !sectionId) {
            return json({ error: 'Roll number, branch, and section are required.' }, 400);
          }
          const emailRoll = rollFromEmail(email);
          if (!emailRoll || emailRoll !== rollNumber) {
            return json({ error: `Roll number must match your college email prefix (${emailRoll || 'invalid'}).` }, 403);
          }
          const reg = await tidbQuery(
            env,
            'SELECT roll_number, full_name, branch, section_id, claimed_at FROM college_students WHERE UPPER(roll_number) = ? LIMIT 1',
            [rollNumber]
          );
          if (reg.length === 0) {
            return json({ error: `Roll number ${rollNumber} is not in the official college registry. Ask your admin to add it first.` }, 403);
          }
          if (reg[0].claimed_at) {
            return json({ error: `Roll number ${rollNumber} has already been claimed. Sign in instead or contact your admin.` }, 409);
          }
          if (reg[0].section_id !== sectionId) {
            return json({ error: `Section mismatch for ${rollNumber}. Please select your registered section.` }, 403);
          }
          if (String(reg[0].branch).toLowerCase() !== branch.toLowerCase()) {
            return json({ error: `Branch mismatch for ${rollNumber}. Registered branch is ${reg[0].branch}.` }, 403);
          }
        }

        const res = await fetch(`${env.SUPABASE_URL}/auth/v1/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: env.SUPABASE_ANON_KEY },
          body: JSON.stringify({
            email,
            password,
            data: { name: cleanText(body.name || rollNumber, 120), roll_number: rollNumber, branch, section_slug: sectionSlug || null },
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return json({ error: data.msg || data.message || data.error_description || `Signup failed (${res.status}).` }, 400);
        const identities = data.identities || data.user?.identities;
        if (Array.isArray(identities) && identities.length === 0) {
          return json({ error: 'An account with this email already exists. Switch to Sign in and use your original password.' }, 409);
        }
        if (!isStaff) {
          await tidbQuery(env, 'UPDATE college_students SET email = ?, claimed_at = CURRENT_TIMESTAMP WHERE UPPER(roll_number) = ?', [email, rollNumber]);
        }
        return json({ ok: true, user: { id: data.user?.id || data.id, email: data.user?.email || data.email } }, 201);
      }

      if (req.method === 'POST' && pathname === '/api/auth/login') {
        const body = await req.json().catch(() => ({}));
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!email || !password) return json({ error: 'Email and password are required.' }, 400);
        const res = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: env.SUPABASE_ANON_KEY },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data.msg || data.message || data.error_description || '';
          const friendly = /invalid login credentials/i.test(msg)
            ? 'Incorrect email or password. Use the eye icon to verify your password, or click "Forgot password?" below.'
            : msg || `Invalid email or password (${res.status}).`;
          return json({ error: friendly }, 401);
        }
        return json(
          { ok: true, user: { id: data.user?.id, email: data.user?.email } },
          200,
          { 'Set-Cookie': `sb_access_token=${encodeURIComponent(data.access_token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${data.expires_in || 3600}` }
        );
      }

      if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
        const body = await req.json().catch(() => ({}));
        const email = String(body.email || '').trim().toLowerCase();
        if (!isAllowedEmail(email, domain)) {
          return json({ error: `Enter a valid @${domain} email address.` }, 400);
        }
        const redirectTo = `${url.origin}/`;
        const res = await fetch(`${env.SUPABASE_URL}/auth/v1/recover`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: env.SUPABASE_ANON_KEY },
          body: JSON.stringify({ email, redirect_to: redirectTo }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return json({ error: data.msg || data.message || data.error_description || `Could not send reset email (${res.status}).` }, res.status);
        }
        return json({ ok: true, message: `Password reset email requested for ${email}. Check your inbox (and spam/quarantine).` });
      }

      if (req.method === 'POST' && pathname === '/api/auth/update-password') {
        const body = await req.json().catch(() => ({}));
        const accessToken = String(body.access_token || '').trim();
        const password = String(body.password || '');
        if (!accessToken) {
          return json({ error: 'Reset link is missing or invalid. Please request a new password reset email.' }, 400);
        }
        if (password.length < 6) {
          return json({ error: 'Password must be at least 6 characters.' }, 400);
        }
        const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            apikey: env.SUPABASE_ANON_KEY,
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return json({ error: data.msg || data.message || data.error_description || 'Reset link expired or invalid. Please request a new password reset email.' }, res.status);
        }
        return json({ ok: true, message: 'Password updated! You can sign in with your new password now.' });
      }

      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        const token = getCookie(req, 'sb_access_token') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
        if (token && env.SUPABASE_URL && env.SUPABASE_ANON_KEY) {
          await fetch(`${env.SUPABASE_URL}/auth/v1/logout`, {
            method: 'POST',
            headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
          }).catch(() => {});
        }
        return json({ ok: true }, 200, { 'Set-Cookie': 'sb_access_token=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
      }

      const user = await resolveUser(req, env);
      if (!user) return json({ error: 'Authentication required. Please sign in with your @vvitu.ac.in account.' }, 401);

      if (req.method === 'GET' && pathname === '/api/state') {
        const sections = await tidbQuery(env, 'SELECT id, slug, name, semester FROM sections ORDER BY slug');
        const allowed = hasMinRank(user, 'faculty') ? sections.map((s) => s.id) : user.section_id ? [user.section_id] : [];
        const canSeeDrafts = hasMinRank(user, 'cr_admin');
        const announcements = await tidbQuery(env, `SELECT a.id, a.title, a.body, a.is_pinned, a.urgency, a.author_id, u.name AS author_name, u.role AS author_role, a.created_at FROM announcements a JOIN users u ON u.id = a.author_id ORDER BY a.is_pinned DESC, a.created_at DESC`);
        const enrichedAnn = [];
        for (const a of announcements) {
          const ts = await tidbQuery(env, 'SELECT section_id FROM announcement_targets WHERE announcement_id = ?', [a.id]);
          const sectionIds = ts.map((r) => r.section_id);
          if (hasMinRank(user, 'faculty') || a.author_id === user.id || sectionIds.some((id) => allowed.includes(id))) {
            enrichedAnn.push({
              ...a,
              is_pinned: Boolean(Number(a.is_pinned)),
              urgency: a.urgency || 'normal',
              section_ids: sectionIds,
              can_delete: can(user, 'announcement.delete', { authorId: a.author_id }),
            });
          }
        }
        const subjects = await tidbQuery(env, 'SELECT s.id, s.code, s.name, s.faculty_id, u.name AS faculty_name FROM subjects s JOIN users u ON u.id = s.faculty_id ORDER BY s.code');

        // Materials (scoped to allowed sections)
        const matRows = await tidbQuery(
          env,
          `SELECT m.id, m.subject_id, s.code AS subject_code, s.name AS subject_name, s.faculty_id AS subject_faculty_id,
                  m.title, m.kind, m.unit, m.url, m.uploaded_by, u.name AS uploaded_by_name, m.created_at
           FROM materials m
           JOIN subjects s ON s.id = m.subject_id
           JOIN users u ON u.id = m.uploaded_by
           ORDER BY m.created_at DESC`
        );
        const materials = [];
        for (const m of matRows) {
          const ts = await tidbQuery(env, 'SELECT section_id FROM material_targets WHERE material_id = ?', [m.id]);
          const sectionIds = ts.map((r) => r.section_id);
          if (hasMinRank(user, 'faculty') || sectionIds.some((id) => allowed.includes(id))) {
            const shortUrl = isInternalFileUrl(m.url) ? `/m/${encodeURIComponent(m.id)}` : m.url;
            materials.push({ ...m, url: shortUrl, section_ids: sectionIds, can_delete: can(user, 'material.manage', { subjectFacultyId: m.subject_faculty_id }) });
          }
        }

        // Assignments + student submission + faculty grading list
        const asgRows = await tidbQuery(
          env,
          `SELECT a.id, a.subject_id, s.code AS subject_code, s.name AS subject_name, s.faculty_id AS subject_faculty_id,
                  a.title, a.instructions, a.form_url, a.mode, a.max_marks, a.due_at, a.created_by, a.created_at
           FROM assignments a
           JOIN subjects s ON s.id = a.subject_id
           ORDER BY a.due_at ASC`
        );
        const checkRows = await tidbQuery(env, 'SELECT assignment_id FROM student_assignment_checks WHERE student_id = ?', [user.id]).catch(() => []);
        const checkedSet = new Set(checkRows.map((c) => c.assignment_id));
        const assignments = [];
        for (const a of asgRows) {
          const ts = await tidbQuery(env, 'SELECT section_id FROM assignment_targets WHERE assignment_id = ?', [a.id]);
          const sectionIds = ts.map((r) => r.section_id);
          if (!hasMinRank(user, 'faculty') && !sectionIds.some((id) => allowed.includes(id))) continue;
          const canGrade = can(user, 'assignment.grade', { subjectFacultyId: a.subject_faculty_id });
          let mySubmission = null;
          if (user.role === 'student' || user.role === 'cr_admin') {
            const mine = await tidbQuery(
              env,
              'SELECT id, answer_text, marks, feedback, submitted_at, graded_at FROM submissions WHERE assignment_id = ? AND student_id = ? LIMIT 1',
              [a.id, user.id]
            );
            mySubmission = mine[0] || null;
          }
          const submissions = canGrade
            ? await tidbQuery(
                env,
                `SELECT sub.id, sub.student_id, u.name AS student_name, u.roll_number, u.section_id,
                        sub.answer_text, sub.marks, sub.feedback, sub.submitted_at, sub.graded_at
                 FROM submissions sub
                 JOIN users u ON u.id = sub.student_id
                 WHERE sub.assignment_id = ?
                 ORDER BY sub.submitted_at DESC`,
                [a.id]
              )
            : [];
          assignments.push({
            ...a,
            max_marks: Number(a.max_marks),
            section_ids: sectionIds,
            can_grade: canGrade,
            can_delete: canGrade,
            is_checked: checkedSet.has(a.id),
            my_submission: mySubmission ? { ...mySubmission, marks: mySubmission.marks === null ? null : Number(mySubmission.marks) } : null,
            submissions: submissions.map((s) => ({ ...s, marks: s.marks === null ? null : Number(s.marks) })),
          });
        }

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
        const ttPdfRows = timetableSectionId
          ? await tidbQuery(env, 'SELECT section_id, title, pdf_url, updated_at FROM timetable_pdfs WHERE section_id = ? LIMIT 1', [timetableSectionId])
          : [];

        const allowlist = hasMinRank(user, 'faculty')
          ? await tidbQuery(env, 'SELECT email, role, section_id, approved_by, created_at, claimed_at FROM role_allowlist ORDER BY created_at DESC')
          : [];
        const auditLogs = hasMinRank(user, 'hod')
          ? await tidbQuery(env, 'SELECT id, actor_email, action, target, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 25').catch(() => [])
          : [];
        const collegeStudents = hasMinRank(user, 'faculty')
          ? await tidbQuery(env, 'SELECT roll_number, full_name, email, branch, section_id, claimed_at FROM college_students ORDER BY section_id, roll_number').catch(() => [])
          : [];

        return json({
          user,
          permissions: {
            rank: user.rank,
            can_post_announcement: hasMinRank(user, 'cr_admin'),
            can_publish_material: hasMinRank(user, 'faculty'),
            can_create_assignment: user.role === 'faculty',
            can_edit_cms: can(user, 'cms.edit'),
            can_manage_allowlist: hasMinRank(user, 'faculty'),
            is_global_scope: hasMinRank(user, 'faculty'),
          },
          role_meta: ROLE_META,
          users: hasMinRank(user, 'faculty') ? await tidbQuery(env, 'SELECT id, name, email, role, branch, section_id, roll_number FROM users ORDER BY role, name') : [user],
          allowlist,
          college_students: collegeStudents,
          audit_logs: auditLogs,
          sections,
          subjects,
          allowed_sections: allowed,
          announcements: enrichedAnn,
          materials,
          assignments,
          timetable,
          timetable_pdf: ttPdfRows[0]
            ? { ...ttPdfRows[0], pdf_url: isInternalFileUrl(ttPdfRows[0].pdf_url) ? `/tt/${encodeURIComponent(ttPdfRows[0].section_id)}` : ttPdfRows[0].pdf_url }
            : null,
          timetable_section_id: timetableSectionId,
          cms_pages: cmsPages.map((p) => ({ ...p, can_edit: hasMinRank(user, 'faculty') || p.author_id === user.id })),
          stack: { auth: 'supabase', allowed_email_domain: domain, demo_mode: false, db: 'tidb', storage: b2Configured(env) ? 'backblaze-b2' : 'supabase-storage', cdn: b2Configured(env) ? 'cloudflare-edge' : 'supabase-cdn', cms: 'tidb-pages' },
        }, 200, { 'Cache-Control': 'no-store' });
      }

      if (req.method === 'POST' && pathname === '/api/announcements') {
        const body = await req.json().catch(() => ({}));
        const title = cleanText(body.title, 200);
        const text = cleanText(body.body, 4000);
        const isPinned = body.is_pinned ? 1 : 0;
        const urgency = ['normal', 'important', 'urgent'].includes(body.urgency) ? body.urgency : 'normal';
        const sectionIds = Array.isArray(body.section_ids) ? [...new Set(body.section_ids.filter(Boolean))] : [];
        if (!title || !text || sectionIds.length === 0) return json({ error: 'Title, message, and sections are required.' }, 400);
        if (!can(user, 'announcement.create', { sectionIds })) return json({ error: 'Forbidden' }, 403);
        const id = `ann-${crypto.randomUUID().slice(0, 8)}`;
        await tidbQuery(env, 'INSERT INTO announcements (id, title, body, is_pinned, urgency, author_id) VALUES (?, ?, ?, ?, ?, ?)', [id, title, text, isPinned, urgency, user.id]);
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

      if (req.method === 'PATCH' && annDel) {
        const rows = await tidbQuery(env, 'SELECT id, author_id, title, body, urgency, is_pinned FROM announcements WHERE id = ? LIMIT 1', [annDel[1]]);
        if (rows.length === 0) return json({ error: 'Not found' }, 404);
        if (!can(user, 'announcement.delete', { authorId: rows[0].author_id })) return json({ error: 'Forbidden' }, 403);
        const body = await req.json().catch(() => ({}));
        const title = cleanText(body.title ?? rows[0].title, 200);
        const content = cleanText(body.body ?? rows[0].body, 5000);
        const urgency = ['normal', 'important', 'urgent'].includes(body.urgency) ? body.urgency : rows[0].urgency;
        const isPinned = body.is_pinned === undefined ? Boolean(rows[0].is_pinned) : Boolean(body.is_pinned);
        if (!title || !content) return json({ error: 'Title and message are required.' }, 400);
        await tidbQuery(env, 'UPDATE announcements SET title = ?, body = ?, urgency = ?, is_pinned = ? WHERE id = ?', [
          title, content, urgency, isPinned ? 1 : 0, annDel[1],
        ]);
        await auditLog(env, user.email, 'announcement.edit', annDel[1], title);
        return json({ ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/auth/change-password') {
        const token = getCookie(req, 'sb_access_token') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
        if (!token) return json({ error: 'Authentication required.' }, 401);
        const body = await req.json().catch(() => ({}));
        const password = String(body.password || '');
        if (password.length < 6) return json({ error: 'New password must be at least 6 characters.' }, 400);
        const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            apikey: env.SUPABASE_ANON_KEY,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return json({ error: data.msg || data.message || data.error_description || 'Could not update password.' }, res.status);
        }
        await auditLog(env, user.email, 'auth.change_password', user.email);
        return json({ ok: true, message: 'Password updated successfully.' });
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

      if (req.method === 'PATCH' && cmsDel) {
        if (!can(user, 'cms.edit')) return json({ error: 'Forbidden' }, 403);
        const rows = await tidbQuery(env, 'SELECT id, title, summary, body, status FROM cms_pages WHERE id = ? LIMIT 1', [cmsDel[1]]);
        if (rows.length === 0) return json({ error: 'Not found' }, 404);
        const body = await req.json().catch(() => ({}));
        const title = cleanText(body.title ?? rows[0].title, 200);
        const summary = cleanText(body.summary ?? rows[0].summary, 400);
        const content = cleanText(body.body ?? rows[0].body, 20000);
        const status = body.status === 'draft' ? 'draft' : body.status === 'published' ? 'published' : rows[0].status;
        if (!title || !content) return json({ error: 'Title and content are required.' }, 400);
        await tidbQuery(env, 'UPDATE cms_pages SET title = ?, summary = ?, body = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
          title, summary, content, status, cmsDel[1],
        ]);
        await auditLog(env, user.email, 'cms.edit', cmsDel[1], title);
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
        await auditLog(env, user.email, 'subject.create', code, name);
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

      if (req.method === 'POST' && pathname === '/api/materials') {
        const body = await req.json().catch(() => ({}));
        const subjectId = cleanText(body.subject_id, 64);
        const title = cleanText(body.title, 200);
        const kind = cleanText(body.kind || 'notes', 20);
        const unit = cleanText(body.unit || '', 64) || null;
        const link = String(body.url || '').trim();
        const sectionIds = Array.isArray(body.section_ids) ? [...new Set(body.section_ids.filter(Boolean))] : [];
        if (!subjectId || !title || !link || sectionIds.length === 0 || !['notes', 'slides', 'pdf', 'link', 'lab'].includes(kind)) {
          return json({ error: 'All material fields and at least one section are required.' }, 400);
        }
        if (!isSafeHttpUrl(link)) return json({ error: 'Material URL must start with http:// or https://.' }, 400);
        const subRows = await tidbQuery(env, 'SELECT faculty_id FROM subjects WHERE id = ? LIMIT 1', [subjectId]);
        if (!can(user, 'material.manage', { subjectFacultyId: subRows[0]?.faculty_id })) {
          return json({ error: 'Only assigned faculty or Main Admin can publish materials for this subject.' }, 403);
        }
        const id = `mat-${crypto.randomUUID().slice(0, 8)}`;
        await tidbQuery(env, 'INSERT INTO materials (id, subject_id, title, kind, unit, url, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)', [
          id, subjectId, title, kind, unit, link, user.id,
        ]);
        for (const sid of sectionIds) {
          await tidbQuery(env, 'INSERT IGNORE INTO material_targets (material_id, section_id) VALUES (?, ?)', [id, sid]);
        }
        return json({ id }, 201);
      }

      const matDel = pathname.match(/^\/api\/materials\/([^/]+)$/);
      if (req.method === 'DELETE' && matDel) {
        const rows = await tidbQuery(
          env,
          'SELECT m.id, s.faculty_id FROM materials m JOIN subjects s ON s.id = m.subject_id WHERE m.id = ? LIMIT 1',
          [matDel[1]]
        );
        if (rows.length === 0) return json({ error: 'Not found' }, 404);
        if (!can(user, 'material.manage', { subjectFacultyId: rows[0].faculty_id })) return json({ error: 'Forbidden' }, 403);
        await tidbQuery(env, 'DELETE FROM materials WHERE id = ?', [matDel[1]]);
        return json({ ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/assignments') {
        const body = await req.json().catch(() => ({}));
        const subjectId = String(body.subject_id || '').trim();
        const title = String(body.title || '').trim();
        const instructions = String(body.instructions || '').trim();
        const formUrl = String(body.form_url || '').trim() || null;
        const mode = body.mode === 'offline' ? 'offline' : 'online';
        const maxMarks = Number(body.max_marks);
        const dueMysql = parseIsoMysql(body.due_at);
        const sectionIds = Array.isArray(body.section_ids) ? [...new Set(body.section_ids.filter(Boolean))] : [];
        if (!subjectId || !title || !instructions || !dueMysql || sectionIds.length === 0) {
          return json({ error: 'All assignment fields, a valid due date, and at least one section are required.' }, 400);
        }
        if (formUrl && !isSafeGoogleFormUrl(formUrl)) {
          return json({ error: 'Google Form link must be a valid https://docs.google.com/forms/... or https://forms.gle/... URL.' }, 400);
        }
        if (!Number.isInteger(maxMarks) || maxMarks < 1 || maxMarks > 1000) {
          return json({ error: 'Max marks must be a whole number between 1 and 1000.' }, 400);
        }
        const subRows = await tidbQuery(env, 'SELECT faculty_id, code, name FROM subjects WHERE id = ? LIMIT 1', [subjectId]);
        if (!can(user, 'assignment.create', { subjectFacultyId: subRows[0]?.faculty_id })) {
          return json({ error: 'Only assigned faculty (not Main Admin) can create assignments for this subject.' }, 403);
        }
        const id = `asg-${crypto.randomUUID().slice(0, 8)}`;
        await tidbQuery(
          env,
          'INSERT INTO assignments (id, subject_id, title, instructions, form_url, mode, max_marks, due_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, subjectId, title, instructions, formUrl, mode, maxMarks, dueMysql, user.id]
        );
        for (const sid of sectionIds) {
          await tidbQuery(env, 'INSERT IGNORE INTO assignment_targets (assignment_id, section_id) VALUES (?, ?)', [id, sid]);
        }
        // Auto-notify targeted sections when an offline assignment is posted
        if (mode === 'offline') {
          const annId = `ann-${crypto.randomUUID().slice(0, 8)}`;
          const dueLabel = new Date(body.due_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
          const noticeTitle = `Offline Assignment (Active): ${title}`;
          const noticeBody = `${subRows[0]?.code || ''} ${subRows[0]?.name || ''} — Due ${dueLabel} (${maxMarks} pts). Submit offline in class.\n${instructions}`;
          await tidbQuery(env, 'INSERT INTO announcements (id, title, body, author_id) VALUES (?, ?, ?, ?)', [
            annId, noticeTitle.slice(0, 200), noticeBody, user.id,
          ]);
          for (const sid of sectionIds) {
            await tidbQuery(env, 'INSERT IGNORE INTO announcement_targets (announcement_id, section_id) VALUES (?, ?)', [annId, sid]);
          }
          await auditLog(env, user.email, 'assignment.offline_notify', id, noticeTitle);
        }
        return json({ id, mode, notified: mode === 'offline' }, 201);
      }

      const asgDel = pathname.match(/^\/api\/assignments\/([^/]+)$/);
      if (req.method === 'DELETE' && asgDel) {
        const rows = await tidbQuery(
          env,
          'SELECT a.id, a.title, a.mode, s.faculty_id FROM assignments a JOIN subjects s ON s.id = a.subject_id WHERE a.id = ? LIMIT 1',
          [asgDel[1]]
        );
        if (rows.length === 0) return json({ error: 'Assignment not found' }, 404);
        if (!can(user, 'assignment.grade', { subjectFacultyId: rows[0].faculty_id })) {
          return json({ error: 'Forbidden' }, 403);
        }
        await tidbQuery(env, 'DELETE FROM assignments WHERE id = ?', [asgDel[1]]);
        // Also remove the auto-posted offline notice if one was created
        if (rows[0].mode === 'offline') {
          await tidbQuery(env, 'DELETE FROM announcements WHERE title = ?', [`Offline Assignment (Active): ${rows[0].title}`.slice(0, 200)]);
        }
        await auditLog(env, user.email, 'assignment.delete', asgDel[1], rows[0].title);
        return json({ ok: true });
      }

      const checkMatch = pathname.match(/^\/api\/assignments\/([^/]+)\/toggle-check$/);
      if (req.method === 'POST' && checkMatch) {
        const assignmentId = checkMatch[1];
        const existing = await tidbQuery(
          env,
          'SELECT 1 AS ok FROM student_assignment_checks WHERE assignment_id = ? AND student_id = ? LIMIT 1',
          [assignmentId, user.id]
        );
        if (existing.length > 0) {
          await tidbQuery(env, 'DELETE FROM student_assignment_checks WHERE assignment_id = ? AND student_id = ?', [assignmentId, user.id]);
          return json({ ok: true, is_checked: false });
        }
        await tidbQuery(env, 'INSERT INTO student_assignment_checks (assignment_id, student_id) VALUES (?, ?)', [assignmentId, user.id]);
        return json({ ok: true, is_checked: true });
      }

      const submitMatch = pathname.match(/^\/api\/assignments\/([^/]+)\/submit$/);
      if (req.method === 'POST' && submitMatch) {
        const assignmentId = submitMatch[1];
        const body = await req.json().catch(() => ({}));
        const answerText = String(body.answer_text || '').trim();
        if (!answerText) return json({ error: 'Answer cannot be empty.' }, 400);
        const asgMeta = await tidbQuery(env, 'SELECT mode FROM assignments WHERE id = ? LIMIT 1', [assignmentId]);
        if (asgMeta[0]?.mode === 'offline') {
          return json({ error: 'This is an offline assignment — please submit it in class.' }, 400);
        }
        const target = await tidbQuery(
          env,
          'SELECT 1 AS ok FROM assignment_targets WHERE assignment_id = ? AND section_id = ? LIMIT 1',
          [assignmentId, user.section_id]
        );
        if (!can(user, 'assignment.submit', { isTargeted: target.length > 0 })) {
          return json({ error: 'Only students in targeted sections can submit this assignment.' }, 403);
        }
        const existing = await tidbQuery(
          env,
          'SELECT id FROM submissions WHERE assignment_id = ? AND student_id = ? LIMIT 1',
          [assignmentId, user.id]
        );
        if (existing.length > 0) {
          await tidbQuery(env, 'UPDATE submissions SET answer_text = ?, submitted_at = CURRENT_TIMESTAMP WHERE id = ?', [
            answerText, existing[0].id,
          ]);
          return json({ id: existing[0].id, updated: true });
        }
        const id = `subm-${crypto.randomUUID().slice(0, 8)}`;
        await tidbQuery(env, 'INSERT INTO submissions (id, assignment_id, student_id, answer_text) VALUES (?, ?, ?, ?)', [
          id, assignmentId, user.id, answerText,
        ]);
        return json({ id }, 201);
      }

      const gradeMatch = pathname.match(/^\/api\/submissions\/([^/]+)\/grade$/);
      if (req.method === 'POST' && gradeMatch) {
        const rows = await tidbQuery(
          env,
          `SELECT sub.id, a.max_marks, s.faculty_id
           FROM submissions sub
           JOIN assignments a ON a.id = sub.assignment_id
           JOIN subjects s ON s.id = a.subject_id
           WHERE sub.id = ? LIMIT 1`,
          [gradeMatch[1]]
        );
        if (rows.length === 0) return json({ error: 'Submission not found' }, 404);
        if (!can(user, 'assignment.grade', { subjectFacultyId: rows[0].faculty_id })) return json({ error: 'Forbidden' }, 403);
        const body = await req.json().catch(() => ({}));
        const marks = Number(body.marks);
        const maxMarks = Number(rows[0].max_marks);
        if (!Number.isInteger(marks) || marks < 0 || marks > maxMarks) {
          return json({ error: `Marks must be a whole number between 0 and ${maxMarks}.` }, 400);
        }
        await tidbQuery(env, 'UPDATE submissions SET marks = ?, feedback = ?, graded_at = CURRENT_TIMESTAMP WHERE id = ?', [
          marks, String(body.feedback || '').trim(), gradeMatch[1],
        ]);
        await auditLog(env, user.email, 'submission.grade', gradeMatch[1], `${marks}/${maxMarks}`);
        return json({ ok: true });
      }

      const subDel = pathname.match(/^\/api\/subjects\/([^/]+)$/);
      if (req.method === 'DELETE' && subDel) {
        if (!hasMinRank(user, 'main_admin')) return json({ error: 'Forbidden' }, 403);
        await tidbQuery(env, 'DELETE FROM subjects WHERE id = ?', [subDel[1]]);
        await auditLog(env, user.email, 'subject.delete', subDel[1]);
        return json({ ok: true });
      }

      const ttDel = pathname.match(/^\/api\/timetable\/([^/]+)$/);
      if (req.method === 'DELETE' && ttDel) {
        if (!hasMinRank(user, 'faculty')) return json({ error: 'Forbidden' }, 403);
        await tidbQuery(env, 'DELETE FROM timetable_entries WHERE id = ?', [ttDel[1]]);
        return json({ ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/timetable/pdf') {
        if (!hasMinRank(user, 'faculty')) return json({ error: 'Only faculty or Main Admin can update timetable PDFs.' }, 403);
        const body = await req.json().catch(() => ({}));
        const sectionId = String(body.section_id || '').trim();
        const title = String(body.title || 'Official Timetable (PDF)').trim();
        const pdfUrl = String(body.pdf_url || '').trim();
        if (!sectionId || !pdfUrl || !isSafeHttpUrl(pdfUrl)) {
          return json({ error: 'A valid section and http:// or https:// PDF URL are required.' }, 400);
        }
        await tidbQuery(
          env,
          `INSERT INTO timetable_pdfs (section_id, title, pdf_url, uploaded_by)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE title = VALUES(title), pdf_url = VALUES(pdf_url), uploaded_by = VALUES(uploaded_by), updated_at = CURRENT_TIMESTAMP`,
          [sectionId, title, pdfUrl, user.id]
        );
        return json({ ok: true, section_id: sectionId, pdf_url: pdfUrl }, 201);
      }

      const ttPdfDel = pathname.match(/^\/api\/timetable\/pdf\/([^/]+)$/);
      if (req.method === 'DELETE' && ttPdfDel) {
        if (!hasMinRank(user, 'faculty')) return json({ error: 'Forbidden' }, 403);
        await tidbQuery(env, 'DELETE FROM timetable_pdfs WHERE section_id = ?', [ttPdfDel[1]]);
        return json({ ok: true });
      }

      // --- Milestone 2: Supabase Storage uploads (forwards caller JWT so Storage RLS enforces access) ---
      if (req.method === 'POST' && pathname === '/api/storage/upload') {
        const token = getCookie(req, 'sb_access_token') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
        if (!token) return json({ error: 'Authentication required.' }, 401);

        const form = await req.formData().catch(() => null);
        if (!form) return json({ error: 'Expected multipart form upload.' }, 400);
        const bucket = String(form.get('bucket') || 'materials').trim();
        const file = form.get('file');
        if (!(file instanceof File)) return json({ error: 'Please select a file to upload.' }, 400);

        const rules = {
          materials: {
            maxBytes: 25 * 1024 * 1024,
            minRank: 30,
            types: [
              'application/pdf',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'image/png',
              'image/jpeg',
              'image/webp',
            ],
          },
          submissions: {
            maxBytes: 20 * 1024 * 1024,
            minRank: 10,
            types: [
              'application/pdf',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/zip',
              'image/png',
              'image/jpeg',
              'image/webp',
            ],
          },
        };
        const rule = rules[bucket];
        if (!rule) return json({ error: 'Invalid storage bucket.' }, 400);
        if (user.rank < rule.minRank) return json({ error: 'You do not have permission to upload to this bucket.' }, 403);
        if (file.size === 0) return json({ error: 'File is empty.' }, 400);
        if (file.size > rule.maxBytes) {
          return json({ error: `File is too large. Max allowed is ${Math.round(rule.maxBytes / (1024 * 1024))} MB.` }, 400);
        }
        if (!rule.types.includes(file.type)) {
          return json({ error: 'Unsupported file type. Upload a PDF, DOCX, PPTX, ZIP, PNG, JPEG, or WebP file.' }, 400);
        }
        const ext = (file.name.toLowerCase().match(/\.[a-z0-9]+$/) || [''])[0];
        const allowedExts = bucket === 'materials'
          ? ['.pdf', '.pptx', '.docx', '.png', '.jpg', '.jpeg', '.webp']
          : ['.pdf', '.docx', '.zip', '.png', '.jpg', '.jpeg', '.webp'];
        if (!allowedExts.includes(ext)) {
          return json({ error: 'File extension is not allowed.' }, 400);
        }

        const safeName = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'file';
        const objectPath = `${user.id}/${Date.now()}-${safeName}`;
        const fileBuffer = await file.arrayBuffer();

        if (b2Configured(env)) {
          await b2UploadFile(env, `${bucket}/${objectPath}`, fileBuffer, file.type);
          const urlPath = `/files/${bucket}/${objectPath}`;
          return json({ ok: true, bucket, provider: 'backblaze-b2', path: objectPath, url: urlPath }, 201);
        }

        const uploadRes = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${bucket}/${objectPath}`, {
          method: 'POST',
          headers: {
            apikey: env.SUPABASE_ANON_KEY,
            Authorization: `Bearer ${token}`,
            'Content-Type': file.type,
            'x-upsert': 'false',
          },
          body: fileBuffer,
        });
        const uploadData = await uploadRes.json().catch(() => ({}));
        if (!uploadRes.ok) {
          return json({ error: uploadData.message || uploadData.error || `Upload failed (${uploadRes.status}).` }, uploadRes.status);
        }
        const publicUrl = `/files/${bucket}/${objectPath}`;
        return json({ ok: true, bucket, provider: 'supabase-storage', path: objectPath, url: publicUrl }, 201);
      }

      const shortMatMatch = req.method === 'GET' ? pathname.match(/^\/m\/([a-zA-Z0-9_-]+)$/) : null;
      const shortTtMatch = req.method === 'GET' ? pathname.match(/^\/tt\/([a-zA-Z0-9_-]+)$/) : null;
      if (shortMatMatch || shortTtMatch) {
        let rawTargetUrl = null;
        if (shortMatMatch) {
          const matId = shortMatMatch[1];
          const rows = await tidbQuery(env, 'SELECT id, url FROM materials WHERE id = ? LIMIT 1', [matId]);
          if (!rows.length) return json({ error: 'Material not found.' }, 404);
          if (!hasMinRank(user, 'faculty')) {
            const ts = await tidbQuery(env, 'SELECT section_id FROM material_targets WHERE material_id = ?', [matId]);
            const allowed = user.section_id ? [user.section_id] : [];
            if (!ts.some((r) => allowed.includes(r.section_id))) return json({ error: 'Forbidden' }, 403);
          }
          rawTargetUrl = rows[0].url;
        } else {
          const secId = shortTtMatch[1];
          if (!hasMinRank(user, 'faculty') && user.section_id !== secId) return json({ error: 'Forbidden' }, 403);
          const rows = await tidbQuery(env, 'SELECT pdf_url FROM timetable_pdfs WHERE section_id = ? LIMIT 1', [secId]);
          if (!rows.length) return json({ error: 'Timetable PDF not found.' }, 404);
          rawTargetUrl = rows[0].pdf_url;
        }
        const obj = extractInternalObject(rawTargetUrl);
        if (!obj) return Response.redirect(rawTargetUrl, 302);
        if (b2Configured(env)) {
          const b2Res = await b2DownloadResponse(env, `${obj.bucket}/${obj.path}`, true);
          if (b2Res.ok) return b2Res;
          if (b2Res.status !== 404) return json({ error: 'Could not retrieve file from storage.' }, b2Res.status);
        }
        return Response.redirect(`${env.SUPABASE_URL}/storage/v1/object/public/${obj.bucket}/${obj.path}`, 302);
      }

      const cleanFileMatch = req.method === 'GET' ? pathname.match(/^\/files\/(materials|submissions)\/([a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+)$/) : null;
      if (cleanFileMatch || (req.method === 'GET' && pathname === '/api/storage/file')) {
        const bucket = cleanFileMatch ? cleanFileMatch[1] : (url.searchParams.get('bucket') || 'materials');
        const objectPath = cleanFileMatch ? cleanFileMatch[2] : (url.searchParams.get('path') || '');
        if ((bucket !== 'materials' && bucket !== 'submissions') || !objectPath) return json({ error: 'Invalid file request.' }, 400);
        if (objectPath.includes('..') || objectPath.includes('\\') || !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(objectPath)) {
          return json({ error: 'Invalid file path.' }, 400);
        }
        const isSubmission = bucket === 'submissions';
        if (isSubmission) {
          const ownerPrefix = objectPath.split('/')[0];
          if (ownerPrefix !== user.id && !hasMinRank(user, 'faculty')) {
            return json({ error: 'Forbidden' }, 403);
          }
        }
        if (b2Configured(env)) {
          const b2Res = await b2DownloadResponse(env, `${bucket}/${objectPath}`, !isSubmission);
          if (b2Res.ok) return b2Res;
          if (b2Res.status !== 404) {
            return json({ error: 'Could not retrieve file from storage.' }, b2Res.status);
          }
        }
        if (isSubmission) {
          const token = getCookie(req, 'sb_access_token') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
          const signRes = await fetch(`${env.SUPABASE_URL}/storage/v1/object/sign/${bucket}/${objectPath}`, {
            method: 'POST',
            headers: {
              apikey: env.SUPABASE_ANON_KEY,
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ expiresIn: 120 }),
          });
          const signData = await signRes.json().catch(() => ({}));
          if (!signRes.ok || !signData.signedURL) {
            return json({ error: signData.message || 'Could not generate download link.' }, 400);
          }
          return Response.redirect(`${env.SUPABASE_URL}/storage/v1${signData.signedURL}`, 302);
        }
        return Response.redirect(`${env.SUPABASE_URL}/storage/v1/object/public/materials/${objectPath}`, 302);
      }

      if (req.method === 'GET' && pathname === '/api/storage/signed') {
        const token = getCookie(req, 'sb_access_token') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const bucket = url.searchParams.get('bucket') || 'submissions';
        const objectPath = url.searchParams.get('path') || '';
        if (bucket !== 'submissions' || !objectPath) return json({ error: 'Invalid file request.' }, 400);
        if (objectPath.includes('..') || objectPath.includes('\\') || !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(objectPath)) {
          return json({ error: 'Invalid file path.' }, 400);
        }
        const ownerPrefix = objectPath.split('/')[0];
        if (ownerPrefix !== user.id && !hasMinRank(user, 'faculty')) {
          return json({ error: 'Forbidden' }, 403);
        }
        if (b2Configured(env)) {
          const b2Res = await b2DownloadResponse(env, `submissions/${objectPath}`, false);
          if (b2Res.ok) return b2Res;
          if (b2Res.status !== 404) {
            return json({ error: 'Could not retrieve submission file.' }, b2Res.status);
          }
        }
        const signRes = await fetch(`${env.SUPABASE_URL}/storage/v1/object/sign/${bucket}/${objectPath}`, {
          method: 'POST',
          headers: {
            apikey: env.SUPABASE_ANON_KEY,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ expiresIn: 120 }),
        });
        const signData = await signRes.json().catch(() => ({}));
        if (!signRes.ok || !signData.signedURL) {
          return json({ error: signData.message || 'Could not generate download link.' }, 400);
        }
        return Response.redirect(`${env.SUPABASE_URL}/storage/v1${signData.signedURL}`, 302);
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
        if (email === user.email.toLowerCase()) {
          return json({ error: 'You cannot change or demote your own role.' }, 400);
        }
        if (!ROLE_RANKS[targetRole]) return json({ error: 'Invalid role.' }, 400);
        if (rankOf(user) <= rankOf(targetRole)) {
          return json({ error: 'You can only pre-approve or promote roles strictly below your own rank.' }, 403);
        }
        // Prevent lower-ranked users from demoting or modifying equal/higher-ranked users
        const existingAllow = await tidbQuery(env, 'SELECT role FROM role_allowlist WHERE email = ? LIMIT 1', [email]);
        if (existingAllow.length > 0 && rankOf(user) <= rankOf(existingAllow[0].role)) {
          return json({ error: 'You cannot modify a position equal to or higher than your own rank.' }, 403);
        }
        const existing = await tidbQuery(env, 'SELECT id, role FROM users WHERE lower(email) = ? LIMIT 1', [email]);
        if (existing.length > 0 && rankOf(user) <= rankOf(existing[0].role)) {
          return json({ error: 'You cannot modify or demote a user equal to or higher than your own rank.' }, 403);
        }
        await tidbQuery(
          env,
          `INSERT INTO role_allowlist (email, role, section_id, approved_by)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE role = VALUES(role), section_id = VALUES(section_id), approved_by = VALUES(approved_by)`,
          [email, targetRole, sectionId, user.email]
        );
        // Immediately elevate existing registered user if present
        if (existing.length > 0) {
          await tidbQuery(env, 'UPDATE users SET role = ?, section_id = COALESCE(?, section_id) WHERE id = ?', [
            targetRole,
            sectionId,
            existing[0].id,
          ]);
          await tidbQuery(env, 'UPDATE role_allowlist SET claimed_at = CURRENT_TIMESTAMP WHERE email = ?', [email]);
        }
        await auditLog(env, user.email, 'allowlist.approve', email, `${targetRole}${sectionId ? ` (${sectionId})` : ''}`);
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
        await tidbQuery(env, "UPDATE users SET role = 'student' WHERE lower(email) = ? AND role = ?", [targetEmail, rows[0].role]);
        await auditLog(env, user.email, 'allowlist.revoke', targetEmail, rows[0].role);
        return json({ ok: true });
      }

      if (req.method === 'GET' && pathname === '/api/admin/students') {
        if (!hasMinRank(user, 'faculty')) return json({ error: 'Forbidden' }, 403);
        const rows = await tidbQuery(env, 'SELECT roll_number, full_name, email, branch, section_id, claimed_at FROM college_students ORDER BY section_id, roll_number');
        return json({ students: rows });
      }

      if (req.method === 'POST' && pathname === '/api/admin/students') {
        if (!hasMinRank(user, 'hod')) return json({ error: 'Only HOD, Principal, or Main Admin can add students to the registry.' }, 403);
        const body = await req.json().catch(() => ({}));
        const roll = cleanText(body.roll_number, 32).toUpperCase();
        const fullName = cleanText(body.full_name, 120);
        const branch = cleanText(body.branch || 'CSE (AI & ML)', 64);
        const secRaw = cleanText(body.section_id || 'sec-a', 16).toLowerCase();
        const sectionId = ['sec-a', 'sec-b', 'sec-c'].includes(secRaw) ? secRaw : `sec-${secRaw}`;
        const email = body.email ? cleanText(body.email, 255).toLowerCase() : null;
        if (!roll || !fullName || !branch || !['sec-a', 'sec-b', 'sec-c'].includes(sectionId)) {
          return json({ error: 'Roll number, full name, branch, and valid section (a/b/c) are required.' }, 400);
        }
        await tidbQuery(
          env,
          `INSERT INTO college_students (roll_number, full_name, email, branch, section_id)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), email = VALUES(email), branch = VALUES(branch), section_id = VALUES(section_id)`,
          [roll, fullName, email, branch, sectionId]
        );
        await auditLog(env, user.email, 'student.register', roll, `${fullName} · ${branch} · ${sectionId}`);
        return json({ ok: true, roll_number: roll }, 201);
      }

      if (req.method === 'POST' && pathname === '/api/admin/students/bulk') {
        if (!hasMinRank(user, 'hod')) return json({ error: 'Only HOD, Principal, or Main Admin can bulk import students.' }, 403);
        const body = await req.json().catch(() => ({}));
        const lines = String(body.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length === 0 || lines.length > 500) return json({ error: 'Provide 1–500 CSV lines: roll_number,full_name,branch,section,email' }, 400);
        let imported = 0;
        let skipped = 0;
        for (const line of lines) {
          const [rawRoll, rawName, rawBranch, rawSec, rawEmail] = line.split(',').map((s) => String(s || '').trim());
          const roll = rawRoll.toUpperCase();
          if (!roll || roll === 'ROLL_NUMBER' || !rawName) { skipped += 1; continue; }
          const branch = rawBranch || 'CSE (AI & ML)';
          const secNorm = rawSec.toLowerCase();
          const sectionId = ['sec-a', 'sec-b', 'sec-c'].includes(secNorm) ? secNorm : ['a', 'b', 'c'].includes(secNorm) ? `sec-${secNorm}` : 'sec-a';
          const email = rawEmail ? rawEmail.toLowerCase() : null;
          await tidbQuery(
            env,
            `INSERT INTO college_students (roll_number, full_name, email, branch, section_id)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), email = VALUES(email), branch = VALUES(branch), section_id = VALUES(section_id)`,
            [roll, rawName, email, branch, sectionId]
          );
          imported += 1;
        }
        await auditLog(env, user.email, 'student.bulk_import', `${imported} students`, `${skipped} skipped`);
        return json({ ok: true, imported, skipped }, 201);
      }

      const stuDel = pathname.match(/^\/api\/admin\/students\/([^/]+)$/);
      if (req.method === 'DELETE' && stuDel) {
        if (!hasMinRank(user, 'hod')) return json({ error: 'Forbidden' }, 403);
        const roll = decodeURIComponent(stuDel[1]).toUpperCase();
        await tidbQuery(env, 'DELETE FROM college_students WHERE roll_number = ?', [roll]);
        await auditLog(env, user.email, 'student.remove', roll);
        return json({ ok: true });
      }

      if (req.method === 'GET' && pathname === '/api/admin/audit') {
        if (!hasMinRank(user, 'hod')) return json({ error: 'Forbidden' }, 403);
        const rows = await tidbQuery(env, 'SELECT id, actor_email, action, target, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 50');
        return json({ audit_logs: rows });
      }

      // --- Milestone 5: Bulk CSV allowlist import & full JSON backup export ---
      if (req.method === 'POST' && pathname === '/api/admin/allowlist/bulk') {
        if (!hasMinRank(user, 'hod')) return json({ error: 'Only HOD, Principal, or Main Admin can bulk import positions.' }, 403);
        const body = await req.json().catch(() => ({}));
        const raw = String(body.csv || '');
        const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length === 0 || lines.length > 500) {
          return json({ error: 'Provide between 1 and 500 CSV lines (email,role,section_id).' }, 400);
        }
        let imported = 0;
        let skipped = 0;
        for (const line of lines) {
          const [rawEmail, rawRole, rawSec] = line.split(',').map((s) => String(s || '').trim());
          const email = rawEmail.toLowerCase();
          if (email === 'email' || !isAllowedEmail(email, domain)) { skipped += 1; continue; }
          if (email === user.email.toLowerCase()) { skipped += 1; continue; }
          const role = ROLE_RANKS[rawRole] ? rawRole : 'student';
          if (rankOf(user) <= rankOf(role)) { skipped += 1; continue; }
          const existingAllow = await tidbQuery(env, 'SELECT role FROM role_allowlist WHERE email = ? LIMIT 1', [email]);
          if (existingAllow.length > 0 && rankOf(user) <= rankOf(existingAllow[0].role)) { skipped += 1; continue; }
          const existing = await tidbQuery(env, 'SELECT id, role FROM users WHERE lower(email) = ? LIMIT 1', [email]);
          if (existing.length > 0 && rankOf(user) <= rankOf(existing[0].role)) { skipped += 1; continue; }
          const sectionId = rawSec ? (['sec-a', 'sec-b', 'sec-c'].includes(rawSec) ? rawSec : ['a', 'b', 'c'].includes(rawSec.toLowerCase()) ? `sec-${rawSec.toLowerCase()}` : null) : null;
          await tidbQuery(
            env,
            `INSERT INTO role_allowlist (email, role, section_id, approved_by)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE role = VALUES(role), section_id = VALUES(section_id), approved_by = VALUES(approved_by)`,
            [email, role, sectionId, user.email]
          );
          if (existing.length > 0) {
            await tidbQuery(env, 'UPDATE users SET role = ?, section_id = COALESCE(?, section_id) WHERE id = ?', [role, sectionId, existing[0].id]);
            await tidbQuery(env, 'UPDATE role_allowlist SET claimed_at = CURRENT_TIMESTAMP WHERE email = ?', [email]);
          }
          imported += 1;
        }
        await auditLog(env, user.email, 'allowlist.bulk_import', `${imported} rows`, `${skipped} skipped`);
        return json({ ok: true, imported, skipped }, 201);
      }

      if (req.method === 'GET' && pathname === '/api/admin/backup') {
        if (!hasMinRank(user, 'main_admin')) return json({ error: 'Only Main Admin can export backups.' }, 403);
        const tables = ['sections', 'users', 'subjects', 'announcements', 'announcement_targets', 'materials', 'material_targets', 'assignments', 'assignment_targets', 'submissions', 'timetable_entries', 'timetable_pdfs', 'cms_pages', 'role_allowlist', 'audit_logs'];
        const snapshot = { exported_at: new Date().toISOString(), exported_by: user.email, tables: {} };
        for (const t of tables) {
          snapshot.tables[t] = await tidbQuery(env, `SELECT * FROM ${t}`).catch(() => []);
        }
        await auditLog(env, user.email, 'backup.export', 'full-snapshot', `${tables.length} tables`);
        return new Response(JSON.stringify(snapshot, null, 2), {
          status: 200,
          headers: {
            ...SECURITY_HEADERS,
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="classhub-backup-${new Date().toISOString().slice(0, 10)}.json"`,
          },
        });
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error('Worker error:', err);
      return json({ error: 'Internal server error' }, 500);
    }
  },
};

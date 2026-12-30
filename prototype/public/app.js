let state = null;
let currentTab = (location.hash || '#overview').slice(1);
let materialSubjectFilter = 'all';
let materialUnitFilter = 'all';
let materialTypeFilter = 'all';
let timetableSectionFilter = null;
let timetableDayFilter = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
if (!['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(timetableDayFilter)) timetableDayFilter = 'all';
let timetableBatchFilter = 'all';
let searchQuery = '';
let assignmentStatusFilter = 'all';
let knownAnnIds = null;
let knownAsgIds = null;
let knownMatIds = null;
let liveSyncTimer = null;

const ROLE_LABELS = {
  student: 'Student',
  cr_admin: 'CR Admin',
  faculty: 'Faculty',
  hod: 'HOD',
  principal: 'Principal',
  main_admin: 'Main Admin',
};

const appEl = document.getElementById('app');
const sidebarEl = document.getElementById('sidebar');
const topbarEl = document.getElementById('topbar');
const crumbEl = document.getElementById('crumb');
const adminGroupLabel = document.getElementById('admin-group-label');
const adminNavBtn = document.getElementById('admin-nav-btn');
const adminMobBtn = document.getElementById('admin-mob-btn');
const themeLabelEl = document.getElementById('theme-label');
const navEl = document.getElementById('nav');
const signoutBtn = document.getElementById('signout-btn');
const profileWrap = document.getElementById('profile-wrap');
const profileBtn = document.getElementById('profile-btn');
const profileMenu = document.getElementById('profile-menu');
const themeToggle = document.getElementById('theme-toggle');
const roleHintEl = document.getElementById('role-hint');
const toastEl = document.getElementById('toast');

// Day / Night theme with squash animation
const savedTheme = localStorage.getItem('classhub_theme') || 'light';
document.documentElement.dataset.theme = savedTheme;
if (themeLabelEl) themeLabelEl.textContent = savedTheme === 'dark' ? 'Dark' : 'Light';
themeToggle.addEventListener('click', () => {
  themeToggle.classList.add('is-squashing');
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  if (themeLabelEl) themeLabelEl.textContent = next === 'dark' ? 'Dark' : 'Light';
  localStorage.setItem('classhub_theme', next);
  setTimeout(() => themeToggle.classList.remove('is-squashing'), 180);
});

// Profile dropdown toggle
profileBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const open = profileMenu.hidden;
  profileMenu.hidden = !open;
  profileBtn.setAttribute('aria-expanded', String(open));
});
document.addEventListener('click', () => {
  profileMenu.hidden = true;
  profileBtn.setAttribute('aria-expanded', 'false');
});

// Hold-to-delete (1 second press) helper
function bindHoldToDelete(selector, onConfirm) {
  appEl.querySelectorAll(selector).forEach((btn) => {
    let timer = null;
    const label = btn.textContent;
    btn.title = 'Hold 1 second to delete';

    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      btn.classList.remove('is-holding');
      btn.textContent = label;
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      cancel();
      btn.classList.add('is-holding');
      btn.textContent = 'Hold…';
      timer = setTimeout(async () => {
        timer = null;
        btn.classList.remove('is-holding');
        const target = btn.closest('.list-item, tr, .panel');
        if (target) target.classList.add('is-popping');
        await new Promise((r) => setTimeout(r, 290));
        await onConfirm(btn);
      }, 1000);
    });
    btn.addEventListener('pointerup', cancel);
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('pointercancel', cancel);
  });
}

function defaultTabForRole() {
  return 'overview';
}

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeUrl(raw) {
  try {
    const u = new URL(String(raw ?? ''));
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '#';
  } catch {
    return '#';
  }
}

function sectionShort(id) {
  return id.replace('sec-', 'Sec ').toUpperCase();
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function fmtRelative(iso) {
  const diffMs = new Date(iso).getTime() - Date.now();
  const hours = Math.ceil(diffMs / 3600_000);
  const days = Math.ceil(diffMs / 86400_000);
  if (diffMs < 0) return `Overdue · ${fmtDate(iso)}`;
  if (hours <= 24) return `Due in ${Math.max(1, hours)}h · ${fmtDate(iso)}`;
  if (days === 1) return `Due tomorrow · ${fmtDate(iso)}`;
  return `Due in ${days} days · ${fmtDate(iso)}`;
}

function dueBadge(asg) {
  if (asg.my_submission?.marks !== null && asg.my_submission?.marks !== undefined) {
    return `<span class="tag tag-ok">Graded ${asg.my_submission.marks}/${asg.max_marks}</span>`;
  }
  if (asg.my_submission) return `<span class="tag tag-ok">Submitted</span>`;
  if (asg.mode === 'offline') return `<span class="tag tag-ok">Active · Offline</span>`;
  const diffHrs = (new Date(asg.due_at).getTime() - Date.now()) / 3600_000;
  if (diffHrs < 0) return `<span class="tag tag-urgent">Overdue</span>`;
  if (diffHrs <= 48) return `<span class="tag tag-warn">Due soon</span>`;
  return `<span class="tag">Online</span>`;
}

function timeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isClassLiveNow(entry) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const now = new Date();
  if (entry.day !== days[now.getDay()]) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  return cur >= timeToMinutes(entry.start_time) && cur <= timeToMinutes(entry.end_time);
}

function getNextClassToday(timetable) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const now = new Date();
  const today = days[now.getDay()];
  const cur = now.getHours() * 60 + now.getMinutes();
  const todays = (timetable || []).filter((t) => t.day === today).sort((a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time));
  const live = todays.find((t) => cur >= timeToMinutes(t.start_time) && cur <= timeToMinutes(t.end_time));
  if (live) return { entry: live, label: `Live now · Room ${live.room}` };
  const upcoming = todays.find((t) => timeToMinutes(t.start_time) > cur);
  if (upcoming) {
    const mins = timeToMinutes(upcoming.start_time) - cur;
    const label = mins < 60 ? `In ${mins}m · Room ${upcoming.room}` : `In ${Math.floor(mins / 60)}h ${mins % 60}m · Room ${upcoming.room}`;
    return { entry: upcoming, label };
  }
  return null;
}

function downloadIcs(asg) {
  const start = new Date(asg.due_at);
  const end = new Date(start.getTime() + 30 * 60_000);
  const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ClassHub//VVITU//EN',
    'BEGIN:VEVENT',
    `UID:${asg.id}@classhub.vvitu`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${asg.subject_code}: ${asg.title}`,
    `DESCRIPTION:${String(asg.instructions || '').replace(/\n/g, ' ')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${asg.subject_code}-${asg.id}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

let toastTimer;
function showToast(msg, isError = false) {
  toastEl.textContent = msg;
  toastEl.className = isError ? 'toast error' : 'toast';
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 2800);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const EYE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.8 5.2A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1"/><path d="M6.6 6.6C4.1 8.3 2 12 2 12s3.5 7 10 7a10.4 10.4 0 0 0 4.3-.9"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

function renderAuthGate(mode = 'login', banner = null) {
  if (sidebarEl) sidebarEl.hidden = true;
  if (topbarEl) topbarEl.hidden = true;
  profileMenu.hidden = true;
  roleHintEl.textContent = 'Academic Portal';
  const isSignup = mode === 'signup';

  const bannerHtml = banner
    ? `<div style="margin-bottom:14px;padding:9px 11px;border-radius:6px;font-size:12.5px;border:1px solid ${banner.ok ? '#bbf7d0' : '#fecaca'};background:${banner.ok ? '#f0fdf4' : '#fef2f2'};color:${banner.ok ? '#15803d' : '#b91c1c'}">${esc(banner.text)}</div>`
    : '';

  appEl.innerHTML = `
    <div style="max-width:420px;margin:52px auto">
      <div class="panel" style="padding:26px">
        <h1 class="page-title" style="margin-bottom:4px">ClassHub</h1>
        <p class="page-subtitle" style="margin-bottom:18px">Academic workspace for <strong>@vvitu.ac.in</strong> accounts.</p>

        <div style="display:flex;gap:4px;padding:4px;background:var(--subtle);border:1px solid var(--border);border-radius:6px;margin-bottom:18px">
          <button type="button" id="tab-login" class="nav-link ${!isSignup ? 'active' : ''}" style="flex:1;background:${!isSignup ? 'var(--surface)' : 'transparent'};border:${!isSignup ? '1px solid var(--border)' : '1px solid transparent'}">Sign in</button>
          <button type="button" id="tab-signup" class="nav-link ${isSignup ? 'active' : ''}" style="flex:1;background:${isSignup ? 'var(--surface)' : 'transparent'};border:${isSignup ? '1px solid var(--border)' : '1px solid transparent'}">Create account</button>
        </div>

        ${bannerHtml}

        ${
          isSignup
            ? `<form id="sb-signup-form" class="form" style="padding:0">
                <div class="field">
                  <label for="su-name">Full name</label>
                  <input id="su-name" class="input" name="name" placeholder="Enter your full name" autocomplete="name" required />
                </div>
                <div class="field">
                  <label for="su-email">College email</label>
                  <input id="su-email" class="input" name="email" type="email" placeholder="rollnumber@vvitu.ac.in" autocomplete="email" autocapitalize="none" required />
                  <span id="roll-preview" class="item-meta" style="margin-top:2px">Verified against the official college registry</span>
                </div>
                <div class="form-row">
                  <div class="field">
                    <label for="su-roll">Roll number</label>
                    <input id="su-roll" class="input mono" name="roll_number" placeholder="e.g. 2025DAMBT10740" autocapitalize="characters" required />
                  </div>
                  <div class="field">
                    <label for="su-branch">Branch</label>
                    <select id="su-branch" class="select" name="branch" required>
                      <option value="CSE (AI & ML)">CSE (AI &amp; ML)</option>
                      <option value="CSE">CSE</option>
                      <option value="IT">IT</option>
                      <option value="ECE">ECE</option>
                      <option value="EEE">EEE</option>
                      <option value="MECH">MECH</option>
                      <option value="CIVIL">CIVIL</option>
                    </select>
                  </div>
                </div>
                <div class="field">
                  <label for="su-section">Section</label>
                  <select id="su-section" class="select" name="section_slug" required>
                    <option value="">Loading sections...</option>
                  </select>
                </div>
                <div class="form-row">
                  <div class="field">
                    <label for="su-password">Password</label>
                    <div class="pw-wrap">
                      <input id="su-password" class="input" name="password" type="password" placeholder="Min 6 chars" minlength="6" autocomplete="new-password" required />
                      <button type="button" class="pw-toggle" data-peek="su-password" aria-label="Show password">${EYE_ICON}</button>
                    </div>
                  </div>
                  <div class="field">
                    <label for="su-confirm">Confirm</label>
                    <div class="pw-wrap">
                      <input id="su-confirm" class="input" name="confirm" type="password" placeholder="Repeat password" minlength="6" autocomplete="new-password" required />
                      <button type="button" class="pw-toggle" data-peek="su-confirm" aria-label="Show password">${EYE_ICON}</button>
                    </div>
                  </div>
                </div>
                <button id="su-submit-btn" class="btn btn-primary" type="submit" style="margin-top:4px;width:100%">Create account</button>
              </form>`
            : `<form id="sb-login-form" class="form" style="padding:0" method="post" action="/api/auth/login" autocomplete="on">
                <div class="field">
                  <label for="sb-email">College email</label>
                  <input id="sb-email" class="input" name="email" type="email" placeholder="rollnumber@vvitu.ac.in" autocomplete="username email" autocapitalize="none" spellcheck="false" required />
                </div>
                <div class="field">
                  <div style="display:flex;justify-content:space-between;align-items:baseline">
                    <label for="sb-password">Password</label>
                    <button type="button" id="forgot-pw-link" style="background:none;border:none;padding:0;font:inherit;font-size:12px;color:var(--link);cursor:pointer">Forgot password?</button>
                  </div>
                  <div class="pw-wrap">
                    <input id="sb-password" class="input" name="password" type="password" placeholder="••••••••" minlength="6" autocomplete="current-password" autocapitalize="none" autocorrect="off" required />
                    <button type="button" class="pw-toggle" data-peek="sb-password" aria-label="Show password">${EYE_ICON}</button>
                  </div>
                </div>
                <button id="sb-submit-btn" class="btn btn-primary" type="submit" style="margin-top:4px;width:100%">Sign in</button>
              </form>`
        }
      </div>
    </div>
  `;

  document.getElementById('tab-login').addEventListener('click', () => renderAuthGate('login'));
  document.getElementById('tab-signup').addEventListener('click', () => renderAuthGate('signup'));

  appEl.querySelectorAll('[data-peek]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.peek);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = show ? EYE_OFF_ICON : EYE_ICON;
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });

  document.getElementById('forgot-pw-link')?.addEventListener('click', async () => {
    const emailInput = document.getElementById('sb-email');
    const email = String(emailInput?.value || '').trim();
    if (!email || !email.toLowerCase().endsWith('@vvitu.ac.in')) {
      renderAuthGate('login', { ok: false, text: 'Enter your @vvitu.ac.in email above first, then click "Forgot password?".' });
      return;
    }
    try {
      const res = await api('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      renderAuthGate('login', { ok: true, text: res.message || 'Password reset email sent.' });
    } catch (err) {
      renderAuthGate('login', { ok: false, text: err.message });
    }
  });

  const loginForm = document.getElementById('sb-login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('sb-submit-btn');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span><span>Signing in…</span>';
      }
      const fd = new FormData(loginForm);
      try {
        await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: fd.get('email'), password: fd.get('password') }),
        });
        await refresh(true);
      } catch (err) {
        renderAuthGate('login', { ok: false, text: err.message });
      }
    });
  }

  const signupForm = document.getElementById('sb-signup-form');
  if (signupForm) {
    const secSelect = document.getElementById('su-section');
    api('/api/config')
      .then((cfg) => {
        const list = cfg.sections || [];
        secSelect.innerHTML = list.length
          ? list.map((s) => `<option value="${esc(s.slug)}">${esc(s.name)}</option>`).join('')
          : `<option value="">No sections configured</option>`;
      })
      .catch(() => {
        secSelect.innerHTML = `<option value="">Unable to load sections</option>`;
      });

    const emailInput = document.getElementById('su-email');
    const rollInput = document.getElementById('su-roll');
    const preview = document.getElementById('roll-preview');
    emailInput.addEventListener('input', () => {
      const val = emailInput.value.trim();
      const at = val.indexOf('@');
      if (val.toLowerCase().endsWith('@vvitu.ac.in') && at > 0) {
        const extracted = val.slice(0, at).toUpperCase();
        if (rollInput && !rollInput.dataset.touched) rollInput.value = extracted;
        preview.textContent = `Roll number: ${extracted}`;
        preview.style.color = 'var(--ok)';
      } else {
        preview.textContent = 'Must end with @vvitu.ac.in';
        preview.style.color = 'var(--muted)';
      }
    });
    if (rollInput) rollInput.addEventListener('input', () => { rollInput.dataset.touched = '1'; });

    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(signupForm);
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');
      const confirm = String(fd.get('confirm') || '');
      if (!email.toLowerCase().endsWith('@vvitu.ac.in')) {
        return renderAuthGate('signup', { ok: false, text: 'Only @vvitu.ac.in email addresses are allowed.' });
      }
      if (password !== confirm) {
        return renderAuthGate('signup', { ok: false, text: 'Passwords do not match.' });
      }
      const suBtn = document.getElementById('su-submit-btn');
      if (suBtn) {
        suBtn.disabled = true;
        suBtn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span><span>Creating account…</span>';
      }
      try {
        await api('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            name: fd.get('name'),
            email,
            roll_number: String(fd.get('roll_number') || '').trim().toUpperCase(),
            branch: fd.get('branch'),
            section_slug: fd.get('section_slug'),
            password,
          }),
        });
        renderAuthGate('login', {
          ok: true,
          text: 'Account created! You can sign in now.',
        });
      } catch (err) {
        renderAuthGate('signup', { ok: false, text: err.message });
      }
    });
  }
}

function isUserEditing() {
  const active = document.activeElement;
  if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return true;
  if (appEl.querySelector('details.composer[open]')) return true;
  return false;
}

function detectLiveUpdates(nextState) {
  const nextAnn = new Set((nextState.announcements || []).map((a) => a.id));
  const nextAsg = new Set((nextState.assignments || []).map((a) => a.id));
  const nextMat = new Set((nextState.materials || []).map((m) => m.id));

  if (knownAnnIds !== null) {
    const newAnn = (nextState.announcements || []).find((a) => !knownAnnIds.has(a.id));
    const newAsg = (nextState.assignments || []).find((a) => !knownAsgIds.has(a.id));
    const newMat = (nextState.materials || []).find((m) => !knownMatIds.has(m.id));
    if (newAnn) {
      showToast(`New notice: ${newAnn.title}`);
    } else if (newAsg) {
      showToast(`New assignment: ${newAsg.title}`);
    } else if (newMat) {
      showToast(`New material: ${newMat.title}`);
    }
    const changed = Boolean(
      newAnn || newAsg || newMat ||
      nextAnn.size !== knownAnnIds.size ||
      nextAsg.size !== knownAsgIds.size ||
      nextMat.size !== knownMatIds.size
    );
    knownAnnIds = nextAnn;
    knownAsgIds = nextAsg;
    knownMatIds = nextMat;
    return changed;
  }

  knownAnnIds = nextAnn;
  knownAsgIds = nextAsg;
  knownMatIds = nextMat;
  return false;
}

function startLiveSync() {
  if (liveSyncTimer) return;
  liveSyncTimer = setInterval(async () => {
    if (!state || document.hidden || isUserEditing()) return;
    try {
      const qs = timetableSectionFilter ? `?timetable_section=${encodeURIComponent(timetableSectionFilter)}` : '';
      const fresh = await api(`/api/state${qs}`);
      if (detectLiveUpdates(fresh)) {
        state = fresh;
        renderChrome();
        renderTab();
      }
    } catch {
      // Ignore transient background poll errors
    }
  }, 15_000);
}

function stopLiveSync() {
  if (liveSyncTimer) {
    clearInterval(liveSyncTimer);
    liveSyncTimer = null;
  }
  knownAnnIds = null;
  knownAsgIds = null;
  knownMatIds = null;
}

async function refresh(routeByRole = false) {
  const qs = timetableSectionFilter ? `?timetable_section=${encodeURIComponent(timetableSectionFilter)}` : '';
  try {
    state = await api(`/api/state${qs}`);
    detectLiveUpdates(state);
    startLiveSync();
    if (sidebarEl) sidebarEl.hidden = false;
    if (topbarEl) topbarEl.hidden = false;
    if (routeByRole || !location.hash) {
      currentTab = defaultTabForRole(state.user.role);
      location.hash = currentTab;
    }
    renderChrome();
    renderTab();
  } catch (err) {
    stopLiveSync();
    if (String(err.message).toLowerCase().includes('authentication required')) {
      renderAuthGate();
      return;
    }
    throw err;
  }
}

function renderChrome() {
  const isStaff = (state.user.rank || 0) >= 30;
  if (adminGroupLabel) adminGroupLabel.hidden = !isStaff;
  if (adminNavBtn) adminNavBtn.hidden = !isStaff;
  if (adminMobBtn) adminMobBtn.hidden = !isStaff;

  const tabTitles = {
    overview: 'Home',
    materials: 'Materials',
    assignments: 'Assignments',
    announcements: 'Announcements',
    timetable: 'Timetable',
    pages: 'Handbook',
    admin: 'Admin',
  };
  if (crumbEl) crumbEl.textContent = tabTitles[currentTab] || 'Overview';

  document.querySelectorAll('.nav-link[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
  });

  const initials = String(state.user.name || state.user.email || 'U')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  document.getElementById('profile-avatar').textContent = initials;
  document.getElementById('profile-label').textContent = (state.user.name || 'Account').split(' ')[0];
  document.getElementById('pm-name').textContent = state.user.name || '';
  document.getElementById('pm-email').textContent = state.user.email || '';
  document.getElementById('pm-role').textContent = `${ROLE_LABELS[state.user.role] || state.user.role} (Rank ${state.user.rank ?? ''})`;
  document.getElementById('pm-roll').textContent = state.user.roll_number || '—';
  document.getElementById('pm-section').textContent = state.user.section_id ? sectionShort(state.user.section_id) : 'All';

  const scope =
    state.user.role === 'main_admin' || state.user.role === 'faculty'
      ? 'Sections A, B & C'
      : state.user.section_id
        ? sectionShort(state.user.section_id)
        : 'VVITU';
  roleHintEl.textContent = `${ROLE_LABELS[state.user.role]} · ${scope}`;
}

function sectionCheckboxes(name = 'section_ids') {
  const allowed =
    state.user.role === 'cr_admin'
      ? state.sections.filter((s) => s.id === state.user.section_id)
      : state.sections;

  return allowed
    .map(
      (s) =>
        `<label class="check"><input type="checkbox" name="${name}" value="${esc(s.id)}" checked /> ${sectionShort(s.id)}</label>`
    )
    .join('');
}

function mySubjects() {
  if (state.user.role === 'main_admin') return state.subjects;
  if (state.user.role === 'faculty') return state.subjects.filter((s) => s.faculty_id === state.user.id);
  return [];
}

function renderOverview() {
  const sectionLabel = state.user.section_id ? `Section ${state.user.section_id.replace('sec-', '').toUpperCase()}` : 'All sections';
  const nextClass = getNextClassToday(state.timetable);
  const activeAssignments = state.assignments.filter((a) => !a.my_submission);
  const due48 = activeAssignments.filter((a) => {
    const hrs = (new Date(a.due_at).getTime() - Date.now()) / 3600_000;
    return hrs >= 0 && hrs <= 48;
  });
  const pinned = state.announcements.find((a) => a.is_pinned || a.urgency === 'urgent') || state.announcements[0] || null;
  const recentMaterials = state.materials.slice(0, 4);
  const latestAnnouncements = state.announcements.slice(0, 4);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = (state.user.name || 'there').split(' ')[0];

  appEl.innerHTML = `
    <div class="page-header" style="border-bottom:none;padding-bottom:8px;margin-bottom:20px">
      <div>
        <h1 class="page-title">${greeting}, ${esc(firstName)}</h1>
        <p class="page-subtitle">${ROLE_LABELS[state.user.role]} · ${sectionLabel}${state.user.roll_number ? ` · <span class="mono">${esc(state.user.roll_number)}</span>` : ''}</p>
      </div>
    </div>

    <div class="summary-row">
      <div class="stat">
        <div class="stat-top">
          <div class="stat-kicker">Next Class</div>
          <span class="stat-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg></span>
        </div>
        <div class="stat-value">${nextClass ? esc(nextClass.entry.subject_name) : 'No more classes'}</div>
        <div class="stat-meta">${nextClass ? `${esc(nextClass.label)} · <span class="mono">${esc(nextClass.entry.start_time)}</span>` : 'Done for today'}</div>
      </div>
      <div class="stat" style="cursor:pointer" id="jump-due48">
        <div class="stat-top">
          <div class="stat-kicker">Active Assignments</div>
          <span class="stat-icon warn"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 2.5 2.5L16 9"/></svg></span>
        </div>
        <div class="stat-value">${activeAssignments.length} ${activeAssignments.length === 1 ? 'assignment' : 'assignments'}</div>
        <div class="stat-meta">${due48.length ? `${due48.length} due within 48h · ${esc(due48[0].title)}` : activeAssignments.length ? esc(activeAssignments[0].title) : 'All caught up'}</div>
      </div>
      <div class="stat" style="cursor:pointer" id="jump-pinned">
        <div class="stat-top">
          <div class="stat-kicker">Latest Notice</div>
          <span class="stat-icon ok"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l18-5v12L3 14v-3Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg></span>
        </div>
        <div class="stat-value">${pinned ? esc(pinned.title) : 'None yet'}</div>
        <div class="stat-meta">${pinned ? `${esc(pinned.author_name)} · ${fmtDate(pinned.created_at)}` : 'No active notices'}</div>
      </div>
    </div>

    <div class="two-col">
      <section class="section">
        <div class="section-head-row">
          <h2 class="section-heading">Recent Materials</h2>
          <button type="button" class="section-link" id="jump-mats">View all →</button>
        </div>
        <div class="panel">
          ${
            recentMaterials.length
              ? `<ul class="list">${recentMaterials
                  .map(
                    (m) => `
                <li class="list-item">
                  <div class="item-top">
                    <h3 class="item-title"><a href="${esc(safeUrl(m.url))}" target="_blank" rel="noreferrer">${esc(m.title)}</a></h3>
                    <span class="tag">${esc(m.kind)}</span>
                  </div>
                  <div class="item-meta">${esc(m.subject_name)}${m.unit ? ` · ${esc(m.unit)}` : ''} · Updated ${fmtDate(m.created_at)}</div>
                </li>`
                  )
                  .join('')}</ul>`
              : `<div class="empty">No materials published yet.</div>`
          }
        </div>
      </section>

      <section class="section">
        <div class="section-head-row">
          <h2 class="section-heading">Latest Announcements</h2>
          <button type="button" class="section-link" id="jump-anns">View all →</button>
        </div>
        <div class="panel">
          ${
            latestAnnouncements.length
              ? `<ul class="list">${latestAnnouncements
                  .map(
                    (a) => `
                <li class="list-item">
                  <div class="item-top">
                    <h3 class="item-title">${esc(a.title)}</h3>
                    ${
                      a.urgency === 'urgent'
                        ? `<span class="tag tag-urgent">Urgent</span>`
                        : a.is_pinned
                          ? `<span class="tag tag-accent">Pinned</span>`
                          : `<span class="mono" style="font-size:11.5px">${fmtDate(a.created_at)}</span>`
                    }
                  </div>
                  <p class="item-body">${esc(a.body)}</p>
                  <div class="item-meta">${esc(a.author_name)} · ${a.section_ids.map(sectionShort).join(', ')}</div>
                </li>`
                  )
                  .join('')}</ul>`
              : `<div class="empty">No announcements yet.</div>`
          }
        </div>
      </section>
    </div>
  `;

  document.getElementById('jump-mats')?.addEventListener('click', () => {
    currentTab = 'materials';
    location.hash = 'materials';
    renderChrome();
    renderTab();
  });
  document.getElementById('jump-anns')?.addEventListener('click', () => {
    currentTab = 'announcements';
    location.hash = 'announcements';
    renderChrome();
    renderTab();
  });

  document.getElementById('jump-due48')?.addEventListener('click', () => {
    assignmentStatusFilter = 'pending';
    currentTab = 'assignments';
    location.hash = 'assignments';
    renderChrome();
    renderTab();
  });
  document.getElementById('jump-pinned')?.addEventListener('click', () => {
    currentTab = 'announcements';
    location.hash = 'announcements';
    renderChrome();
    renderTab();
  });
}

function renderMaterials() {
  const manageable = mySubjects();
  const q = searchQuery.trim().toLowerCase();
  const units = [...new Set(state.materials.map((m) => m.unit).filter(Boolean))].sort();
  const visible = state.materials.filter((m) => {
    if (materialSubjectFilter !== 'all' && m.subject_id !== materialSubjectFilter) return false;
    if (materialUnitFilter !== 'all' && (m.unit || '') !== materialUnitFilter) return false;
    if (materialTypeFilter !== 'all' && m.kind !== materialTypeFilter) return false;
    if (q && !`${m.title} ${m.subject_code} ${m.subject_name} ${m.kind} ${m.unit || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  appEl.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Materials</h1>
        <p class="page-subtitle">Course notes, slides, and references shared across target sections.</p>
      </div>
    </div>

    ${
      manageable.length
        ? `<details class="composer">
            <summary>Publish material</summary>
            <form class="form" id="material-form">
              <div class="form-row">
                <div class="field">
                  <label for="mat-subject">Subject</label>
                  <select id="mat-subject" class="select" name="subject_id" required>
                    ${manageable.map((s) => `<option value="${esc(s.id)}">${esc(s.code)} — ${esc(s.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="mat-kind">File type</label>
                  <select id="mat-kind" class="select" name="kind">
                    <option value="pdf">PDF</option>
                    <option value="slides">Slides</option>
                    <option value="notes">Notes</option>
                    <option value="lab">Lab Code</option>
                    <option value="link">Link</option>
                  </select>
                </div>
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="mat-title">Title</label>
                  <input id="mat-title" class="input" name="title" placeholder="e.g. Unit 3 — Decision Trees" required />
                </div>
                <div class="field">
                  <label for="mat-unit">Unit / Module (optional)</label>
                  <input id="mat-unit" class="input" name="unit" placeholder="e.g. Unit 1, Lab 3" />
                </div>
              </div>
              <div class="field">
                <label for="mat-file">Upload file (optional — PDF, PPTX, DOCX, image, max 25 MB)</label>
                <input id="mat-file" class="input" type="file" accept=".pdf,.pptx,.docx,.png,.jpg,.jpeg,.webp" />
                <span id="mat-upload-status" class="item-meta" style="margin-top:2px"></span>
              </div>
              <div class="field">
                <label for="mat-url">URL (auto-filled on upload, or paste link)</label>
                <input id="mat-url" class="input" name="url" type="url" placeholder="https://..." required />
              </div>
              <div class="field">
                <label>Target sections</label>
                <div class="checks">${sectionCheckboxes()}</div>
              </div>
              <div><button class="btn btn-primary" type="submit">Publish</button></div>
            </form>
          </details>`
        : ''
    }

    <div class="sticky-filters">
      <div class="filter-bar" style="margin-bottom:8px">
        <input id="page-search" class="input" type="search" placeholder="Search materials (⌘K)" value="${esc(searchQuery)}" style="max-width:240px" />
        <button class="pill ${materialSubjectFilter === 'all' ? 'active' : ''}" data-sub="all">All subjects</button>
        ${state.subjects
          .map(
            (s) =>
              `<button class="pill ${materialSubjectFilter === s.id ? 'active' : ''}" data-sub="${esc(s.id)}">${esc(s.name)}</button>`
          )
          .join('')}
      </div>
      <div class="filter-bar" style="margin-bottom:0">
        ${['all', 'pdf', 'slides', 'lab', 'notes']
          .map(
            (t) =>
              `<button class="pill ${materialTypeFilter === t ? 'active' : ''}" data-mtype="${t}">${t === 'all' ? 'All types' : t === 'lab' ? 'Lab Code' : t.toUpperCase()}</button>`
          )
          .join('')}
        ${units
          .map(
            (u) =>
              `<button class="pill ${materialUnitFilter === u ? 'active' : ''}" data-munit="${esc(u)}">${esc(u)}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="panel">
      ${
        visible.length
          ? `<ul class="list">${visible
              .map(
                (m) => `
            <li class="list-item">
              <div class="item-top">
                <h3 class="item-title"><a href="${esc(safeUrl(m.url))}" target="_blank" rel="noreferrer">${esc(m.title)}</a></h3>
                <div class="tags">
                  <span class="tag">${esc(m.kind)}</span>
                  ${m.can_delete ? `<button class="btn-ghost-danger" data-del-material="${esc(m.id)}">Hold to remove</button>` : ''}
                </div>
              </div>
              <div class="item-meta">${esc(m.subject_name)} · ${m.section_ids.map(sectionShort).join(', ')} · ${esc(m.uploaded_by_name)}</div>
            </li>`
              )
              .join('')}</ul>`
          : `<div class="empty">No materials match this filter.</div>`
      }
    </div>
  `;

  const searchEl = document.getElementById('page-search');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      searchQuery = searchEl.value;
      const pos = searchEl.selectionStart;
      renderMaterials();
      const next = document.getElementById('page-search');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
  }

  appEl.querySelectorAll('[data-mtype]').forEach((btn) =>
    btn.addEventListener('click', () => {
      materialTypeFilter = btn.dataset.mtype;
      renderMaterials();
    })
  );

  appEl.querySelectorAll('[data-munit]').forEach((btn) =>
    btn.addEventListener('click', () => {
      materialUnitFilter = materialUnitFilter === btn.dataset.munit ? 'all' : btn.dataset.munit;
      renderMaterials();
    })
  );

  appEl.querySelectorAll('[data-sub]').forEach((btn) =>
    btn.addEventListener('click', () => {
      materialSubjectFilter = btn.dataset.sub;
      renderMaterials();
    })
  );

  bindHoldToDelete('[data-del-material]', async (btn) => {
    try {
      await api(`/api/materials/${btn.dataset.delMaterial}`, { method: 'DELETE' });
      showToast('Material removed');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const form = document.getElementById('material-form');
  if (form) {
    const fileInput = document.getElementById('mat-file');
    const urlInput = document.getElementById('mat-url');
    const statusEl = document.getElementById('mat-upload-status');
    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        statusEl.textContent = `Uploading ${file.name}...`;
        statusEl.style.color = 'var(--muted)';
        const fd = new FormData();
        fd.append('bucket', 'materials');
        fd.append('file', file);
        try {
          const res = await fetch('/api/storage/upload', { method: 'POST', body: fd });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
          urlInput.value = data.url;
          statusEl.textContent = `Uploaded: ${file.name}`;
          statusEl.style.color = 'var(--ok)';
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.style.color = 'var(--danger)';
        }
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        await api('/api/materials', {
          method: 'POST',
          body: JSON.stringify({
            subject_id: fd.get('subject_id'),
            kind: fd.get('kind'),
            unit: fd.get('unit') || '',
            title: fd.get('title'),
            url: fd.get('url'),
            section_ids: fd.getAll('section_ids'),
          }),
        });
        showToast('Material published');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }
}

function renderAnnouncements() {
  const canPost = state.user.role !== 'student';
  const pinned = state.announcements.filter((a) => a.is_pinned || a.urgency === 'urgent');
  const regular = state.announcements.filter((a) => !a.is_pinned && a.urgency !== 'urgent');

  const renderAnnList = (items) =>
    items
      .map(
        (a) => `
    <li class="list-item">
      <div class="item-top">
        <h3 class="item-title">${esc(a.title)}</h3>
        <div class="tags">
          ${a.urgency === 'urgent' ? `<span class="tag tag-urgent">Urgent</span>` : a.urgency === 'important' ? `<span class="tag tag-warn">Important</span>` : ''}
          ${a.is_pinned ? `<span class="tag tag-accent">Pinned</span>` : ''}
          ${a.section_ids.map((s) => `<span class="tag">${sectionShort(s)}</span>`).join('')}
          ${a.can_delete ? `<button class="btn-ghost-danger" data-del-ann="${esc(a.id)}">Hold to remove</button>` : ''}
        </div>
      </div>
      <p class="item-body">${esc(a.body)}</p>
      <div class="item-meta">${esc(a.author_name)} (${ROLE_LABELS[a.author_role]}) · ${fmtDate(a.created_at)}</div>
    </li>`
      )
      .join('');

  appEl.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Announcements</h1>
        <p class="page-subtitle">Pinned exam circulars and routine section updates.</p>
      </div>
    </div>

    ${
      canPost
        ? `<details class="composer">
            <summary>Post announcement</summary>
            <form class="form" id="ann-form">
              <div class="field">
                <label for="ann-title">Title</label>
                <input id="ann-title" class="input" name="title" placeholder="Short, clear headline" required />
              </div>
              <div class="field">
                <label for="ann-body">Message</label>
                <textarea id="ann-body" class="textarea" name="body" placeholder="Write the notice details..." required></textarea>
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="ann-urgency">Priority</label>
                  <select id="ann-urgency" class="select" name="urgency">
                    <option value="normal">Routine update</option>
                    <option value="important">Important</option>
                    <option value="urgent">Urgent / Exam Circular</option>
                  </select>
                </div>
                <div class="field" style="justify-content:flex-end">
                  <label class="check" style="padding:8px 0"><input type="checkbox" name="is_pinned" value="1" /> Pin to top</label>
                </div>
              </div>
              <div class="field">
                <label>Target sections</label>
                <div class="checks">${sectionCheckboxes()}</div>
              </div>
              <div><button class="btn btn-primary" type="submit">Post notice</button></div>
            </form>
          </details>`
        : ''
    }

    ${
      pinned.length
        ? `<section class="section">
            <h2 class="section-heading">Pinned &amp; Exam Circulars</h2>
            <div class="panel"><ul class="list">${renderAnnList(pinned)}</ul></div>
          </section>`
        : ''
    }

    <section class="section">
      <h2 class="section-heading">${pinned.length ? 'Routine Updates' : 'All Announcements'}</h2>
      <div class="panel">
        ${regular.length ? `<ul class="list">${renderAnnList(regular)}</ul>` : `<div class="empty">${pinned.length ? 'No routine updates yet.' : 'No announcements for your section.'}</div>`}
      </div>
    </section>
  `;

  bindHoldToDelete('[data-del-ann]', async (btn) => {
    try {
      await api(`/api/announcements/${btn.dataset.delAnn}`, { method: 'DELETE' });
      showToast('Announcement removed');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const form = document.getElementById('ann-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        await api('/api/announcements', {
          method: 'POST',
          body: JSON.stringify({
            title: fd.get('title'),
            body: fd.get('body'),
            urgency: fd.get('urgency') || 'normal',
            is_pinned: Boolean(fd.get('is_pinned')),
            section_ids: fd.getAll('section_ids'),
          }),
        });
        showToast('Announcement posted');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }
}

function renderAssignments() {
  // Strictly faculty-only assignment creation (Main Admin cannot create assignments)
  const manageable = state.user.role === 'faculty' ? mySubjects() : [];
  const isStudentLike = state.user.role === 'student' || state.user.role === 'cr_admin';
  const defaultDue = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);

  appEl.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Assignments</h1>
        <p class="page-subtitle">Coursework, student submissions, and faculty grading in one place.</p>
      </div>
    </div>

    ${
      manageable.length
        ? `<details class="composer">
            <summary>Create assignment</summary>
            <form class="form" id="asg-form">
              <div class="form-row">
                <div class="field">
                  <label for="asg-subject">Subject</label>
                  <select id="asg-subject" class="select" name="subject_id" required>
                    ${manageable.map((s) => `<option value="${esc(s.id)}">${esc(s.code)} — ${esc(s.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="asg-due">Due date</label>
                  <input id="asg-due" class="input" type="date" name="due_at" value="${defaultDue}" required />
                </div>
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="asg-title">Title</label>
                  <input id="asg-title" class="input" name="title" placeholder="e.g. SQL Normalization Exercise" required />
                </div>
                <div class="field">
                  <label for="asg-marks">Max marks</label>
                  <input id="asg-marks" class="input" type="number" name="max_marks" value="20" min="1" max="1000" required />
                </div>
              </div>
              <div class="field">
                <label for="asg-instructions">Instructions</label>
                <textarea id="asg-instructions" class="textarea" name="instructions" placeholder="Describe what students should submit..." required></textarea>
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="asg-mode">Submission mode</label>
                  <select id="asg-mode" class="select" name="mode">
                    <option value="online">Online (submit on ClassHub)</option>
                    <option value="offline">Offline (notify members + active status)</option>
                  </select>
                </div>
                <div class="field">
                  <label for="asg-form-url">Google Form link (optional)</label>
                  <input id="asg-form-url" class="input" name="form_url" type="url" placeholder="https://docs.google.com/forms/..." />
                </div>
              </div>
              <div class="field">
                <label>Target sections</label>
                <div class="checks">${sectionCheckboxes()}</div>
              </div>
              <div><button class="btn btn-primary" type="submit">Create assignment</button></div>
            </form>
          </details>`
        : ''
    }

    <div class="filter-bar">
      <button class="pill ${assignmentStatusFilter === 'all' ? 'active' : ''}" data-asg-filter="all">All</button>
      <button class="pill ${assignmentStatusFilter === 'pending' ? 'active' : ''}" data-asg-filter="pending">${isStudentLike ? 'Pending' : 'Has ungraded'}</button>
      <button class="pill ${assignmentStatusFilter === 'graded' ? 'active' : ''}" data-asg-filter="graded">Graded</button>
    </div>

    <div class="panel">
      ${
        state.assignments.filter((a) => {
          if (assignmentStatusFilter === 'pending') {
            return isStudentLike ? !a.my_submission : a.submissions.some((s) => s.marks === null);
          }
          if (assignmentStatusFilter === 'graded') {
            return isStudentLike ? a.my_submission?.marks !== null && a.my_submission?.marks !== undefined : a.submissions.some((s) => s.marks !== null);
          }
          return true;
        }).length
          ? `<ul class="list">${state.assignments
              .filter((a) => {
                if (assignmentStatusFilter === 'pending') {
                  return isStudentLike ? !a.my_submission : a.submissions.some((s) => s.marks === null);
                }
                if (assignmentStatusFilter === 'graded') {
                  return isStudentLike ? a.my_submission?.marks !== null && a.my_submission?.marks !== undefined : a.submissions.some((s) => s.marks !== null);
                }
                return true;
              })
              .map(
                (a) => `
            <li class="list-item ${a.is_checked ? 'item-done' : ''}">
              <div class="item-top">
                <div class="check-title">
                  <input type="checkbox" class="asg-check" data-check-asg="${esc(a.id)}" ${a.is_checked ? 'checked' : ''} aria-label="Mark ${esc(a.title)} complete" />
                  <h3 class="item-title">${esc(a.title)}</h3>
                </div>
                <div class="tags">
                  ${dueBadge(a)}
                  <span class="tag">${a.max_marks} pts</span>
                  <span class="tag mono">${esc(a.subject_code)}</span>
                  ${a.can_delete ? `<button class="btn-ghost-danger" data-del-asg="${esc(a.id)}">Hold to remove</button>` : ''}
                </div>
              </div>
              <div class="item-meta">${fmtRelative(a.due_at)} · ${a.section_ids.map(sectionShort).join(', ')}</div>
              <p class="item-body">${esc(a.instructions)}</p>
              <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
                ${a.form_url ? `<a class="btn btn-primary" href="${esc(safeUrl(a.form_url))}" target="_blank" rel="noreferrer">Open Google Form ↗</a>` : ''}
                <button type="button" class="btn" data-ics-asg="${esc(a.id)}">Add to Calendar (.ics)</button>
              </div>

              ${
                isStudentLike
                  ? a.mode === 'offline'
                    ? `<div class="submission-box">
                        <div class="item-top">
                          <strong style="font-size:12.5px">Offline assignment</strong>
                          <span class="tag tag-ok">Active</span>
                        </div>
                        <div class="item-meta" style="margin-top:4px">No online upload required — submit directly in class by ${fmtDate(a.due_at)}.</div>
                      </div>`
                    : `<div class="submission-box">
                        ${
                          a.my_submission
                            ? `<div class="item-top">
                                <strong style="font-size:12.5px">Your submission</strong>
                                ${
                                  a.my_submission.marks !== null
                                    ? `<span class="tag tag-ok">Graded: ${a.my_submission.marks} / ${a.max_marks}</span>`
                                    : `<span class="tag tag-warn">Pending review</span>`
                                }
                              </div>
                              <p class="item-body">${esc(a.my_submission.answer_text)}</p>
                              ${a.my_submission.feedback ? `<div class="item-meta">Feedback: ${esc(a.my_submission.feedback)}</div>` : ''}`
                            : `<form class="submit-form" data-asg-id="${esc(a.id)}">
                                <div class="field">
                                  <label>Write your response</label>
                                  <textarea class="textarea" name="answer_text" placeholder="Type your answer here..." required></textarea>
                                </div>
                                <div style="margin-top:8px"><button class="btn btn-primary" type="submit">Submit response</button></div>
                              </form>`
                        }
                      </div>`
                  : ''
              }

              ${
                a.can_grade
                  ? `<div class="submission-box">
                      <div style="font-size:12px;font-weight:600;color:#52525b;margin-bottom:6px">
                        Submissions (${a.submissions.length})
                      </div>
                      ${
                        a.submissions.length
                          ? a.submissions
                              .map(
                                (s) => `
                            <div style="padding:10px 0;border-top:1px solid var(--border)">
                              <div class="item-top">
                                <strong style="font-size:13px">${esc(s.student_name)} <span class="mono" style="font-weight:400">${esc(s.roll_number || '')} · ${sectionShort(s.section_id)}</span></strong>
                                ${
                                  s.marks !== null
                                    ? `<span class="tag tag-ok">${s.marks} / ${a.max_marks}</span>`
                                    : `<span class="tag tag-warn">Ungraded</span>`
                                }
                              </div>
                              <p class="item-body">${esc(s.answer_text)}</p>
                              <form class="grade-form" data-sub-id="${esc(s.id)}">
                                <div class="field">
                                  <label for="fb-${esc(s.id)}">Feedback</label>
                                  <textarea id="fb-${esc(s.id)}" class="textarea" style="min-height:56px" name="feedback" placeholder="Brief feedback...">${esc(s.feedback || '')}</textarea>
                                </div>
                                <div class="grade-controls">
                                  <div class="marks-group">
                                    <label for="mk-${esc(s.id)}">Marks</label>
                                    <input id="mk-${esc(s.id)}" class="input input-marks" type="number" name="marks" min="0" max="${a.max_marks}" value="${s.marks ?? ''}" required />
                                    <span>/ ${a.max_marks}</span>
                                  </div>
                                  <button class="btn btn-primary" type="submit">Save grade</button>
                                </div>
                              </form>
                            </div>`
                              )
                              .join('')
                          : `<div class="item-meta">No submissions yet.</div>`
                      }
                    </div>`
                  : ''
              }
            </li>`
              )
              .join('')}</ul>`
          : `<div class="empty">No assignments available.</div>`
      }
    </div>
  `;

  appEl.querySelectorAll('[data-check-asg]').forEach((chk) =>
    chk.addEventListener('change', async () => {
      try {
        const res = await api(`/api/assignments/${chk.dataset.checkAsg}/toggle-check`, { method: 'POST' });
        const target = state.assignments.find((x) => x.id === chk.dataset.checkAsg);
        if (target) target.is_checked = res.is_checked;
        renderAssignments();
      } catch (err) {
        showToast(err.message, true);
      }
    })
  );

  appEl.querySelectorAll('[data-ics-asg]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const target = state.assignments.find((x) => x.id === btn.dataset.icsAsg);
      if (target) downloadIcs(target);
    })
  );

  bindHoldToDelete('[data-del-asg]', async (btn) => {
    try {
      await api(`/api/assignments/${btn.dataset.delAsg}`, { method: 'DELETE' });
      showToast('Assignment removed');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  appEl.querySelectorAll('[data-asg-filter]').forEach((btn) =>
    btn.addEventListener('click', () => {
      assignmentStatusFilter = btn.dataset.asgFilter;
      renderAssignments();
    })
  );

  const asgForm = document.getElementById('asg-form');
  if (asgForm) {
    asgForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(asgForm);
      try {
        await api('/api/assignments', {
          method: 'POST',
          body: JSON.stringify({
            subject_id: fd.get('subject_id'),
            title: fd.get('title'),
            instructions: fd.get('instructions'),
            mode: fd.get('mode') || 'online',
            form_url: fd.get('form_url') || '',
            max_marks: Number(fd.get('max_marks')),
            due_at: fd.get('due_at'),
            section_ids: fd.getAll('section_ids'),
          }),
        });
        showToast('Assignment created');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  appEl.querySelectorAll('.submit-form').forEach((form) =>
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        await api(`/api/assignments/${form.dataset.asgId}/submit`, {
          method: 'POST',
          body: JSON.stringify({ answer_text: fd.get('answer_text') }),
        });
        showToast('Submission saved');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    })
  );

  appEl.querySelectorAll('.grade-form').forEach((form) =>
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        await api(`/api/submissions/${form.dataset.subId}/grade`, {
          method: 'POST',
          body: JSON.stringify({
            marks: Number(fd.get('marks')),
            feedback: fd.get('feedback'),
          }),
        });
        showToast('Grade saved');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    })
  );
}

function renderTimetable() {
  const sec = state.sections.find((s) => s.id === state.timetable_section_id);
  const canSwitchSection = state.user.role === 'main_admin' || state.user.role === 'faculty';
  appEl.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Timetable</h1>
        <p class="page-subtitle">${esc(sec ? `${sec.name} · ${sec.semester}` : '')}</p>
      </div>
      ${
        canSwitchSection
          ? `<div class="filter-bar" style="margin:0">
              ${state.sections
                .map(
                  (s) =>
                    `<button class="pill ${state.timetable_section_id === s.id ? 'active' : ''}" data-tt-sec="${esc(s.id)}">${sectionShort(s.id)}</button>`
                )
                .join('')}
            </div>`
          : ''
      }
    </div>

    ${
      state.timetable_pdf
        ? `<div class="panel" style="padding:14px 18px;margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
            <div>
              <div style="font-weight:500;font-size:14px">${esc(state.timetable_pdf.title || 'Official Timetable (PDF)')}</div>
              <div class="item-meta">Updated ${fmtDate(state.timetable_pdf.updated_at)}</div>
            </div>
            <div class="tags">
              <a class="btn btn-primary" href="${esc(safeUrl(state.timetable_pdf.pdf_url))}" target="_blank" rel="noreferrer">Open PDF ↗</a>
              ${canSwitchSection ? `<button class="btn-ghost-danger" id="del-tt-pdf">Hold to remove</button>` : ''}
            </div>
          </div>`
        : ''
    }

    ${
      canSwitchSection
        ? `<details class="composer">
            <summary>Attach timetable PDF (upload or paste link)</summary>
            <form class="form" id="tt-pdf-form">
              <div class="field">
                <label for="tt-pdf-title">Title</label>
                <input id="tt-pdf-title" class="input" name="title" value="${esc(state.timetable_pdf?.title || 'Official Timetable (PDF)')}" required />
              </div>
              <div class="field">
                <label for="tt-pdf-file">Upload PDF (optional, max 25 MB)</label>
                <input id="tt-pdf-file" class="input" type="file" accept=".pdf,application/pdf" />
                <span id="tt-pdf-status" class="item-meta" style="margin-top:2px"></span>
              </div>
              <div class="field">
                <label for="tt-pdf-url">PDF URL (auto-filled on upload, or paste link)</label>
                <input id="tt-pdf-url" class="input" name="pdf_url" type="url" value="${esc(state.timetable_pdf?.pdf_url || '')}" placeholder="https://.../timetable.pdf" required />
              </div>
              <div><button class="btn btn-primary" type="submit">Save timetable PDF</button></div>
            </form>
          </details>`
        : ''
    }

    ${
      canSwitchSection && state.subjects.length
        ? `<details class="composer">
            <summary>Add timetable slot</summary>
            <form class="form" id="tt-form">
              <div class="form-row">
                <div class="field">
                  <label for="tt-subject">Subject</label>
                  <select id="tt-subject" class="select" name="subject_id" required>
                    ${state.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.code)} — ${esc(s.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="tt-day">Day</label>
                  <select id="tt-day" class="select" name="day" required>
                    <option value="Mon">Mon</option>
                    <option value="Tue">Tue</option>
                    <option value="Wed">Wed</option>
                    <option value="Thu">Thu</option>
                    <option value="Fri">Fri</option>
                  </select>
                </div>
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="tt-start">Start time</label>
                  <input id="tt-start" class="input" type="time" name="start_time" value="09:00" required />
                </div>
                <div class="field">
                  <label for="tt-end">End time</label>
                  <input id="tt-end" class="input" type="time" name="end_time" value="10:00" required />
                </div>
              </div>
              <div class="field">
                <label for="tt-room">Room</label>
                <input id="tt-room" class="input" name="room" placeholder="e.g. 301 or Lab 1" required />
              </div>
              <div><button class="btn btn-primary" type="submit">Add slot</button></div>
            </form>
          </details>`
        : ''
    }

    <div class="filter-bar">
      ${['all', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']
        .map(
          (d) =>
            `<button class="pill ${timetableDayFilter === d ? 'active' : ''}" data-tt-day="${d}">${d === 'all' ? 'All days' : d}</button>`
        )
        .join('')}
      <span style="flex:1"></span>
      ${['all', 'batch a', 'batch b']
        .map(
          (b) =>
            `<button class="pill ${timetableBatchFilter === b ? 'active' : ''}" data-tt-batch="${b}">${b === 'all' ? 'All batches' : b === 'batch a' ? 'Batch A' : 'Batch B'}</button>`
        )
        .join('')}
    </div>

    ${
      state.timetable.filter((t) => {
        if (timetableDayFilter !== 'all' && t.day !== timetableDayFilter) return false;
        if (timetableBatchFilter !== 'all' && !`${t.room} ${t.subject_name}`.toLowerCase().includes(timetableBatchFilter)) return false;
        return true;
      }).length
        ? `<div class="table-wrap"><table class="tt">
            <thead>
              <tr>
                <th>Day</th>
                <th>Time</th>
                <th>Subject</th>
                <th>Faculty</th>
                <th>Room</th>
              </tr>
            </thead>
            <tbody>
              ${state.timetable
                .filter((t) => {
                  if (timetableDayFilter !== 'all' && t.day !== timetableDayFilter) return false;
                  if (timetableBatchFilter !== 'all' && !`${t.room} ${t.subject_name}`.toLowerCase().includes(timetableBatchFilter)) return false;
                  return true;
                })
                .map((t) => {
                  const live = isClassLiveNow(t);
                  return `
                <tr class="${live ? 'row-live' : ''}">
                  <td><strong>${esc(t.day)}</strong>${live ? ' <span class="tag tag-ok">Live</span>' : ''}</td>
                  <td class="mono">${esc(t.start_time)} – ${esc(t.end_time)}</td>
                  <td>${esc(t.subject_name)} <span class="mono">(${esc(t.subject_code)})</span></td>
                  <td>${esc(t.faculty_name)}</td>
                  <td class="mono">${esc(t.room)}</td>
                </tr>`;
                })
                .join('')}
            </tbody>
          </table></div>`
        : `<div class="panel empty">No classes match this day / batch filter.</div>`
    }
  `;

  appEl.querySelectorAll('[data-tt-day]').forEach((btn) =>
    btn.addEventListener('click', () => {
      timetableDayFilter = btn.dataset.ttDay;
      renderTimetable();
    })
  );

  appEl.querySelectorAll('[data-tt-batch]').forEach((btn) =>
    btn.addEventListener('click', () => {
      timetableBatchFilter = btn.dataset.ttBatch;
      renderTimetable();
    })
  );

  appEl.querySelectorAll('[data-tt-sec]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      timetableSectionFilter = btn.dataset.ttSec;
      await refresh();
    })
  );

  bindHoldToDelete('#del-tt-pdf', async () => {
    try {
      await api(`/api/timetable/pdf/${encodeURIComponent(state.timetable_section_id)}`, { method: 'DELETE' });
      showToast('Timetable PDF removed');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const ttPdfForm = document.getElementById('tt-pdf-form');
  if (ttPdfForm) {
    const fileInput = document.getElementById('tt-pdf-file');
    const urlInput = document.getElementById('tt-pdf-url');
    const statusEl = document.getElementById('tt-pdf-status');
    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        statusEl.textContent = `Uploading ${file.name}...`;
        statusEl.style.color = 'var(--muted)';
        const fd = new FormData();
        fd.append('bucket', 'materials');
        fd.append('file', file);
        try {
          const res = await fetch('/api/storage/upload', { method: 'POST', body: fd });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
          urlInput.value = data.url;
          statusEl.textContent = `Uploaded: ${file.name}`;
          statusEl.style.color = 'var(--ok)';
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.style.color = 'var(--danger)';
        }
      });
    }
    ttPdfForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(ttPdfForm);
      try {
        await api('/api/timetable/pdf', {
          method: 'POST',
          body: JSON.stringify({
            section_id: state.timetable_section_id,
            title: fd.get('title'),
            pdf_url: fd.get('pdf_url'),
          }),
        });
        showToast('Timetable PDF saved');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  const ttForm = document.getElementById('tt-form');
  if (ttForm) {
    ttForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(ttForm);
      try {
        await api('/api/timetable', {
          method: 'POST',
          body: JSON.stringify({
            section_id: state.timetable_section_id,
            subject_id: fd.get('subject_id'),
            day: fd.get('day'),
            start_time: fd.get('start_time'),
            end_time: fd.get('end_time'),
            room: fd.get('room'),
          }),
        });
        showToast('Timetable slot added');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }
}

function renderPages() {
  const canEdit = state.user.role !== 'student';
  const st = state.stack || {};

  appEl.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Pages</h1>
        <p class="page-subtitle">Course handbook pages, policies, and guides.</p>
      </div>
    </div>

    ${
      (state.user.rank || 0) >= 30
        ? `<details class="composer">
            <summary>System &amp; admin tools</summary>
            <div style="padding:16px">
              ${
                state.user.role === 'main_admin'
                  ? `<div class="stack-grid" style="margin-bottom:20px">
                      <div class="stack-card"><div class="stack-label">Auth / OAuth</div><div class="stack-value">${esc(st.auth === 'supabase' ? 'supabase' : 'local')}</div></div>
                      <div class="stack-card"><div class="stack-label">Database</div><div class="stack-value">${esc(st.db || 'tidb')}</div></div>
                      <div class="stack-card"><div class="stack-label">Storage</div><div class="stack-value">${esc(st.storage || 'supabase-storage')}</div></div>
                      <div class="stack-card"><div class="stack-label">CDN / CDS</div><div class="stack-value">${esc(st.cdn || 'supabase-cdn')}</div></div>
                      <div class="stack-card"><div class="stack-label">CMS</div><div class="stack-value">${esc(st.cms || 'tidb-pages')}</div></div>
                    </div>`
                  : ''
              }

              <h2 class="section-heading">Rank Hierarchy &amp; Permissions</h2>
              <div class="table-wrap" style="margin-bottom:20px">
                <table class="tt">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Role</th>
                      <th>Scope</th>
                      <th>Capabilities</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${(state.role_meta || [])
                      .map(
                        (r) => `
                      <tr class="${r.role === state.user.role ? 'row-active' : ''}">
                        <td class="mono"><strong>${r.rank}</strong></td>
                        <td><strong>${esc(r.label)}</strong>${r.role === state.user.role ? ' <span class="tag tag-ok">You</span>' : ''}</td>
                        <td>${esc(r.scope)}</td>
                        <td style="color:#3f3f46">${esc(r.capabilities)}</td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>

              ${
                state.user.role === 'main_admin'
                  ? `<h2 class="section-heading">Add Subject</h2>
                    <form class="form" id="subject-form" style="padding:0;margin-bottom:24px">
                      <div class="form-row">
                        <div class="field">
                          <label for="sub-code">Subject code</label>
                          <input id="sub-code" class="input" name="code" placeholder="e.g. AI301" required />
                        </div>
                        <div class="field">
                          <label for="sub-name">Subject name</label>
                          <input id="sub-name" class="input" name="name" placeholder="e.g. Machine Learning" required />
                        </div>
                      </div>
                      <div class="field">
                        <label for="sub-faculty">Assigned faculty / owner</label>
                        <select id="sub-faculty" class="select" name="faculty_id">
                          ${state.users.map((u) => `<option value="${esc(u.id)}">${esc(u.name)} (${esc(u.email)})</option>`).join('')}
                        </select>
                      </div>
                      <div><button class="btn btn-primary" type="submit">Add subject</button></div>
                    </form>`
                  : ''
              }

              <h2 class="section-heading">Pre-Approve Position (CR / Faculty / HOD / Principal)</h2>
              <form class="form" id="allowlist-form" style="padding:0;margin-bottom:18px">
                <div class="form-row">
                  <div class="field">
                    <label for="al-email">College email (@vvitu.ac.in)</label>
                    <input id="al-email" class="input" name="email" type="email" placeholder="faculty@vvitu.ac.in" required />
                  </div>
                  <div class="field">
                    <label for="al-role">Position</label>
                    <select id="al-role" class="select" name="role" required>
                      ${(state.role_meta || [])
                        .filter((r) => r.rank < (state.user.rank || 0))
                        .map((r) => `<option value="${esc(r.role)}">${esc(r.label)} (Rank ${r.rank})</option>`)
                        .join('')}
                    </select>
                  </div>
                </div>
                <div class="field">
                  <label for="al-section">Section (optional for HOD/Principal/Faculty)</label>
                  <select id="al-section" class="select" name="section_id">
                    <option value="">All sections / none</option>
                    ${state.sections.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
                  </select>
                </div>
                <div><button class="btn btn-primary" type="submit">Approve position</button></div>
              </form>

              <h2 class="section-heading">Authorized Allowlist (${(state.allowlist || []).length})</h2>
              <div class="table-wrap">
                ${
                  state.allowlist?.length
                    ? `<table class="tt">
                        <thead>
                          <tr>
                            <th>Email</th>
                            <th>Role</th>
                            <th>Section</th>
                            <th>Status</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          ${state.allowlist
                            .map(
                              (a) => `
                            <tr>
                              <td>${esc(a.email)}</td>
                              <td><strong>${esc(ROLE_LABELS[a.role] || a.role)}</strong></td>
                              <td class="mono">${a.section_id ? sectionShort(a.section_id) : 'All'}</td>
                              <td>${a.claimed_at ? '<span class="tag tag-ok">Claimed</span>' : '<span class="tag tag-warn">Pending</span>'}</td>
                              <td><button type="button" class="btn-ghost-danger" data-del-allow="${esc(a.email)}">Revoke</button></td>
                            </tr>`
                            )
                            .join('')}
                        </tbody>
                      </table>`
                    : `<div class="empty" style="padding:18px">No pre-approved positions yet.</div>`
                }
              </div>

              ${
                (state.user.rank || 0) >= 35
                  ? `<h2 class="section-heading" style="margin-top:24px">Bulk Import Roster / Positions (CSV)</h2>
                    <form class="form" id="bulk-allow-form" style="padding:0;margin-bottom:20px">
                      <div class="field">
                        <label for="bulk-csv">One per line: <code>email,role,section</code> (e.g. <code>2025dambt10001@vvitu.ac.in,student,a</code>)</label>
                        <textarea id="bulk-csv" class="textarea" name="csv" placeholder="2025dambt10001@vvitu.ac.in,student,a&#10;hod.aiml@vvitu.ac.in,hod," style="min-height:84px;font-family:'JetBrains Mono',monospace;font-size:12px" required></textarea>
                      </div>
                      <div style="display:flex;gap:8px;flex-wrap:wrap">
                        <button class="btn btn-primary" type="submit">Import CSV</button>
                        ${state.user.role === 'main_admin' ? `<a class="btn" href="/api/admin/backup" target="_blank" rel="noreferrer">Download DB Backup (.json)</a>` : ''}
                      </div>
                    </form>

                    <h2 class="section-heading" style="margin-top:24px">Recent Audit Log (${(state.audit_logs || []).length})</h2>
                    <div class="table-wrap">
                      ${
                        state.audit_logs?.length
                          ? `<table class="tt">
                              <thead>
                                <tr>
                                  <th>When</th>
                                  <th>Actor</th>
                                  <th>Action</th>
                                  <th>Target</th>
                                  <th>Detail</th>
                                </tr>
                              </thead>
                              <tbody>
                                ${state.audit_logs
                                  .map(
                                    (log) => `
                                  <tr>
                                    <td class="mono">${fmtDate(log.created_at)}</td>
                                    <td>${esc(log.actor_email)}</td>
                                    <td><span class="tag">${esc(log.action)}</span></td>
                                    <td class="mono">${esc(log.target)}</td>
                                    <td>${esc(log.detail || '—')}</td>
                                  </tr>`
                                  )
                                  .join('')}
                              </tbody>
                            </table>`
                          : `<div class="empty" style="padding:18px">No administrative events recorded yet.</div>`
                      }
                    </div>`
                  : ''
              }
            </div>
          </details>`
        : ''
    }

    ${
      canEdit
        ? `<details class="composer">
            <summary>New CMS page</summary>
            <form class="form" id="cms-form">
              <div class="form-row">
                <div class="field">
                  <label for="cms-title">Title</label>
                  <input id="cms-title" class="input" name="title" placeholder="e.g. Exam Guidelines" required />
                </div>
                <div class="field">
                  <label for="cms-status">Status</label>
                  <select id="cms-status" class="select" name="status">
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
              </div>
              <div class="field">
                <label for="cms-summary">Summary</label>
                <input id="cms-summary" class="input" name="summary" placeholder="One-line overview" />
              </div>
              <div class="field">
                <label for="cms-body">Content</label>
                <textarea id="cms-body" class="textarea" name="body" style="min-height:110px" placeholder="Write page content..." required></textarea>
              </div>
              <div><button class="btn btn-primary" type="submit">Save page</button></div>
            </form>
          </details>`
        : ''
    }

    <div class="panel">
      ${
        state.cms_pages?.length
          ? `<ul class="list">${state.cms_pages
              .map(
                (p) => `
            <li class="list-item">
              <div class="item-top">
                <h3 class="item-title">${esc(p.title)}</h3>
                <div class="tags">
                  <span class="tag ${p.status === 'published' ? 'tag-ok' : 'tag-warn'}">${esc(p.status)}</span>
                  ${p.can_edit ? `<button class="btn-ghost-danger" data-del-page="${esc(p.id)}">Hold to remove</button>` : ''}
                </div>
              </div>
              ${p.summary ? `<div class="item-meta">${esc(p.summary)}</div>` : ''}
              <p class="item-body" style="white-space:pre-line">${esc(p.body)}</p>
              <div class="item-meta">/${esc(p.slug)} · ${esc(p.author_name)} · ${fmtDate(p.updated_at)}</div>
            </li>`
              )
              .join('')}</ul>`
          : `<div class="empty">No pages published yet.</div>`
      }
    </div>
  `;

  bindHoldToDelete('[data-del-page]', async (btn) => {
    try {
      await api(`/api/cms/pages/${btn.dataset.delPage}`, { method: 'DELETE' });
      showToast('Page removed');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  bindHoldToDelete('[data-del-allow]', async (btn) => {
    try {
      await api(`/api/admin/allowlist/${encodeURIComponent(btn.dataset.delAllow)}`, { method: 'DELETE' });
      showToast('Pre-approval revoked');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const bulkForm = document.getElementById('bulk-allow-form');
  if (bulkForm) {
    bulkForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(bulkForm);
      try {
        const res = await api('/api/admin/allowlist/bulk', {
          method: 'POST',
          body: JSON.stringify({ csv: fd.get('csv') }),
        });
        showToast(`Imported ${res.imported} row(s) (${res.skipped} skipped)`);
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  const allowForm = document.getElementById('allowlist-form');
  if (allowForm) {
    allowForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(allowForm);
      try {
        const res = await api('/api/admin/allowlist', {
          method: 'POST',
          body: JSON.stringify({
            email: fd.get('email'),
            role: fd.get('role'),
            section_id: fd.get('section_id') || null,
          }),
        });
        showToast(res.immediate ? 'User promoted immediately' : 'Position pre-approved for signup');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  const subjectForm = document.getElementById('subject-form');
  if (subjectForm) {
    subjectForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(subjectForm);
      try {
        await api('/api/subjects', {
          method: 'POST',
          body: JSON.stringify({
            code: fd.get('code'),
            name: fd.get('name'),
            faculty_id: fd.get('faculty_id'),
          }),
        });
        showToast('Subject added');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  const form = document.getElementById('cms-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        await api('/api/cms/pages', {
          method: 'POST',
          body: JSON.stringify({
            title: fd.get('title'),
            summary: fd.get('summary'),
            body: fd.get('body'),
            status: fd.get('status'),
          }),
        });
        showToast('Page saved');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }
}

function renderAdmin() {
  if ((state.user.rank || 0) < 30) {
    currentTab = 'overview';
    return renderOverview();
  }
  const students = state.college_students || [];
  const allowlist = state.allowlist || [];
  const auditLogs = state.audit_logs || [];
  const canManageRoster = (state.user.rank || 0) >= 35;

  appEl.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Registry &amp; Admin</h1>
        <p class="page-subtitle">Verified college student roster, staff approvals, subjects, and audit history.</p>
      </div>
      ${state.user.role === 'main_admin' ? `<a class="btn" href="/api/admin/backup" target="_blank" rel="noreferrer">Download Backup (.json)</a>` : ''}
    </div>

    <div class="summary-row">
      <div class="stat">
        <div class="stat-kicker">Registered Students</div>
        <div class="stat-value">${students.length}</div>
        <div class="stat-meta">${students.filter((s) => s.claimed_at).length} claimed · ${students.filter((s) => !s.claimed_at).length} pending</div>
      </div>
      <div class="stat">
        <div class="stat-kicker">Authorized Staff</div>
        <div class="stat-value">${allowlist.length}</div>
        <div class="stat-meta">${allowlist.filter((a) => a.claimed_at).length} active · ${allowlist.filter((a) => !a.claimed_at).length} pending</div>
      </div>
      <div class="stat">
        <div class="stat-kicker">Subjects</div>
        <div class="stat-value">${state.subjects.length}</div>
        <div class="stat-meta">${state.sections.length} active sections</div>
      </div>
    </div>

    ${
      canManageRoster
        ? `<details class="composer">
            <summary>Add student to college registry</summary>
            <form class="form" id="add-student-form">
              <div class="form-row">
                <div class="field">
                  <label for="st-roll">Roll number</label>
                  <input id="st-roll" class="input mono" name="roll_number" placeholder="2025DAMBT10001" required />
                </div>
                <div class="field">
                  <label for="st-name">Full name</label>
                  <input id="st-name" class="input" name="full_name" placeholder="Student full name" required />
                </div>
              </div>
              <div class="form-row">
                <div class="field">
                  <label for="st-branch">Branch</label>
                  <select id="st-branch" class="select" name="branch" required>
                    <option value="CSE (AI & ML)">CSE (AI &amp; ML)</option>
                    <option value="CSE">CSE</option>
                    <option value="IT">IT</option>
                    <option value="ECE">ECE</option>
                    <option value="EEE">EEE</option>
                    <option value="MECH">MECH</option>
                    <option value="CIVIL">CIVIL</option>
                  </select>
                </div>
                <div class="field">
                  <label for="st-sec">Section</label>
                  <select id="st-sec" class="select" name="section_id" required>
                    ${state.sections.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
                  </select>
                </div>
              </div>
              <div class="field">
                <label for="st-email">College email (optional)</label>
                <input id="st-email" class="input" name="email" type="email" placeholder="rollnumber@vvitu.ac.in" />
              </div>
              <div><button class="btn btn-primary" type="submit">Add student</button></div>
            </form>
          </details>

          <details class="composer">
            <summary>Bulk import students (CSV)</summary>
            <form class="form" id="bulk-student-form">
              <div class="field">
                <label for="st-csv">One per line: <code>roll_number,full_name,branch,section,email</code></label>
                <textarea id="st-csv" class="textarea mono" name="csv" placeholder="2025DAMBT10001,Student Name,CSE (AI & ML),a,2025dambt10001@vvitu.ac.in" style="min-height:92px" required></textarea>
              </div>
              <div><button class="btn btn-primary" type="submit">Import students</button></div>
            </form>
          </details>`
        : ''
    }

    <section class="section">
      <h2 class="section-heading">Official Student Registry (${students.length})</h2>
      <div class="table-wrap">
        ${
          students.length
            ? `<table class="tt">
                <thead>
                  <tr>
                    <th>Roll No</th>
                    <th>Name</th>
                    <th>Branch</th>
                    <th>Section</th>
                    <th>Status</th>
                    ${canManageRoster ? '<th></th>' : ''}
                  </tr>
                </thead>
                <tbody>
                  ${students
                    .map(
                      (s) => `
                    <tr>
                      <td class="mono"><strong>${esc(s.roll_number)}</strong></td>
                      <td>${esc(s.full_name)}</td>
                      <td>${esc(s.branch)}</td>
                      <td class="mono">${sectionShort(s.section_id)}</td>
                      <td>${s.claimed_at ? '<span class="tag tag-ok">Verified</span>' : '<span class="tag">Unclaimed</span>'}</td>
                      ${canManageRoster ? `<td><button type="button" class="btn-ghost-danger" data-del-student="${esc(s.roll_number)}">Hold to remove</button></td>` : ''}
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
            : `<div class="empty">No students in the registry yet. Add or bulk import your college roster above.</div>`
        }
      </div>
    </section>

    <section class="section">
      <h2 class="section-heading">Authorized Positions (${allowlist.length})</h2>
      <div class="table-wrap">
        ${
          allowlist.length
            ? `<table class="tt">
                <thead><tr><th>Email</th><th>Role</th><th>Section</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  ${allowlist
                    .map(
                      (a) => `
                    <tr>
                      <td>${esc(a.email)}</td>
                      <td><strong>${esc(ROLE_LABELS[a.role] || a.role)}</strong></td>
                      <td class="mono">${a.section_id ? sectionShort(a.section_id) : 'All'}</td>
                      <td>${a.claimed_at ? '<span class="tag tag-ok">Active</span>' : '<span class="tag tag-warn">Pending</span>'}</td>
                      <td><button type="button" class="btn-ghost-danger" data-del-allow="${esc(a.email)}">Hold to remove</button></td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
            : `<div class="empty">No staff positions pre-approved yet.</div>`
        }
      </div>
    </section>

    ${
      canManageRoster
        ? `<section class="section">
            <h2 class="section-heading">Recent Audit Log (${auditLogs.length})</h2>
            <div class="table-wrap">
              ${
                auditLogs.length
                  ? `<table class="tt">
                      <thead><tr><th>Date</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
                      <tbody>
                        ${auditLogs
                          .map(
                            (l) => `
                          <tr>
                            <td class="mono">${fmtDate(l.created_at)}</td>
                            <td>${esc(l.actor_email)}</td>
                            <td><span class="tag">${esc(l.action)}</span></td>
                            <td class="mono">${esc(l.target)}</td>
                            <td>${esc(l.detail || '—')}</td>
                          </tr>`
                          )
                          .join('')}
                      </tbody>
                    </table>`
                  : `<div class="empty">No administrative events yet.</div>`
              }
            </div>
          </section>`
        : ''
    }
  `;

  document.getElementById('add-student-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          roll_number: fd.get('roll_number'),
          full_name: fd.get('full_name'),
          branch: fd.get('branch'),
          section_id: fd.get('section_id'),
          email: fd.get('email') || '',
        }),
      });
      showToast('Student added to registry');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('bulk-student-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await api('/api/admin/students/bulk', {
        method: 'POST',
        body: JSON.stringify({ csv: fd.get('csv') }),
      });
      showToast(`Imported ${res.imported} student(s) (${res.skipped} skipped)`);
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  bindHoldToDelete('[data-del-student]', async (btn) => {
    try {
      await api(`/api/admin/students/${encodeURIComponent(btn.dataset.delStudent)}`, { method: 'DELETE' });
      showToast('Student removed from registry');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  bindHoldToDelete('[data-del-allow]', async (btn) => {
    try {
      await api(`/api/admin/allowlist/${encodeURIComponent(btn.dataset.delAllow)}`, { method: 'DELETE' });
      showToast('Pre-approval revoked');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function renderTab() {
  if (currentTab === 'materials') return renderMaterials();
  if (currentTab === 'announcements') return renderAnnouncements();
  if (currentTab === 'assignments') return renderAssignments();
  if (currentTab === 'timetable') return renderTimetable();
  if (currentTab === 'pages') return renderPages();
  if (currentTab === 'admin') return renderAdmin();
  currentTab = 'overview';
  return renderOverview();
}

document.querySelectorAll('.nav-link').forEach((btn) =>
  btn.addEventListener('click', () => {
    currentTab = btn.dataset.tab;
    location.hash = currentTab;
    renderChrome();
    renderTab();
  })
);

signoutBtn.addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    stopLiveSync();
    state = null;
    materialSubjectFilter = 'all';
    timetableSectionFilter = null;
    location.hash = '';
    renderAuthGate();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state && !isUserEditing()) {
    refresh();
  }
});

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    const searchEl = document.getElementById('page-search');
    if (searchEl) {
      e.preventDefault();
      searchEl.focus();
    }
  }
});

window.addEventListener('hashchange', () => {
  currentTab = (location.hash || '#overview').slice(1);
  renderChrome();
  renderTab();
});

refresh().catch((err) => {
  appEl.innerHTML = `<div class="panel empty">Failed to load ClassHub: ${esc(err.message)}</div>`;
});

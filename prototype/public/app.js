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

// Day / Night theme synced across sidebar, mobile topbar, and auth gate
function applyTheme(next) {
  document.documentElement.dataset.theme = next;
  if (themeLabelEl) themeLabelEl.textContent = next === 'dark' ? 'Dark' : 'Light';
  localStorage.setItem('classhub_theme', next);
  const isDark = next === 'dark';
  document.querySelectorAll('#theme-toggle, [data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(isDark));
    if (btn.classList.contains('auth-theme-link')) btn.textContent = isDark ? 'Light' : 'Dark';
  });
}

const savedTheme = localStorage.getItem('classhub_theme') || 'light';
applyTheme(savedTheme);
document.addEventListener('click', (e) => {
  const toggleBtn = e.target.closest('#theme-toggle, [data-theme-toggle]');
  if (!toggleBtn) return;
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
});

function closeProfileMenu(returnFocus = false) {
  if (profileMenu.hidden) return;
  profileMenu.hidden = true;
  profileBtn.setAttribute('aria-expanded', 'false');
  if (returnFocus) profileBtn.focus();
}

// Profile dropdown toggle with Escape & focus-leave support
profileBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const open = profileMenu.hidden;
  profileMenu.hidden = !open;
  profileBtn.setAttribute('aria-expanded', String(open));
});
profileWrap.addEventListener('focusout', (e) => {
  if (!profileWrap.contains(e.relatedTarget)) {
    closeProfileMenu(false);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !profileMenu.hidden) {
    e.preventDefault();
    closeProfileMenu(true);
  }
});
document.addEventListener('click', (e) => {
  if (!profileWrap.contains(e.target)) closeProfileMenu(false);
});

// Active hold-to-delete timers tracked globally so re-renders never fire on detached nodes
const activeHoldCancels = new Set();
function cancelAllHoldTimers() {
  for (const fn of Array.from(activeHoldCancels)) fn();
  activeHoldCancels.clear();
}

// Hold-to-delete (1 second press) helper with keyboard (Enter/Space) & cleanup support
function bindHoldToDelete(selector, onConfirm) {
  appEl.querySelectorAll(selector).forEach((btn) => {
    let timer = null;
    let popTimer = null;
    const label = btn.textContent;
    btn.title = 'Hold 1 second to delete (pointer or Enter/Space)';

    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (popTimer) {
        clearTimeout(popTimer);
        popTimer = null;
      }
      activeHoldCancels.delete(cancel);
      btn.classList.remove('is-holding');
      btn.textContent = label;
    };

    const startHold = () => {
      cancel();
      activeHoldCancels.add(cancel);
      btn.classList.add('is-holding');
      btn.textContent = 'Hold…';
      timer = setTimeout(() => {
        timer = null;
        if (!btn.isConnected) {
          cancel();
          return;
        }
        btn.classList.remove('is-holding');
        const target = btn.closest('.list-item, tr, .panel');
        if (target) target.classList.add('is-popping');
        popTimer = setTimeout(async () => {
          popTimer = null;
          activeHoldCancels.delete(cancel);
          if (!btn.isConnected) return;
          await onConfirm(btn);
        }, 290);
      }, 1000);
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      startHold();
    });
    btn.addEventListener('pointerup', cancel);
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('pointercancel', cancel);
    btn.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        e.preventDefault();
        startHold();
      }
    });
    btn.addEventListener('keyup', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        cancel();
      }
    });
    btn.addEventListener('blur', cancel);
  });
}

const modalRoot = document.getElementById('modal-root');
const modalCard = document.getElementById('modal-card');
const changePwBtn = document.getElementById('change-pw-btn');
let modalReturnFocus = null;

function closeModal() {
  if (!modalRoot || modalRoot.hidden) return;
  modalRoot.hidden = true;
  modalCard.innerHTML = '';
  if (modalReturnFocus && typeof modalReturnFocus.focus === 'function') modalReturnFocus.focus();
  modalReturnFocus = null;
}

function openModal(title, bodyHtml) {
  if (!modalRoot || !modalCard) return;
  modalReturnFocus = document.activeElement;
  modalCard.innerHTML = `
    <div class="modal-head">
      <h2 class="modal-title">${esc(title)}</h2>
      <button type="button" class="btn-edit" id="modal-close-btn" aria-label="Close dialog">Close</button>
    </div>
    ${bodyHtml}
  `;
  modalRoot.hidden = false;
  document.getElementById('modal-close-btn')?.addEventListener('click', closeModal);
  const firstInput = modalCard.querySelector('input, textarea, select');
  if (firstInput) firstInput.focus();
}

modalRoot?.addEventListener('click', (e) => {
  if (e.target === modalRoot) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalRoot && !modalRoot.hidden) {
    e.preventDefault();
    closeModal();
  }
});

changePwBtn?.addEventListener('click', () => {
  closeProfileMenu(false);
  openModal('Change password', `
    <form class="form auth-form" id="change-pw-form">
      <div class="field">
        <label for="cpw-new">New password</label>
        <input id="cpw-new" class="input" type="password" minlength="6" autocomplete="new-password" placeholder="Min 6 characters" required />
      </div>
      <div class="field">
        <label for="cpw-confirm">Confirm new password</label>
        <input id="cpw-confirm" class="input" type="password" minlength="6" autocomplete="new-password" placeholder="Repeat new password" required />
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" id="cpw-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary" id="cpw-submit">Update password</button>
      </div>
    </form>
  `);
  document.getElementById('cpw-cancel')?.addEventListener('click', closeModal);
  document.getElementById('change-pw-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = document.getElementById('cpw-new').value;
    const cf = document.getElementById('cpw-confirm').value;
    if (pw !== cf) {
      showToast('Passwords do not match.', true);
      return;
    }
    const btn = document.getElementById('cpw-submit');
    btn.disabled = true;
    btn.textContent = 'Updating…';
    try {
      const res = await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ password: pw }),
      });
      closeModal();
      showToast(res.message || 'Password updated');
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Update password';
      showToast(err.message, true);
    }
  });
});

function csvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

function downloadStudentsCsv(students) {
  const header = ['roll_number', 'full_name', 'branch', 'section_id', 'email', 'claimed_at'];
  const rows = students.map((s) => header.map((k) => csvCell(s[k])).join(','));
  const csv = [header.join(','), ...rows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `classhub-students-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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
  return esc(String(id || '').replace('sec-', 'Sec ').toUpperCase());
}

function escIcs(val) {
  return String(val ?? '')
    .replaceAll('\\', '\\\\')
    .replaceAll('\r\n', '\\n')
    .replaceAll('\r', '\\n')
    .replaceAll('\n', '\\n')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,');
}

function extLinkAttrs(rawUrl) {
  const href = safeUrl(rawUrl);
  if (href === '#') return `href="#"`;
  return `href="${esc(href)}" target="_blank" rel="noopener noreferrer"`;
}

function syncTopbarHeight() {
  if (!topbarEl || topbarEl.hidden) {
    document.documentElement.style.setProperty('--topbar-h', '0px');
    return;
  }
  const h = Math.round(topbarEl.getBoundingClientRect().height || 60);
  document.documentElement.style.setProperty('--topbar-h', `${h}px`);
}
window.addEventListener('resize', syncTopbarHeight);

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
    `UID:${escIcs(asg.id)}@classhub.vvitu`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escIcs(`${asg.subject_code}: ${asg.title}`)}`,
    `DESCRIPTION:${escIcs(asg.instructions || '')}`,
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
  toastEl.setAttribute('role', isError ? 'alert' : 'status');
  toastEl.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 3200);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function uploadFile(file, bucket = 'materials') {
  const fd = new FormData();
  fd.append('bucket', bucket);
  fd.append('file', file);
  const res = await fetch('/api/storage/upload', { method: 'POST', body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  return data;
}

const LOGO_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>`;
const EYE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.8 5.2A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1"/><path d="M6.6 6.6C4.1 8.3 2 12 2 12s3.5 7 10 7a10.4 10.4 0 0 0 4.3-.9"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

let cachedAuthConfig = null;
let authSignupRole = 'student';
let authSavedEmail = '';
let authRecoveryToken = '';

function parseRecoveryHash() {
  const hash = location.hash || '';
  if (!hash.includes('type=recovery') || !hash.includes('access_token=')) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = params.get('access_token');
  const type = params.get('type');
  return type === 'recovery' && token ? token : null;
}

function setAuthBanner(banner) {
  const el = document.getElementById('auth-banner');
  if (!el) return;
  if (!banner || !banner.text) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'auth-banner';
    return;
  }
  el.textContent = banner.text;
  el.className = `auth-banner ${banner.ok ? 'is-ok' : 'is-error'}`;
  el.setAttribute('role', banner.ok ? 'status' : 'alert');
  el.setAttribute('aria-live', banner.ok ? 'polite' : 'assertive');
  el.hidden = false;
}

function isValidVvituEmail(email) {
  return /^[^@\s]+@vvitu\.ac\.in$/i.test(String(email || '').trim());
}

function renderAuthGate(mode = 'login', banner = null) {
  cancelAllHoldTimers();
  document.body.classList.add('is-auth');
  if (sidebarEl) sidebarEl.hidden = true;
  if (topbarEl) topbarEl.hidden = true;
  syncTopbarHeight();
  closeProfileMenu(false);
  roleHintEl.textContent = 'VVITU CSE (AI & ML)';

  const isDark = document.documentElement.dataset.theme === 'dark';
  const isRecovery = mode === 'recovery';
  const isSignup = mode === 'signup';

  if (!isRecovery) {
    location.replace(isSignup ? '#signup' : '#login');
  }

  const editorialHtml = `
    <aside class="auth-editorial" aria-label="About ClassHub">
      <div class="auth-ed-brand">
        <span class="auth-ed-mark" aria-hidden="true">${LOGO_SVG}</span>
        <span>ClassHub</span>
      </div>
      <div class="auth-ed-hero">
        <h2 class="auth-ed-title">One place for class notes, schedules, and deadlines.</h2>
        <p class="auth-ed-lead">Built for VVITU CSE (AI &amp; ML). Sign in with your college email to view your section.</p>
        <ul class="auth-ed-list">
          <li>Daily timetable and live room status</li>
          <li>Slides, PDFs, and lab code by unit</li>
          <li>Assignments, submissions, and marks</li>
          <li>Exam circulars and CR announcements</li>
        </ul>
      </div>
      <div class="auth-ed-foot">
        <span>Sections A, B &amp; C</span>
      </div>
    </aside>
  `;

  const headerHtml = `
    <div class="auth-brand-row">
      <div class="auth-brand-lockup">
        <div class="auth-brand-meta">
          <h1 class="auth-title" tabindex="-1">${isRecovery ? 'Reset password' : isSignup ? 'Student & staff registration' : 'Welcome back'}</h1>
          <span class="auth-dept">Use your @vvitu.ac.in account</span>
        </div>
      </div>
      <button type="button" class="auth-theme-link" data-theme-toggle aria-label="Dark mode" aria-pressed="${isDark}">${isDark ? 'Light' : 'Dark'}</button>
    </div>
  `;

  if (isRecovery) {
    appEl.innerHTML = `
      <div class="auth-shell">
        ${editorialHtml}
        <div class="auth-form-col">
        <div class="auth-card">
          ${headerHtml}
          <h2 class="section-heading">Set a new password</h2>
          <div id="auth-banner" class="auth-banner" hidden></div>
          <form id="sb-recovery-form" class="form auth-form" method="post" action="/api/auth/update-password">
            <div class="field">
              <label for="rec-password">New password</label>
              <div class="pw-wrap">
                <input id="rec-password" class="input" name="password" type="password" placeholder="Min 6 characters" minlength="6" autocomplete="new-password" required />
                <button type="button" class="pw-toggle" data-peek="rec-password" aria-label="Show password" aria-pressed="false">${EYE_ICON}</button>
              </div>
            </div>
            <div class="field">
              <label for="rec-confirm">Confirm new password</label>
              <div class="pw-wrap">
                <input id="rec-confirm" class="input" name="confirm" type="password" placeholder="Repeat new password" minlength="6" autocomplete="new-password" required />
                <button type="button" class="pw-toggle" data-peek="rec-confirm" aria-label="Show password" aria-pressed="false">${EYE_ICON}</button>
              </div>
              <span id="rec-pw-hint" class="field-hint" aria-live="polite"></span>
            </div>
            <button id="rec-submit-btn" class="btn btn-primary auth-submit" type="submit">Update password</button>
            <button type="button" id="rec-back-btn" class="btn btn-block">Back to sign in</button>
          </form>
        </div>
        </div>
      </div>
    `;
    setAuthBanner(banner);
    appEl.querySelectorAll('[data-peek]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.peek);
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.innerHTML = show ? EYE_OFF_ICON : EYE_ICON;
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.setAttribute('aria-pressed', String(show));
      });
    });
    const recPw = document.getElementById('rec-password');
    const recCf = document.getElementById('rec-confirm');
    const recHint = document.getElementById('rec-pw-hint');
    const checkRecMatch = () => {
      if (!recCf.value) {
        recHint.textContent = '';
        recHint.className = 'field-hint';
      } else if (recPw.value === recCf.value) {
        recHint.textContent = 'Passwords match.';
        recHint.className = 'field-hint is-ok';
      } else {
        recHint.textContent = 'Passwords do not match.';
        recHint.className = 'field-hint is-error';
      }
    };
    recPw.addEventListener('input', checkRecMatch);
    recCf.addEventListener('input', checkRecMatch);
    document.getElementById('rec-back-btn').addEventListener('click', () => {
      authRecoveryToken = '';
      renderAuthGate('login');
    });
    document.getElementById('sb-recovery-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (recPw.value.length < 6) {
        setAuthBanner({ ok: false, text: 'Password must be at least 6 characters.' });
        return;
      }
      if (recPw.value !== recCf.value) {
        setAuthBanner({ ok: false, text: 'Passwords do not match.' });
        recCf.focus();
        return;
      }
      const btn = document.getElementById('rec-submit-btn');
      btn.disabled = true;
      btn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span><span>Updating…</span>';
      try {
        const res = await api('/api/auth/update-password', {
          method: 'POST',
          body: JSON.stringify({ access_token: authRecoveryToken, password: recPw.value }),
        });
        authRecoveryToken = '';
        renderAuthGate('login', { ok: true, text: res.message || 'Password updated! You can sign in now.' });
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Update password';
        setAuthBanner({ ok: false, text: err.message });
      }
    });
    return;
  }

  const isStaffSignup = authSignupRole === 'staff';

  appEl.innerHTML = `
    <div class="auth-shell">
      ${editorialHtml}
      <div class="auth-form-col">
      <div class="auth-card">
        ${headerHtml}

        <div class="auth-tabs" role="tablist" aria-label="Authentication mode">
          <button type="button" id="tab-login" role="tab" aria-selected="${!isSignup}" aria-controls="auth-panel" class="auth-tab ${!isSignup ? 'active' : ''}">Sign in</button>
          <button type="button" id="tab-signup" role="tab" aria-selected="${isSignup}" aria-controls="auth-panel" class="auth-tab ${isSignup ? 'active' : ''}">Create account</button>
        </div>

        <div id="auth-banner" class="auth-banner" hidden></div>

        <div id="auth-panel" role="tabpanel" aria-labelledby="${isSignup ? 'tab-signup' : 'tab-login'}">
        ${
          isSignup
            ? `<form id="sb-signup-form" class="form auth-form" method="post" action="/api/auth/signup">
                <fieldset class="field-group">
                  <legend>I am registering as</legend>
                  <div class="role-switch" role="group" aria-label="Account type">
                    <button type="button" id="role-student-btn" class="role-chip ${!isStaffSignup ? 'active' : ''}" aria-pressed="${!isStaffSignup}">Student</button>
                    <button type="button" id="role-staff-btn" class="role-chip ${isStaffSignup ? 'active' : ''}" aria-pressed="${isStaffSignup}">Faculty &amp; Staff</button>
                  </div>
                </fieldset>

                <div class="field">
                  <label for="su-name">Full name</label>
                  <input id="su-name" class="input" name="name" placeholder="Enter your full name" autocomplete="name" required />
                </div>
                <div class="field">
                  <label for="su-email">College email</label>
                  <input id="su-email" class="input" name="email" type="email" value="${esc(authSavedEmail)}" placeholder="${isStaffSignup ? 'name@vvitu.ac.in' : 'rollnumber@vvitu.ac.in'}" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" required />
                  <span id="roll-preview" class="field-hint" aria-live="polite">${isStaffSignup ? 'Pre-approved staff email matched against the allowlist' : 'Verified against the official college registry'}</span>
                </div>

                <div id="student-registry-fields" ${isStaffSignup ? 'hidden' : ''}>
                  <div class="form-row form-row-spaced">
                    <div class="field">
                      <label for="su-roll">Roll number</label>
                      <input id="su-roll" class="input mono" name="roll_number" placeholder="e.g. 2025DAMBT10740" autocapitalize="characters" autocorrect="off" spellcheck="false" ${isStaffSignup ? '' : 'required'} />
                    </div>
                    <div class="field">
                      <label for="su-branch">Branch</label>
                      <select id="su-branch" class="select" name="branch" ${isStaffSignup ? '' : 'required'}>
                        <option value="CSE (AI & ML)">CSE (AI &amp; ML)</option>
                      </select>
                    </div>
                  </div>
                  <div class="field">
                    <label for="su-section">Section</label>
                    <select id="su-section" class="select" name="section_slug" disabled ${isStaffSignup ? '' : 'required'}>
                      <option value="">Loading sections...</option>
                    </select>
                    <div id="su-section-retry" class="section-retry-row" hidden>
                      <span>Could not load sections.</span>
                      <button type="button" id="su-section-retry-btn" class="text-link-btn">Retry</button>
                    </div>
                  </div>
                </div>

                <div class="form-row">
                  <div class="field">
                    <label for="su-password">Password</label>
                    <div class="pw-wrap">
                      <input id="su-password" class="input" name="password" type="password" placeholder="Min 6 chars" minlength="6" autocomplete="new-password" required />
                      <button type="button" class="pw-toggle" data-peek="su-password" aria-label="Show password" aria-pressed="false">${EYE_ICON}</button>
                    </div>
                  </div>
                  <div class="field">
                    <label for="su-confirm">Confirm</label>
                    <div class="pw-wrap">
                      <input id="su-confirm" class="input" name="confirm" type="password" placeholder="Repeat password" minlength="6" autocomplete="new-password" required />
                      <button type="button" class="pw-toggle" data-peek="su-confirm" aria-label="Show password" aria-pressed="false">${EYE_ICON}</button>
                    </div>
                  </div>
                </div>
                <span id="su-pw-hint" class="field-hint" aria-live="polite"></span>
                <button id="su-submit-btn" class="btn btn-primary auth-submit" type="submit">Create account</button>
              </form>`
            : `<form id="sb-login-form" class="form auth-form" method="post" action="/api/auth/login" autocomplete="on">
                <div class="field">
                  <label for="sb-email">College email</label>
                  <input id="sb-email" class="input" name="email" type="email" value="${esc(authSavedEmail)}" placeholder="rollnumber@vvitu.ac.in" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" required />
                </div>
                <div class="field">
                  <div class="field-label-row">
                    <label for="sb-password">Password</label>
                    <button type="button" id="forgot-pw-link" class="text-link-btn">Forgot password?</button>
                  </div>
                  <div class="pw-wrap">
                    <input id="sb-password" class="input" name="password" type="password" placeholder="Enter your password" minlength="6" autocomplete="current-password" autocapitalize="none" autocorrect="off" required />
                    <button type="button" class="pw-toggle" data-peek="sb-password" aria-label="Show password" aria-pressed="false">${EYE_ICON}</button>
                  </div>
                </div>
                <button id="sb-submit-btn" class="btn btn-primary auth-submit" type="submit">Sign in</button>
              </form>`
        }
        </div>

        <div class="auth-help">
          Ask your CR or department admin if your roll number isn’t listed.
        </div>
      </div>
      </div>
    </div>
  `;

  setAuthBanner(banner);

  const captureEmail = () => {
    const el = document.getElementById(isSignup ? 'su-email' : 'sb-email');
    if (el) authSavedEmail = el.value.trim();
  };

  document.getElementById('tab-login').addEventListener('click', () => {
    captureEmail();
    renderAuthGate('login');
  });
  document.getElementById('tab-signup').addEventListener('click', () => {
    captureEmail();
    renderAuthGate('signup');
  });

  appEl.querySelectorAll('[data-peek]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.peek);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = show ? EYE_OFF_ICON : EYE_ICON;
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', String(show));
    });
  });

  const forgotBtn = document.getElementById('forgot-pw-link');
  forgotBtn?.addEventListener('click', async () => {
    const emailInput = document.getElementById('sb-email');
    const email = String(emailInput?.value || '').trim();
    authSavedEmail = email;
    if (!isValidVvituEmail(email)) {
      setAuthBanner({ ok: false, text: 'Enter a valid @vvitu.ac.in email address above first, then click "Forgot password?".' });
      emailInput?.focus();
      return;
    }
    const prevText = forgotBtn.textContent;
    forgotBtn.disabled = true;
    forgotBtn.textContent = 'Sending…';
    try {
      const res = await api('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setAuthBanner({
        ok: true,
        text: `${res.message || `Password reset email requested for ${email}.`} Note: College Outlook/Microsoft 365 inboxes may filter it to Junk or Quarantine.`,
      });
    } catch (err) {
      setAuthBanner({ ok: false, text: err.message });
    } finally {
      forgotBtn.disabled = false;
      forgotBtn.textContent = prevText;
    }
  });

  const loginForm = document.getElementById('sb-login-form');
  if (loginForm) {
    const loginEmailEl = document.getElementById('sb-email');
    loginEmailEl?.addEventListener('input', () => {
      authSavedEmail = loginEmailEl.value.trim();
    });
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = String(loginEmailEl?.value || '').trim();
      const password = String(document.getElementById('sb-password')?.value || '');
      authSavedEmail = email;
      const btn = document.getElementById('sb-submit-btn');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span><span>Signing in…</span>';
      }
      try {
        await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        await refresh(true);
      } catch (err) {
        setAuthBanner({ ok: false, text: err.message });
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Sign in';
        }
        document.getElementById('sb-password')?.focus();
      }
    });
  }

  const signupForm = document.getElementById('sb-signup-form');
  if (signupForm) {
    const regWrap = document.getElementById('student-registry-fields');
    const secSelect = document.getElementById('su-section');
    const branchSelect = document.getElementById('su-branch');
    const rollInput = document.getElementById('su-roll');
    const retryRow = document.getElementById('su-section-retry');
    const retryBtn = document.getElementById('su-section-retry-btn');
    const emailInput = document.getElementById('su-email');
    const preview = document.getElementById('roll-preview');
    const pwInput = document.getElementById('su-password');
    const cfInput = document.getElementById('su-confirm');
    const pwHint = document.getElementById('su-pw-hint');
    const studentRoleBtn = document.getElementById('role-student-btn');
    const staffRoleBtn = document.getElementById('role-staff-btn');

    const applyRoleUi = (role) => {
      authSignupRole = role;
      const staff = role === 'staff';
      regWrap.hidden = staff;
      studentRoleBtn.classList.toggle('active', !staff);
      studentRoleBtn.setAttribute('aria-pressed', String(!staff));
      staffRoleBtn.classList.toggle('active', staff);
      staffRoleBtn.setAttribute('aria-pressed', String(staff));
      rollInput.required = !staff;
      branchSelect.required = !staff;
      secSelect.required = !staff;
      emailInput.placeholder = staff ? 'name@vvitu.ac.in' : 'rollnumber@vvitu.ac.in';
      updateEmailPreview();
    };

    studentRoleBtn.addEventListener('click', () => applyRoleUi('student'));
    staffRoleBtn.addEventListener('click', () => applyRoleUi('staff'));

    const loadAuthConfig = async () => {
      secSelect.disabled = true;
      retryRow.hidden = true;
      secSelect.innerHTML = `<option value="">Loading sections...</option>`;
      try {
        const cfg = cachedAuthConfig || (await api('/api/config'));
        cachedAuthConfig = cfg;
        const list = cfg.sections || [];
        secSelect.innerHTML = list.length
          ? list.map((s) => `<option value="${esc(s.slug)}">${esc(s.name)}</option>`).join('')
          : `<option value="">No sections configured</option>`;
        secSelect.disabled = list.length === 0;
        const branches = Array.isArray(cfg.branches) && cfg.branches.length ? cfg.branches : ['CSE (AI & ML)'];
        branchSelect.innerHTML = branches.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
      } catch {
        cachedAuthConfig = null;
        secSelect.innerHTML = `<option value="">Unable to load sections</option>`;
        secSelect.disabled = true;
        retryRow.hidden = false;
      }
    };

    retryBtn.addEventListener('click', loadAuthConfig);
    loadAuthConfig();

    const updateEmailPreview = () => {
      const val = emailInput.value.trim();
      authSavedEmail = val;
      if (authSignupRole === 'staff') {
        if (!val) {
          preview.textContent = 'Pre-approved staff email matched against the allowlist';
          preview.className = 'field-hint';
        } else if (isValidVvituEmail(val)) {
          preview.textContent = 'Valid institutional domain — checked against staff allowlist';
          preview.className = 'field-hint is-ok';
        } else {
          preview.textContent = 'Must be a valid @vvitu.ac.in address';
          preview.className = 'field-hint is-error';
        }
        return;
      }
      if (isValidVvituEmail(val)) {
        const extracted = val.slice(0, val.indexOf('@')).toUpperCase();
        if (!rollInput.dataset.touched) {
          rollInput.value = extracted;
          preview.textContent = `Detected ID: ${extracted}`;
          preview.className = 'field-hint is-ok';
        } else if (rollInput.value.trim().toUpperCase() && rollInput.value.trim().toUpperCase() !== extracted) {
          preview.textContent = `Email prefix (${extracted}) differs from entered roll number.`;
          preview.className = 'field-hint';
        } else {
          preview.textContent = `Detected ID: ${extracted}`;
          preview.className = 'field-hint is-ok';
        }
      } else {
        if (!rollInput.dataset.touched) rollInput.value = '';
        preview.textContent = val ? 'Must be a valid @vvitu.ac.in address' : 'Verified against the official college registry';
        preview.className = val ? 'field-hint is-error' : 'field-hint';
      }
    };

    emailInput.addEventListener('input', updateEmailPreview);
    rollInput.addEventListener('input', () => {
      rollInput.dataset.touched = '1';
      const pos = rollInput.selectionStart;
      rollInput.value = rollInput.value.toUpperCase();
      if (pos !== null) rollInput.setSelectionRange(pos, pos);
      updateEmailPreview();
    });

    const checkPwMatch = () => {
      if (!cfInput.value) {
        pwHint.textContent = '';
        pwHint.className = 'field-hint';
      } else if (pwInput.value === cfInput.value) {
        pwHint.textContent = 'Passwords match.';
        pwHint.className = 'field-hint is-ok';
      } else {
        pwHint.textContent = 'Passwords do not match.';
        pwHint.className = 'field-hint is-error';
      }
    };
    pwInput.addEventListener('input', checkPwMatch);
    cfInput.addEventListener('input', checkPwMatch);

    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(signupForm);
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');
      const confirm = String(fd.get('confirm') || '');
      authSavedEmail = email;
      if (!isValidVvituEmail(email)) {
        setAuthBanner({ ok: false, text: 'Only valid @vvitu.ac.in email addresses are allowed.' });
        emailInput.focus();
        return;
      }
      if (password !== confirm) {
        setAuthBanner({ ok: false, text: 'Passwords do not match.' });
        cfInput.focus();
        return;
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
            roll_number: authSignupRole === 'staff' ? '' : String(fd.get('roll_number') || '').trim().toUpperCase(),
            branch: authSignupRole === 'staff' ? '' : fd.get('branch'),
            section_slug: authSignupRole === 'staff' ? '' : fd.get('section_slug'),
            password,
          }),
        });
        renderAuthGate('login', {
          ok: true,
          text: 'Account created! You can sign in now.',
        });
        document.getElementById('sb-password')?.focus();
      } catch (err) {
        setAuthBanner({ ok: false, text: err.message });
        if (suBtn) {
          suBtn.disabled = false;
          suBtn.textContent = 'Create account';
        }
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
        if (['overview', 'announcements', 'assignments', 'materials'].includes(currentTab)) {
          cancelAllHoldTimers();
          renderTab();
        }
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
  const recovery = parseRecoveryHash();
  if (recovery) {
    stopLiveSync();
    authRecoveryToken = recovery;
    history.replaceState(null, '', '#reset-password');
    renderAuthGate('recovery');
    return;
  }

  const qs = timetableSectionFilter ? `?timetable_section=${encodeURIComponent(timetableSectionFilter)}` : '';
  try {
    state = await api(`/api/state${qs}`);
    detectLiveUpdates(state);
    startLiveSync();
    if (sidebarEl) sidebarEl.hidden = false;
    if (topbarEl) topbarEl.hidden = false;
    document.body.classList.remove('is-auth');
    syncTopbarHeight();
    if (routeByRole || !location.hash || location.hash === '#login' || location.hash === '#signup' || location.hash === '#reset-password') {
      currentTab = defaultTabForRole(state.user.role);
      location.hash = currentTab;
    }
    renderChrome();
    renderTab();
  } catch (err) {
    stopLiveSync();
    if (err.status === 401 || String(err.message).toLowerCase().includes('authentication required')) {
      renderAuthGate(location.hash === '#signup' ? 'signup' : 'login');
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
  if (crumbEl) crumbEl.textContent = tabTitles[currentTab] || 'Home';

  document.querySelectorAll('.nav-link[data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === currentTab;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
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
  document.getElementById('pm-section').textContent = state.user.section_id ? state.user.section_id.replace('sec-', 'Sec ').toUpperCase() : 'All';

  const allSectionNames = (state.sections || []).map((s) => s.name.replace(/^Section\s+/i, '')).join(', ');
  const scope =
    state.user.role === 'main_admin' || state.user.role === 'faculty'
      ? allSectionNames ? `Sections ${allSectionNames}` : 'All sections'
      : state.user.section_id
        ? state.user.section_id.replace('sec-', 'Sec ').toUpperCase()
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
  const recentMaterials = state.materials.slice(0, 4);
  const latestAnnouncements = state.announcements.slice(0, 4);
  const todayLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
  const isLive = Boolean(nextClass && isClassLiveNow(nextClass.entry));

  appEl.innerHTML = `
    <div class="page-header page-header-flush">
      <div>
        <h1 class="page-title">${todayLabel}</h1>
        <p class="page-subtitle">${ROLE_LABELS[state.user.role]} · ${sectionLabel}${state.user.roll_number ? ` · <span class="mono">${esc(state.user.roll_number)}</span>` : ''}</p>
      </div>
    </div>

    <div class="today-strip ${isLive ? 'is-live' : ''}">
      <div class="today-strip-main">
        <div class="item-meta" style="margin:0">${isLive ? 'In class now' : nextClass ? 'Next class' : 'Today’s schedule'}</div>
        <h2 class="today-strip-title">${nextClass ? esc(nextClass.entry.subject_name) : 'No remaining classes today'}</h2>
        <div class="today-strip-meta">${nextClass ? `${esc(nextClass.label)} · <span class="mono">${esc(nextClass.entry.start_time)} – ${esc(nextClass.entry.end_time)}</span>` : 'Check the full weekly timetable for upcoming sessions.'}</div>
      </div>
      <button type="button" class="btn" id="jump-timetable">View timetable</button>
    </div>

    <div class="two-col">
      <section class="section">
        <div class="section-head-row">
          <h2 class="section-heading">Assignments (${activeAssignments.length} open)</h2>
          <button type="button" class="section-link" id="jump-due48">View all</button>
        </div>
        <div class="panel">
          ${
            activeAssignments.length
              ? `<ul class="list">${activeAssignments
                  .slice(0, 4)
                  .map(
                    (a) => `
                <li class="list-item">
                  <div class="item-top">
                    <h3 class="item-title">${esc(a.title)}</h3>
                    ${dueBadge(a)}
                  </div>
                  <div class="item-meta">${esc(a.subject_code)} · ${fmtRelative(a.due_at)}${due48.includes(a) ? ' · Due within 48h' : ''}</div>
                </li>`
                  )
                  .join('')}</ul>`
              : `<div class="empty">No open assignments for your section.</div>`
          }
        </div>
      </section>

      <section class="section">
        <div class="section-head-row">
          <h2 class="section-heading">Announcements</h2>
          <button type="button" class="section-link" id="jump-anns">View all</button>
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
                        : a.urgency === 'important'
                          ? `<span class="tag tag-warn">Important</span>`
                          : a.is_pinned
                            ? `<span class="tag tag-accent">Pinned</span>`
                            : `<span class="mono meta-date">${fmtDate(a.created_at)}</span>`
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

    <section class="section">
      <div class="section-head-row">
        <h2 class="section-heading">Recent Materials</h2>
        <button type="button" class="section-link" id="jump-mats">View all</button>
      </div>
      <div class="panel">
        ${
          recentMaterials.length
            ? `<ul class="list">${recentMaterials
                .map(
                  (m) => `
              <li class="list-item">
                <div class="item-top">
                  <h3 class="item-title"><a ${extLinkAttrs(m.url)}>${esc(m.title)}</a></h3>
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
  `;

  document.getElementById('jump-timetable')?.addEventListener('click', () => {
    currentTab = 'timetable';
    location.hash = 'timetable';
    renderChrome();
    renderTab(true);
  });
  document.getElementById('jump-mats')?.addEventListener('click', () => {
    currentTab = 'materials';
    location.hash = 'materials';
    renderChrome();
    renderTab(true);
  });
  document.getElementById('jump-anns')?.addEventListener('click', () => {
    currentTab = 'announcements';
    location.hash = 'announcements';
    renderChrome();
    renderTab(true);
  });
  document.getElementById('jump-due48')?.addEventListener('click', () => {
    assignmentStatusFilter = 'pending';
    currentTab = 'assignments';
    location.hash = 'assignments';
    renderChrome();
    renderTab(true);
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
                <span id="mat-upload-status" class="field-hint" role="status" aria-live="polite"></span>
              </div>
              <div class="field">
                <label for="mat-url">URL (auto-filled on upload, or paste link)</label>
                <input id="mat-url" class="input" name="url" type="url" placeholder="https://..." required />
              </div>
              <fieldset class="field-group">
                <legend>Target sections</legend>
                <div class="checks">${sectionCheckboxes()}</div>
              </fieldset>
              <div><button id="mat-submit-btn" class="btn btn-primary" type="submit">Publish</button></div>
            </form>
          </details>`
        : ''
    }

    <div class="sticky-filters">
      <div class="filter-bar" role="group" aria-label="Filter materials by subject">
        <input id="page-search" class="input search-input" type="search" aria-label="Search materials" placeholder="Search materials" value="${esc(searchQuery)}" />
        <button type="button" class="pill ${materialSubjectFilter === 'all' ? 'active' : ''}" aria-pressed="${materialSubjectFilter === 'all'}" data-sub="all">All subjects</button>
        ${state.subjects
          .map(
            (s) =>
              `<button type="button" class="pill ${materialSubjectFilter === s.id ? 'active' : ''}" aria-pressed="${materialSubjectFilter === s.id}" data-sub="${esc(s.id)}">${esc(s.name)}</button>`
          )
          .join('')}
      </div>
      <div class="filter-bar" role="group" aria-label="Filter materials by type and unit">
        ${['all', 'pdf', 'slides', 'lab', 'notes', 'link']
          .map(
            (t) =>
              `<button type="button" class="pill ${materialTypeFilter === t ? 'active' : ''}" aria-pressed="${materialTypeFilter === t}" data-mtype="${t}">${t === 'all' ? 'All types' : t === 'lab' ? 'Lab Code' : t.toUpperCase()}</button>`
          )
          .join('')}
        ${units
          .map(
            (u) =>
              `<button type="button" class="pill ${materialUnitFilter === u ? 'active' : ''}" aria-pressed="${materialUnitFilter === u}" data-munit="${esc(u)}">${esc(u)}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="panel" id="materials-list-panel"></div>
  `;

  const renderMaterialRows = () => {
    const panel = document.getElementById('materials-list-panel');
    if (!panel) return;
    const query = searchQuery.trim().toLowerCase();
    const list = state.materials.filter((m) => {
      if (materialSubjectFilter !== 'all' && m.subject_id !== materialSubjectFilter) return false;
      if (materialTypeFilter !== 'all' && String(m.kind || '').toLowerCase() !== materialTypeFilter) return false;
      if (materialUnitFilter !== 'all' && m.unit !== materialUnitFilter) return false;
      if (query && !`${m.title} ${m.subject_name} ${m.unit || ''} ${m.kind}`.toLowerCase().includes(query)) return false;
      return true;
    });
    panel.innerHTML = list.length
      ? `<ul class="list">${list
          .map(
            (m) => `
        <li class="list-item">
          <div class="item-top">
            <h3 class="item-title"><a ${extLinkAttrs(m.url)}>${esc(m.title)}</a></h3>
            <div class="tags">
              <span class="tag">${esc(m.kind)}</span>
              ${m.can_delete ? `<button type="button" class="btn-ghost-danger" data-del-material="${esc(m.id)}" aria-label="Hold 1 second to remove ${esc(m.title)}">Hold to remove</button>` : ''}
            </div>
          </div>
          <div class="item-meta">${esc(m.subject_name)}${m.unit ? ` · ${esc(m.unit)}` : ''} · ${m.section_ids.map(sectionShort).join(', ')} · ${esc(m.uploaded_by_name)}</div>
        </li>`
          )
          .join('')}</ul>`
      : `<div class="empty">No materials match this filter.</div>`;

    bindHoldToDelete('[data-del-material]', async (btn) => {
      try {
        await api(`/api/materials/${btn.dataset.delMaterial}`, { method: 'DELETE' });
        showToast('Material removed');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  };
  renderMaterialRows();

  const searchEl = document.getElementById('page-search');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      searchQuery = searchEl.value;
      renderMaterialRows();
    });
  }

  appEl.querySelectorAll('[data-mtype]').forEach((btn) =>
    btn.addEventListener('click', () => {
      materialTypeFilter = btn.dataset.mtype;
      appEl.querySelectorAll('[data-mtype]').forEach((b) => {
        const active = b.dataset.mtype === materialTypeFilter;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderMaterialRows();
    })
  );

  appEl.querySelectorAll('[data-munit]').forEach((btn) =>
    btn.addEventListener('click', () => {
      materialUnitFilter = materialUnitFilter === btn.dataset.munit ? 'all' : btn.dataset.munit;
      appEl.querySelectorAll('[data-munit]').forEach((b) => {
        const active = b.dataset.munit === materialUnitFilter;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderMaterialRows();
    })
  );

  appEl.querySelectorAll('[data-sub]').forEach((btn) =>
    btn.addEventListener('click', () => {
      materialSubjectFilter = btn.dataset.sub;
      appEl.querySelectorAll('[data-sub]').forEach((b) => {
        const active = b.dataset.sub === materialSubjectFilter;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderMaterialRows();
    })
  );

  const form = document.getElementById('material-form');
  if (form) {
    const fileInput = document.getElementById('mat-file');
    const urlInput = document.getElementById('mat-url');
    const statusEl = document.getElementById('mat-upload-status');
    const submitBtn = document.getElementById('mat-submit-btn');
    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        statusEl.textContent = `Uploading ${file.name}...`;
        statusEl.className = 'field-hint';
        if (submitBtn) submitBtn.disabled = true;
        try {
          const data = await uploadFile(file, 'materials');
          urlInput.value = data.url;
          statusEl.textContent = `Uploaded: ${file.name}`;
          statusEl.className = 'field-hint is-ok';
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.className = 'field-hint is-error';
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const sectionIds = fd.getAll('section_ids');
      if (sectionIds.length === 0) {
        showToast('Select at least one target section.', true);
        return;
      }
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span><span>Publishing…</span>';
      }
      try {
        await api('/api/materials', {
          method: 'POST',
          body: JSON.stringify({
            subject_id: fd.get('subject_id'),
            kind: fd.get('kind'),
            unit: fd.get('unit') || '',
            title: fd.get('title'),
            url: fd.get('url'),
            section_ids: sectionIds,
          }),
        });
        showToast('Material published');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Publish';
        }
      }
    });
  }
}

let announcementsVisibleCount = 10;

function renderAnnouncements() {
  const canPost = state.user.role !== 'student';
  const pinned = state.announcements.filter((a) => a.is_pinned || a.urgency === 'urgent');
  const regular = state.announcements.filter((a) => !a.is_pinned && a.urgency !== 'urgent');
  const regularVisible = regular.slice(0, announcementsVisibleCount);
  const remainingRegular = regular.length - regularVisible.length;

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
          ${a.can_delete ? `<button type="button" class="btn-edit" data-edit-ann="${esc(a.id)}" aria-label="Edit ${esc(a.title)}">Edit</button>` : ''}
          ${a.can_delete ? `<button type="button" class="btn-ghost-danger" data-del-ann="${esc(a.id)}" aria-label="Hold 1 second to remove ${esc(a.title)}">Hold to remove</button>` : ''}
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
                <div class="field field-end">
                  <label class="check check-padded"><input type="checkbox" name="is_pinned" value="1" /> Pin to top</label>
                </div>
              </div>
              <fieldset class="field-group">
                <legend>Target sections</legend>
                <div class="checks">${sectionCheckboxes()}</div>
              </fieldset>
              <div><button id="ann-submit-btn" class="btn btn-primary" type="submit">Post notice</button></div>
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
        ${regularVisible.length ? `<ul class="list">${renderAnnList(regularVisible)}</ul>${remainingRegular > 0 ? `<div class="load-more-row"><button type="button" class="btn" id="ann-load-more">Show ${Math.min(10, remainingRegular)} more (${remainingRegular} remaining)</button></div>` : ''}` : `<div class="empty">${pinned.length ? 'No routine updates yet.' : 'No announcements for your section.'}</div>`}
      </div>
    </section>
  `;

  const loadMoreAnnBtn = appEl.querySelector('#ann-load-more');
  if (loadMoreAnnBtn) {
    loadMoreAnnBtn.addEventListener('click', () => {
      announcementsVisibleCount += 10;
      renderAnnouncements();
    });
  }

  appEl.querySelectorAll('[data-edit-ann]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const a = state.announcements.find((x) => x.id === btn.dataset.editAnn);
      if (!a) return;
      openModal('Edit announcement', `
        <form class="form auth-form" id="edit-ann-form">
          <div class="field">
            <label for="ea-title">Title</label>
            <input id="ea-title" class="input" name="title" value="${esc(a.title)}" required />
          </div>
          <div class="field">
            <label for="ea-body">Message</label>
            <textarea id="ea-body" class="textarea" name="body" required>${esc(a.body)}</textarea>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="ea-urgency">Priority</label>
              <select id="ea-urgency" class="select" name="urgency">
                <option value="normal" ${a.urgency === 'normal' ? 'selected' : ''}>Routine update</option>
                <option value="important" ${a.urgency === 'important' ? 'selected' : ''}>Important</option>
                <option value="urgent" ${a.urgency === 'urgent' ? 'selected' : ''}>Urgent / Exam Circular</option>
              </select>
            </div>
            <div class="field field-end">
              <label class="check check-padded"><input type="checkbox" name="is_pinned" value="1" ${a.is_pinned ? 'checked' : ''} /> Pin to top</label>
            </div>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" id="ea-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Save changes</button>
          </div>
        </form>
      `);
      document.getElementById('ea-cancel')?.addEventListener('click', closeModal);
      document.getElementById('edit-ann-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api(`/api/announcements/${encodeURIComponent(a.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              title: fd.get('title'),
              body: fd.get('body'),
              urgency: fd.get('urgency'),
              is_pinned: Boolean(fd.get('is_pinned')),
            }),
          });
          closeModal();
          showToast('Announcement updated');
          await refresh();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    })
  );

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
      const sectionIds = fd.getAll('section_ids');
      if (sectionIds.length === 0) {
        showToast('Select at least one target section.', true);
        return;
      }
      const btn = document.getElementById('ann-submit-btn');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span><span>Posting…</span>';
      }
      try {
        await api('/api/announcements', {
          method: 'POST',
          body: JSON.stringify({
            title: fd.get('title'),
            body: fd.get('body'),
            urgency: fd.get('urgency') || 'normal',
            is_pinned: Boolean(fd.get('is_pinned')),
            section_ids: sectionIds,
          }),
        });
        showToast('Announcement posted');
        await refresh();
      } catch (err) {
        showToast(err.message, true);
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Post notice';
        }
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
              <fieldset class="field-group">
                <legend>Target sections</legend>
                <div class="checks">${sectionCheckboxes()}</div>
              </fieldset>
              <div><button class="btn btn-primary" type="submit">Create assignment</button></div>
            </form>
          </details>`
        : ''
    }

    <div class="filter-bar" role="group" aria-label="Filter assignments by status">
      <button type="button" class="pill ${assignmentStatusFilter === 'all' ? 'active' : ''}" aria-pressed="${assignmentStatusFilter === 'all'}" data-asg-filter="all">All</button>
      <button type="button" class="pill ${assignmentStatusFilter === 'pending' ? 'active' : ''}" aria-pressed="${assignmentStatusFilter === 'pending'}" data-asg-filter="pending">${isStudentLike ? 'Pending' : 'Has ungraded'}</button>
      <button type="button" class="pill ${assignmentStatusFilter === 'graded' ? 'active' : ''}" aria-pressed="${assignmentStatusFilter === 'graded'}" data-asg-filter="graded">Graded</button>
    </div>

    <div class="panel">
      ${(() => {
        const filteredAsg = state.assignments.filter((a) => {
          if (assignmentStatusFilter === 'pending') {
            return isStudentLike ? !a.my_submission : a.submissions.some((s) => s.marks === null);
          }
          if (assignmentStatusFilter === 'graded') {
            return isStudentLike ? a.my_submission?.marks !== null && a.my_submission?.marks !== undefined : a.submissions.some((s) => s.marks !== null);
          }
          return true;
        });
        return filteredAsg.length
          ? `<ul class="list">${filteredAsg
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
                  ${a.can_delete ? `<button type="button" class="btn-ghost-danger" data-del-asg="${esc(a.id)}" aria-label="Hold 1 second to remove ${esc(a.title)}">Hold to remove</button>` : ''}
                </div>
              </div>
              <div class="item-meta">${fmtRelative(a.due_at)} · ${a.section_ids.map(sectionShort).join(', ')}</div>
              <p class="item-body">${esc(a.instructions)}</p>
              <div class="action-row">
                ${a.form_url ? `<a class="btn btn-primary" ${extLinkAttrs(a.form_url)}>Open Google Form</a>` : ''}
                <button type="button" class="btn" data-ics-asg="${esc(a.id)}">Add to Calendar (.ics)</button>
              </div>

              ${
                isStudentLike
                  ? a.mode === 'offline'
                    ? `<div class="submission-box">
                        <div class="item-top">
                          <strong class="sub-box-label">Offline assignment</strong>
                          <span class="tag tag-ok">Active</span>
                        </div>
                        <div class="item-meta sub-box-hint">No online upload required — submit directly in class by ${fmtDate(a.due_at)}.</div>
                      </div>`
                    : `<div class="submission-box">
                        ${
                          a.my_submission
                            ? `<div class="item-top">
                                <strong class="sub-box-label">Your submission</strong>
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
                                  <label for="ans-${esc(a.id)}">Write your response</label>
                                  <textarea id="ans-${esc(a.id)}" class="textarea" name="answer_text" placeholder="Summarize your answer or paste a link..." required></textarea>
                                </div>
                                <div class="field sub-submit-row">
                                  <label for="ans-file-${esc(a.id)}">Attach file (optional — PDF, DOCX, ZIP, image, max 20 MB)</label>
                                  <input id="ans-file-${esc(a.id)}" class="input" type="file" data-sub-file="${esc(a.id)}" accept=".pdf,.docx,.zip,.png,.jpg,.jpeg,.webp" />
                                  <span id="ans-file-status-${esc(a.id)}" class="field-hint" role="status" aria-live="polite"></span>
                                </div>
                                <div class="sub-submit-row"><button class="btn btn-primary" type="submit">Submit response</button></div>
                              </form>`
                        }
                      </div>`
                  : ''
              }

              ${
                a.can_grade
                  ? `<div class="submission-box">
                      <div class="sub-count">
                        Submissions (${a.submissions.length})
                      </div>
                      ${
                        a.submissions.length
                          ? a.submissions
                              .map(
                                (s) => `
                            <div class="sub-row">
                              <div class="item-top">
                                <strong class="sub-student">${esc(s.student_name)} <span class="mono sub-meta-inline">${esc(s.roll_number || '')} · ${sectionShort(s.section_id)}</span></strong>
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
                                  <textarea id="fb-${esc(s.id)}" class="textarea textarea-sm" name="feedback" placeholder="Brief feedback...">${esc(s.feedback || '')}</textarea>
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
          : `<div class="empty">No assignments available.</div>`;
      })()}
    </div>
  `;

  appEl.querySelectorAll('[data-check-asg]').forEach((chk) =>
    chk.addEventListener('change', async () => {
      const prev = !chk.checked;
      const item = chk.closest('.list-item');
      if (item) item.classList.toggle('item-done', chk.checked);
      try {
        const res = await api(`/api/assignments/${chk.dataset.checkAsg}/toggle-check`, { method: 'POST' });
        const target = state.assignments.find((x) => x.id === chk.dataset.checkAsg);
        if (target) target.is_checked = res.is_checked;
        chk.checked = Boolean(res.is_checked);
        if (item) item.classList.toggle('item-done', Boolean(res.is_checked));
      } catch (err) {
        chk.checked = prev;
        if (item) item.classList.toggle('item-done', prev);
        showToast(err.message, true);
      }
    })
  );

  appEl.querySelectorAll('[data-sub-file]').forEach((input) =>
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      const id = input.dataset.subFile;
      const status = document.getElementById(`ans-file-status-${id}`);
      const textarea = document.getElementById(`ans-${id}`);
      if (status) { status.textContent = `Uploading ${file.name}...`; status.className = 'field-hint'; }
      try {
        const data = await uploadFile(file, 'submissions');
        if (textarea) {
          textarea.value = textarea.value.trim() ? `${textarea.value.trim()}\nAttachment: ${data.url}` : `Attachment: ${data.url}`;
        }
        if (status) { status.textContent = `Attached: ${file.name}`; status.className = 'field-hint is-ok'; }
      } catch (err) {
        if (status) { status.textContent = err.message; status.className = 'field-hint is-error'; }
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
          ? `<div class="filter-bar filter-bar-flush">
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
        ? `<div class="panel tt-pdf-card">
            <div>
              <div class="tt-pdf-title">${esc(state.timetable_pdf.title || 'Official Timetable (PDF)')}</div>
              <div class="item-meta">Updated ${fmtDate(state.timetable_pdf.updated_at)}</div>
            </div>
            <div class="tags">
              <a class="btn btn-primary" ${extLinkAttrs(state.timetable_pdf.pdf_url)}>Open PDF</a>
              ${canSwitchSection ? `<button type="button" class="btn-ghost-danger" id="del-tt-pdf" aria-label="Hold 1 second to remove timetable PDF">Hold to remove</button>` : ''}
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
                <span id="tt-pdf-status" class="field-hint" role="status" aria-live="polite"></span>
              </div>
              <div class="field">
                <label for="tt-pdf-url">PDF URL (auto-filled on upload, or paste link)</label>
                <input id="tt-pdf-url" class="input" name="pdf_url" type="url" value="${esc(state.timetable_pdf?.pdf_url || '')}" placeholder="https://.../timetable.pdf" required />
              </div>
              <div><button id="tt-pdf-submit-btn" class="btn btn-primary" type="submit">Save timetable PDF</button></div>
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

    <div class="filter-bar filter-bar-split">
      <div class="filter-row-group" role="group" aria-label="Filter timetable by day">
        ${['all', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']
          .map(
            (d) =>
              `<button type="button" class="pill ${timetableDayFilter === d ? 'active' : ''}" aria-pressed="${timetableDayFilter === d}" data-tt-day="${d}">${d === 'all' ? 'All days' : d}</button>`
          )
          .join('')}
      </div>
      <div class="filter-row-group" role="group" aria-label="Filter timetable by batch">
        ${['all', 'batch a', 'batch b']
          .map(
            (b) =>
              `<button type="button" class="pill ${timetableBatchFilter === b ? 'active' : ''}" aria-pressed="${timetableBatchFilter === b}" data-tt-batch="${b}">${b === 'all' ? 'All batches' : b === 'batch a' ? 'Batch A' : 'Batch B'}</button>`
          )
          .join('')}
      </div>
    </div>

    ${(() => {
      const filteredSlots = state.timetable.filter((t) => {
        if (timetableDayFilter !== 'all' && t.day !== timetableDayFilter) return false;
        if (timetableBatchFilter !== 'all' && !`${t.room} ${t.subject_name}`.toLowerCase().includes(timetableBatchFilter)) return false;
        return true;
      });
      return filteredSlots.length
        ? `<div class="table-wrap"><table class="tt">
            <caption class="sr-only">Class timetable schedule</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Time</th>
                <th scope="col">Subject</th>
                <th scope="col">Faculty</th>
                <th scope="col">Room</th>
                ${canSwitchSection ? '<th scope="col"><span class="sr-only">Actions</span></th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${filteredSlots
                .map((t) => {
                  const live = isClassLiveNow(t);
                  return `
                <tr class="${live ? 'row-live' : ''}">
                  <td><strong>${esc(t.day)}</strong>${live ? ' <span class="tag tag-ok">Live</span>' : ''}</td>
                  <td class="mono">${esc(t.start_time)} – ${esc(t.end_time)}</td>
                  <td>${esc(t.subject_name)} <span class="mono">(${esc(t.subject_code)})</span></td>
                  <td>${esc(t.faculty_name)}</td>
                  <td class="mono">${esc(t.room)}</td>
                  ${canSwitchSection ? `<td><button type="button" class="btn-ghost-danger" data-del-tt="${esc(t.id)}" aria-label="Hold 1 second to remove ${esc(t.subject_code)} slot on ${esc(t.day)}">Hold to remove</button></td>` : ''}
                </tr>`;
                })
                .join('')}
            </tbody>
          </table></div>`
        : `<div class="panel empty">No classes match this day / batch filter.</div>`;
    })()}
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

  bindHoldToDelete('[data-del-tt]', async (btn) => {
    try {
      await api(`/api/timetable/${encodeURIComponent(btn.dataset.delTt)}`, { method: 'DELETE' });
      showToast('Timetable slot removed');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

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
    const submitBtn = document.getElementById('tt-pdf-submit-btn');
    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        statusEl.textContent = `Uploading ${file.name}...`;
        statusEl.className = 'field-hint';
        if (submitBtn) submitBtn.disabled = true;
        try {
          const data = await uploadFile(file, 'materials');
          urlInput.value = data.url;
          statusEl.textContent = `Uploaded: ${file.name}`;
          statusEl.className = 'field-hint is-ok';
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.className = 'field-hint is-error';
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
    ttPdfForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(ttPdfForm);
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span><span>Saving…</span>';
      }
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
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Save timetable PDF';
        }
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

  appEl.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Handbook</h1>
        <p class="page-subtitle">Course handbook pages, policies, and guides.</p>
      </div>
    </div>

    ${
      canEdit
        ? `<details class="composer">
            <summary>New handbook page</summary>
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
                <textarea id="cms-body" class="textarea textarea-lg" name="body" placeholder="Write page content..." required></textarea>
              </div>
              <div><button id="cms-submit-btn" class="btn btn-primary" type="submit">Save page</button></div>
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
                  ${p.can_edit ? `<button type="button" class="btn-edit" data-edit-page="${esc(p.id)}" aria-label="Edit ${esc(p.title)}">Edit</button>` : ''}
                  ${p.can_edit ? `<button type="button" class="btn-ghost-danger" data-del-page="${esc(p.id)}" aria-label="Hold 1 second to remove ${esc(p.title)}">Hold to remove</button>` : ''}
                </div>
              </div>
              ${p.summary ? `<div class="item-meta">${esc(p.summary)}</div>` : ''}
              <p class="item-body pre-line">${esc(p.body)}</p>
              <div class="item-meta">/${esc(p.slug)} · ${esc(p.author_name)} · ${fmtDate(p.updated_at)}</div>
            </li>`
              )
              .join('')}</ul>`
          : `<div class="empty">No pages published yet.</div>`
      }
    </div>
  `;

  appEl.querySelectorAll('[data-edit-page]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const p = (state.cms_pages || []).find((x) => x.id === btn.dataset.editPage);
      if (!p) return;
      openModal('Edit handbook page', `
        <form class="form auth-form" id="edit-page-form">
          <div class="form-row">
            <div class="field">
              <label for="ep-title">Title</label>
              <input id="ep-title" class="input" name="title" value="${esc(p.title)}" required />
            </div>
            <div class="field">
              <label for="ep-status">Status</label>
              <select id="ep-status" class="select" name="status">
                <option value="published" ${p.status === 'published' ? 'selected' : ''}>Published</option>
                <option value="draft" ${p.status === 'draft' ? 'selected' : ''}>Draft</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label for="ep-summary">Summary</label>
            <input id="ep-summary" class="input" name="summary" value="${esc(p.summary || '')}" />
          </div>
          <div class="field">
            <label for="ep-body">Content</label>
            <textarea id="ep-body" class="textarea textarea-lg" name="body" required>${esc(p.body)}</textarea>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" id="ep-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Save changes</button>
          </div>
        </form>
      `);
      document.getElementById('ep-cancel')?.addEventListener('click', closeModal);
      document.getElementById('edit-page-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api(`/api/cms/pages/${encodeURIComponent(p.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              title: fd.get('title'),
              summary: fd.get('summary'),
              body: fd.get('body'),
              status: fd.get('status'),
            }),
          });
          closeModal();
          showToast('Handbook page updated');
          await refresh();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    })
  );

  bindHoldToDelete('[data-del-page]', async (btn) => {
    try {
      await api(`/api/cms/pages/${btn.dataset.delPage}`, { method: 'DELETE' });
      showToast('Page removed');
      await refresh();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const form = document.getElementById('cms-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const btn = document.getElementById('cms-submit-btn');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span><span>Saving…</span>';
      }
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
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Save page';
        }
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
  const st = state.stack || {};

  appEl.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Registry &amp; Admin</h1>
        <p class="page-subtitle">Verified college student roster, staff approvals, subjects, and audit history.</p>
      </div>
      ${state.user.role === 'main_admin' ? `<a class="btn" href="/api/admin/backup" target="_blank" rel="noopener noreferrer">Download Backup (.json)</a>` : ''}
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
                <textarea id="st-csv" class="textarea mono textarea-md" name="csv" placeholder="2025DAMBT10001,Student Name,CSE (AI & ML),a,2025dambt10001@vvitu.ac.in" required></textarea>
              </div>
              <div><button class="btn btn-primary" type="submit">Import students</button></div>
            </form>
          </details>

          <details class="composer">
            <summary>Pre-approve position (CR / Faculty / HOD / Principal)</summary>
            <form class="form" id="allowlist-form">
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
          </details>

          <details class="composer">
            <summary>Bulk import positions (CSV)</summary>
            <form class="form" id="bulk-allow-form">
              <div class="field">
                <label for="bulk-csv">One per line: <code>email,role,section</code> (e.g. <code>2025dambt10001@vvitu.ac.in,student,a</code>)</label>
                <textarea id="bulk-csv" class="textarea mono textarea-md" name="csv" placeholder="2025dambt10001@vvitu.ac.in,student,a&#10;hod.aiml@vvitu.ac.in,hod," required></textarea>
              </div>
              <div><button class="btn btn-primary" type="submit">Import positions</button></div>
            </form>
          </details>

          ${
            state.user.role === 'main_admin'
              ? `<details class="composer">
                  <summary>Add subject</summary>
                  <form class="form" id="subject-form">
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
                  </form>
                </details>`
              : ''
          }

          <details class="composer">
            <summary>System stack &amp; rank hierarchy</summary>
            <div class="composer-body">
              <p class="sys-summary-line">Backend: ${esc(st.auth === 'supabase' ? 'Supabase Auth' : 'Local Auth')} · ${esc(st.db || 'TiDB')} · ${esc(st.storage || 'Storage')}</p>
              <div class="table-wrap">
                <table class="tt">
                  <caption class="sr-only">Rank hierarchy and permissions</caption>
                  <thead>
                    <tr>
                      <th scope="col">Rank</th>
                      <th scope="col">Role</th>
                      <th scope="col">Scope</th>
                      <th scope="col">Capabilities</th>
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
                        <td class="body-text">${esc(r.capabilities)}</td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </details>`
        : ''
    }

    <section class="section">
      <div class="section-head-row">
        <h2 class="section-heading">Official Student Registry (${students.length})</h2>
        <div class="filter-row-group">
          <input id="student-search" class="input search-input" type="search" aria-label="Search student registry" placeholder="Search roll no or name" />
          ${students.length ? `<button type="button" class="btn" id="export-students-csv">Export CSV</button>` : ''}
        </div>
      </div>
      <div class="table-wrap" id="student-table-wrap">
        ${
          students.length
            ? `<table class="tt">
                <caption class="sr-only">Official student registry</caption>
                <thead>
                  <tr>
                    <th scope="col">Roll No</th>
                    <th scope="col">Name</th>
                    <th scope="col">Branch</th>
                    <th scope="col">Section</th>
                    <th scope="col">Status</th>
                    ${canManageRoster ? '<th scope="col"><span class="sr-only">Actions</span></th>' : ''}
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
                      ${canManageRoster ? `<td><button type="button" class="btn-ghost-danger" data-del-student="${esc(s.roll_number)}" aria-label="Hold 1 second to remove student ${esc(s.roll_number)}">Hold to remove</button></td>` : ''}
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
                <caption class="sr-only">Authorized staff positions</caption>
                <thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Section</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  ${allowlist
                    .map(
                      (a) => `
                    <tr>
                      <td>${esc(a.email)}</td>
                      <td><strong>${esc(ROLE_LABELS[a.role] || a.role)}</strong></td>
                      <td class="mono">${a.section_id ? sectionShort(a.section_id) : 'All'}</td>
                      <td>${a.claimed_at ? '<span class="tag tag-ok">Active</span>' : '<span class="tag tag-warn">Pending</span>'}</td>
                      <td><button type="button" class="btn-ghost-danger" data-del-allow="${esc(a.email)}" aria-label="Hold 1 second to remove ${esc(a.email)}">Hold to remove</button></td>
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
            <div class="section-head-row">
              <h2 class="section-heading">Recent Audit Log (${auditLogs.length})</h2>
              <input id="audit-search" class="input search-input" type="search" aria-label="Search audit log" placeholder="Filter audit log" />
            </div>
            <div class="table-wrap" id="audit-table-wrap">
              ${
                auditLogs.length
                  ? `<table class="tt">
                      <caption class="sr-only">Recent audit log</caption>
                      <thead><tr><th scope="col">Date</th><th scope="col">Actor</th><th scope="col">Action</th><th scope="col">Target</th><th scope="col">Detail</th></tr></thead>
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

  document.getElementById('export-students-csv')?.addEventListener('click', () => downloadStudentsCsv(students));

  document.getElementById('student-search')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    appEl.querySelectorAll('#student-table-wrap tbody tr').forEach((tr) => {
      tr.hidden = Boolean(q && !tr.textContent.toLowerCase().includes(q));
    });
  });

  document.getElementById('audit-search')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    appEl.querySelectorAll('#audit-table-wrap tbody tr').forEach((tr) => {
      tr.hidden = Boolean(q && !tr.textContent.toLowerCase().includes(q));
    });
  });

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

  document.getElementById('allowlist-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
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

  document.getElementById('bulk-allow-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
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

  document.getElementById('subject-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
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

function renderTab(focusHeading = false) {
  cancelAllHoldTimers();
  const titles = {
    overview: 'Home',
    materials: 'Materials',
    announcements: 'Announcements',
    assignments: 'Assignments',
    timetable: 'Timetable',
    pages: 'Handbook',
    admin: 'Admin',
  };
  if (currentTab === 'materials') renderMaterials();
  else if (currentTab === 'announcements') renderAnnouncements();
  else if (currentTab === 'assignments') renderAssignments();
  else if (currentTab === 'timetable') renderTimetable();
  else if (currentTab === 'pages') renderPages();
  else if (currentTab === 'admin') renderAdmin();
  else {
    currentTab = 'overview';
    renderOverview();
  }
  document.title = `${titles[currentTab] || 'Home'} — ClassHub`;
  if (focusHeading) {
    window.scrollTo({ top: 0, behavior: 'auto' });
    const h = appEl.querySelector('.page-title');
    if (h) {
      h.setAttribute('tabindex', '-1');
      h.focus({ preventScroll: true });
    }
  }
}

document.querySelectorAll('.nav-link[data-tab]').forEach((btn) =>
  btn.addEventListener('click', () => {
    currentTab = btn.dataset.tab;
    location.hash = currentTab;
    renderChrome();
    renderTab(true);
  })
);

signoutBtn.addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    stopLiveSync();
    cancelAllHoldTimers();
    state = null;
    materialSubjectFilter = 'all';
    timetableSectionFilter = null;
    location.hash = 'login';
    renderAuthGate('login');
  } catch (err) {
    showToast(err.message, true);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAllHoldTimers();
    return;
  }
  if (state && !isUserEditing()) {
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
  const recovery = parseRecoveryHash();
  if (recovery) {
    stopLiveSync();
    authRecoveryToken = recovery;
    history.replaceState(null, '', '#reset-password');
    renderAuthGate('recovery');
    return;
  }
  if (!state) return;
  currentTab = (location.hash || '#overview').slice(1);
  renderChrome();
  renderTab(true);
});

refresh().catch((err) => {
  appEl.innerHTML = `
    <div class="panel empty">
      <p class="boot-error-msg">Failed to load ClassHub: ${esc(err.message)}</p>
      <button type="button" id="boot-retry-btn" class="btn btn-primary">Retry</button>
    </div>
  `;
  document.getElementById('boot-retry-btn')?.addEventListener('click', () => location.reload());
});

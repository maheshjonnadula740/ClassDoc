# ClassHub — Researched Master Completion Plan

**Live Site:** https://classhub.surya18.workers.dev  
**Stack:** Cloudflare Workers (Static Assets + API) · TiDB Cloud Starter (`classhub-dev`) · Supabase Auth (`@vvitu.ac.in`) & Storage (`materials`, `submissions`, `section-branding`)

---

## 1. Competitive Research — What to Borrow & What to Avoid

| Platform | Best Pattern to Borrow | Trap to Avoid |
|---|---|---|
| **Google Classroom** | Frictionless onboarding, unified **"To-Do / Upcoming"** list, zero-clutter monochrome feel, instant announcements stream. | Flat unorganized list that breaks down as subjects and units grow. |
| **Canvas LMS** | **Module-based** organization (Unit 1, Unit 2…), **SpeedGrader-style** split-screen inline grading (view submission + marks + feedback without page reloads), clear **Submitted / Graded** status receipts. | Deep nested menus, overwhelming density, steep faculty setup curve. |
| **Legacy College ERPs** | *(Nothing UX-wise)* — keep timetable, notices, materials, and assignments in **one login, one portal**. | Fragmented LMS/ERP logins, 5–7 clicks to find a PDF, hostile mobile tables, cryptic error codes. |

**Design Mandate (from `STYLESEED.md`):** Combine Google Classroom's **calm simplicity** with Canvas's **structured modules & fast grading** — zero clutter, mobile-first cards, plain-English errors, and **≤2 clicks** to any common action.

---

## 2. Core UX Pillars

1. **One Unified Home (`Overview`):** Every user lands on `Overview` tailored to their real role & section — today's classes, next deadlines with live status badges, and recent announcements.
2. **Clear Receipts & Feedback Loops:** Submitting an assignment immediately displays a timestamped receipt (`Submitted · 30 Dec, 10:14 AM` → `Graded · 18 / 20`).
3. **Zero Click Fatigue (`⌘K` Search):** Instant predictive search across subjects, materials, assignments, notices, and CMS pages.
4. **Role-Scoped, Self-Service Admin:** Rank chain (`Student 10 < CR 20 < Faculty 30 < HOD 35 < Principal 38 < Main Admin 40`) with `role_allowlist` auto-binding and zero self-promotion.
5. **Mobile-First:** Two-row mobile header, horizontally scrollable tables / card rows, and direct PDF/image uploads from phones.

---

## 3. Five-Phase Completion Roadmap

### Phase 1 — Complete Live Worker CRUD Parity *(Next Up)*
Move the remaining routes into `prototype/worker.mjs` so **every tab works 100% live on Cloudflare + TiDB**:
- `POST / DELETE /api/materials` (with subject-ownership check + `http/https` URL validation)
- `POST /api/assignments` (with per-section target selection + due date validation)
- `POST /api/assignments/:id/submit` (student receipt + timestamped resubmission before deadline)
- `POST /api/submissions/:id/grade` (SpeedGrader-style inline marks + full-width feedback)
- `DELETE /api/timetable/:id` & `DELETE /api/subjects/:id`
- **Done when:** A student, faculty member, and `main_admin` can run an entire assignment lifecycle live on `classhub.surya18.workers.dev`.

### Phase 2 — Real File Uploads (Supabase Storage)
- Wire file pickers on **Materials** (`materials` public bucket, 25 MB, PDF/PPTX/DOCX/images) and **Assignments** (`submissions` private bucket, 20 MB, `<uid>/` prefix).
- Show clean upload progress, file-size error messages in plain English, and one-click download/preview links.
- **Done when:** Faculty can upload a real PDF slide deck and a student can attach a submission file with private access verified.

### Phase 3 — Canvas-Inspired Structure & SpeedGrader
- **Unit/Module grouping** inside **Materials** (e.g., `Unit 1`, `Unit 2`, `Lab Manuals`) instead of a flat list.
- **SpeedGrader panel** on **Assignments**: click a student submission → side-by-side answer/file preview + marks + feedback + **`Next student →`** button.
- **Global Search (`⌘K` / search bar)** filtering materials, announcements, assignments, and CMS pages client-side in <10 ms.
- **Submission status filter** (`All`, `Pending`, `Submitted`, `Graded`) and **late-submission badge**.
- **Done when:** Finding any lecture PDF or grading 30 submissions takes seconds with zero page reloads.

### Phase 4 — Institutional Hierarchy & Audit Trail
- Add **`audit_logs`** table in TiDB recording every role promotion, revocation, deletion, and grade edit (`actor_email`, `action`, `target`, `created_at`).
- Add **Role Allowlist management table** (view pending vs. claimed pre-approvals + **Revoke** button) inside `Pages → System & admin tools`.
- Add **bulk CSV import** for the ~240-student `@vvitu.ac.in` roll-number → section roster.
- **Done when:** HOD / Principal / Main Admin can see exactly who holds every position and trace every administrative change.

### Phase 5 — Launch Hardening & Polish (Ready for 240 Students)
- Re-enable Supabase **Confirm email** toggle (so `@vvitu.ac.in` inbox ownership is proven).
- Rotate the TiDB API Private Key and DB password (`wrangler secret put DATABASE_URL`).
- Add basic **rate limiting** (Cloudflare WAF free rule on `/api/auth/*`).
- Add **mobile card layout** for Timetable on narrow phones (`≤720px`) and **empty-state quick CTAs** (e.g. `"No subjects yet — add one in System & admin tools"`).
- Optional **v2:** Expo Android app + push/email deadline reminders (Resend / Expo Push) + custom domain.

---

## 4. Suggested Immediate Next Action

Start **Phase 1** right now: add the remaining `materials`, `assignments`, `submit`, and `grade` routes to [prototype/worker.mjs](file:///Users/jayasurya/Downloads/ClassDoc/prototype/worker.mjs) and redeploy **`https://classhub.surya18.workers.dev`**.

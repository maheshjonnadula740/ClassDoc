# ClassHub — Position Verification & Completion Plan

## 1. Final Rank Hierarchy

| Rank | Role | Scope | Can Pre-Approve / Promote |
|---|---|---|---|
| **10** | `student` | Own section | None (read & submit only) |
| **20** | `cr_admin` | Own section | None (manages own-section notices & CMS drafts) |
| **30** | `faculty` | All sections (owned subjects) | `cr_admin` (20) |
| **35** | `hod` | Department (all sections) | `cr_admin` (20), `faculty` (30) |
| **38** | `principal` | Institution-wide | `cr_admin` (20), `faculty` (30), `hod` (35) |
| **40** | `main_admin` | Global bootstrap owner | All lower ranks (`10–38`) |

**Golden invariant:** No user can ever self-promote or grant a rank `>=` their own (`rank(actor) > rank(target_role)`).

---

## 2. How Position Proof Works (3 Layers)

1. **Identity proof (Supabase Auth):** Every user must verify ownership of an `@vvitu.ac.in` email. *(Re-enable "Confirm email" in Supabase Dashboard before public launch.)*
2. **Automatic role binding (`role_allowlist` in TiDB):**
   - Higher-ranked admins pre-approve `email -> (role, section_id)`.
   - On first login, `resolveUser()` checks `role_allowlist` and automatically assigns that exact rank & section (marking `claimed_at`).
   - If the email is already registered, `POST /api/admin/allowlist` promotes their `users` row immediately.
3. **Default-deny:** Any unlisted `@vvitu.ac.in` email strictly starts as **`student` (Rank 10)**.

---

## 3. Completion Roadmap

- [x] **Step 1 — Ranks & DB (`role_allowlist`):** Extend `users.role` enum (`hod`, `principal`), create `role_allowlist` in TiDB (`classhub-dev`).
- [x] **Step 2 — Worker API & UI:** `GET/POST/DELETE /api/admin/allowlist` gated by `outranks()`, automatic binding on login, and admin form in `Pages → System & admin tools`.
- [ ] **Step 3 — Complete Worker CRUD parity:** Add `POST /api/materials`, `POST /api/assignments`, `POST /api/assignments/:id/submit`, and `POST /api/submissions/:id/grade` to `worker.mjs` (currently in `server.mjs`).
- [ ] **Step 4 — Audit log:** Record every role promotion/revocation in a tiny `audit_logs` table (`actor_id`, `target_email`, `old_role`, `new_role`, `created_at`).
- [ ] **Step 5 — Launch hardening:**
  - Re-enable Supabase **Confirm email** toggle.
  - Rotate the TiDB API Private Key and DB password (`wrangler secret put DATABASE_URL`).
  - Add official 240-student roll-number allowlist CSV import.

# ClassHub — Minimal Working Prototype

A small, dependency-free prototype built so the entire system can be read and understood in under 10 minutes.

## Run it

```bash
node prototype/server.mjs
```

Open http://127.0.0.1:3030

Requires Node.js with built-in `node:sqlite` (zero `npm install`, zero Docker).

## Structure (5 small files)

- `db.mjs` — Lean 8-table SQLite schema (`sections`, `users`, `subjects`, `announcements`, `materials`, `assignments`, `submissions`, `timetable_entries` + 3 target join tables) and seed data.
- `auth.mjs` — Demo session cookie and plain, readable permission functions (`canPostAnnouncement`, `canManageMaterial`, `canGradeAssignment`).
- `server.mjs` — Tiny Node HTTP router serving `/api/*` JSON endpoints and static files from `public/`.
- `public/index.html` — Semantic HTML shell.
- `public/style.css` — Clean, minimal paper-and-ink stylesheet (no framework bloat).
- `public/app.js` — Vanilla ES module rendering the 5 views (`Overview`, `Materials`, `Announcements`, `Assignments`, `Timetable`).

## Scaling to multiple databases later

Because every query is isolated in `db.mjs` and every permission check is isolated in `auth.mjs`, you can swap each responsibility independently when you outgrow SQLite:

| Responsibility | Prototype | Production later |
|---|---|---|
| Core relational data | SQLite (`db.mjs`) | PostgreSQL (Supabase / Neon) |
| Rate limiting & caching | None | Upstash Redis / Cloudflare KV |
| Uploaded PDFs / slides | External URL strings | Cloudflare R2 / S3 |
| Notification fan-out | None | Upstash QStash / Cloudflare Queues |

# ClassHub — Project Context & Current Intent

## 1. Project Purpose

**ClassHub** is a multi-section academic management platform (Web + Android) built as a `pnpm` monorepo:

- `apps/web` (`@classhub/web`) — Next.js 16 App Router + Tailwind CSS web application
- `apps/mobile` (`@classhub/mobile`) — Expo SDK 58 + Expo Router Android application
- `packages/config` (`@classhub/config`) — Shared TypeScript, ESLint, and Prettier configuration
- `packages/types` (`@classhub/types`) — Shared TypeScript types
- `packages/shared` (`@classhub/shared`) — Shared domain rules and Zod schemas
- `packages/api` (`@classhub/api`) — Shared typed API helpers

### Core Capabilities & Roles

- **Main Admin:** Global academic setup (terms, departments, sections), faculty provisioning, CR Admin role assignment, roll-number roster management, and timetable approval/publishing.
- **CR Admin:** Section-scoped administration (section branding, announcements, and timetable drafts).
- **Faculty:** Subject-section scoped curriculum, modules, materials, assignments, answer keys, and submission grading.
- **Students:** Section-scoped curriculum/materials/announcements, assignment submissions (online and/or file uploads), personal timetables, and notifications.

All section isolation, role permissions, and ownership rules are enforced on the backend—subdomains select section context without granting access.

---

## 2. Current Implementation Status

- **Phase 0:** Monorepo foundation (`apps/web`, `apps/mobile`, shared packages).
- **Phase 1A–1E:** Full PostgreSQL/Supabase schema (46 application tables), RLS policies, helper functions, triggers, audit logging, and pgTAP test suite (`supabase/migrations/`, `supabase/tests/`).
- **Phase 2A–2C:** Auth & provisioning RPCs, Next.js API routes, reconciliation worker, and role-gated web shells (`/admin`, `/faculty`, `/student`).
- **Phase 3A & 3B-1:** Shared domain/API layer (`@classhub/shared`, `@classhub/api`), private storage helpers, notification outbox worker, and web UI for curriculum, materials, announcements, and section branding.

---

## 3. What We Are Trying to Do Right Now

We are executing a **hybrid database migration** on branch `feat/tidb-cloud-migration`:

- **Target architecture:** Move all 46 application tables and transactional logic to **TiDB Cloud Serverless** (MySQL-compatible), while keeping **hosted Supabase dev** strictly for **Auth** and **Storage** (eliminating the local Docker requirement).
- **Completed so far (Steps 1–2):**
  - Created baseline `main` branch and safety branch `feat/tidb-cloud-migration`.
  - Created a local PostgreSQL backup (`backups/supabase_pre_tidb_backup.sql`, gitignored).
  - Updated `.env.example` with TiDB Cloud Serverless and hosted Supabase Auth/Storage variables.
  - Authored `db/tidb/001_schema.sql` (46 application tables + `auth_user_locks` and `system_locks` explicit lock tables) and `db/tidb/002_roles_and_grants.sql` (least-privilege `classhub_migrator` and `classhub_app` grants).
  - Authored `scripts/verify-tidb-counts.mjs` to verify row counts across all 46 tables after migration.
- **Next:** Populate `.env.local` with TiDB Cloud Serverless and hosted Supabase dev credentials, install `mysql2`, apply the TiDB schema/grants, port the data-access layer and Edge workers to TiDB, and validate end-to-end.

---

## 4. Safety & Rollback

- `supabase/migrations/` is preserved untouched on both `main` and `feat/tidb-cloud-migration`.
- `main` holds the clean pre-TiDB baseline (`chore: pre-TiDB baseline (Phases 0-3B-1)`).
- Secrets (`.env.local`) and database dumps (`backups/`) are excluded via `.gitignore`.

# ClassHub — Phase 2B Auth & Provisioning API Reference

Phase 2B splits interactive authentication/provisioning into **Next.js App Router Route Handlers** (`apps/web/app/api/...`) and scheduled background reconciliation into a **Supabase Edge Function** (`supabase/functions/auth-reconciliation-worker/index.ts`).

---

## Required Environment Variables

| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public / Web | Local or deployed Supabase API URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public / Web | Supabase anon key for browser & SSR cookie clients |
| `SUPABASE_URL` | Server-only | Supabase API URL for server admin & Edge Functions |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | Service-role credential (never exposed to browser/mobile) |
| `CLASSHUB_ROLL_HMAC_SECRET` | Server-only | Secret used by `computeRollHmac()` for `v1:<sha256>` audit digests |
| `CLASSHUB_WORKER_SECRET` | Server-only | Shared secret header (`x-worker-secret`) for the reconciliation worker |

---

## Next.js Route Handlers (`apps/web/app/api/...`)

### 1. `POST /api/auth/claim-roll`
- **Auth:** Unauthenticated for `registration_code`; requires verified `email_otp` session (`Authorization: Bearer <jwt>` or SSR cookie) for `email_otp`.
- **Request (`claimRollSchema`):**
  - `roll_number`, `academic_term_id` (UUID), `display_name`, `verification_method` (`'registration_code' | 'email_otp'`)
  - When `registration_code`: also requires `registration_code`, `email`, `password` (min 12 chars).
- **Responses:**
  - `201`: `{ student_id, section_id, academic_term_id }`
  - `400`: `{ error: "Unable to claim roll number with the provided details." }` (generic non-enumerating error)
  - `401`: `{ error }` when `email_otp` lacks a valid session
  - `429`: `{ error }` with `Retry-After` header when IP or roll-number rate limit is exceeded

### 2. `POST /api/admin/faculty/provision`
- **Auth:** Requires active `main_admin` session (`Bearer` JWT or SSR cookie).
- **Request (`provisionFacultySchema`):** `{ email, display_name, employee_code, invite_ttl_hours (default 72), initial_status ('pending' | 'active', default 'pending') }`
- **Responses:**
  - `201`: `{ faculty_profile_id, user_id, status }`
  - `401` / `403` / `409` (duplicate account or employee code) / `400`

### 3. `POST /api/auth/faculty/accept-invite`
- **Auth:** Requires confirmed Auth user session (`Bearer` JWT or SSR cookie).
- **Request:** Empty body.
- **Responses:**
  - `200`: `{ faculty_profile_id }`
  - `401` / `403` (unconfirmed, expired, or non-pending) / `404`

### 4. `POST /api/admin/cr/assign`
- **Auth:** Requires active `main_admin` session (`Bearer` JWT or SSR cookie).
- **Request (`assignCrSchema`):** `{ target_user_id, section_id }`
- **Responses:**
  - `201`: `{ role_id }`
  - `401` / `403` (non-admin or student not actively enrolled in `section_id`) / `409` (section already has a CR Admin)

---

## Supabase Edge Function (`auth-reconciliation-worker`)

- Configured in `supabase/config.jsonc` with `"verify_jwt": false` so it can authenticate via constant-time `x-worker-secret` (`CLASSHUB_WORKER_SECRET`) or `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>`.
- **Response (`200`):** `{ discovered, processed, completed, failed, rate_limits_cleaned }`

---

## Windows Sandbox Build Note

Inside the Windows sandbox, `next build` with Turbopack fails with `connect EACCES 127.0.0.1` when spawning PostCSS worker sockets. Run `corepack pnpm --filter @classhub/web exec next build --webpack` for local production build verification.

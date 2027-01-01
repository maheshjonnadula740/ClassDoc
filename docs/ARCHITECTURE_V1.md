# ClassHub v1 — Agreed Architecture Blueprint

**College email domain:** `@vvitu.ac.in` (e.g. `2025DAMBT10740@vvitu.ac.in`)  
**Roll number extraction:** Local part before `@` (uppercased), e.g. `2025DAMBT10740`.

## Locked Decisions

| Layer | Choice | Notes |
|---|---|---|
| **Database** | TiDB Cloud Starter (MySQL-compatible) | 5 GiB free row storage, \$0 hard cap, TLS required (`prototype/cloud/schema.tidb.sql`, `db-tidb.mjs`) |
| **Auth** | Supabase Auth (`classhub` — `hjzznwahrasmcswtrejs`) | Email/password + OAuth restricted to `@vvitu.ac.in` |
| **Authorization** | API-layer Rank Hierarchy (`10 < 20 < 30 < 40`) | `prototype/rbac.mjs` (`can(user, action, resource)`) — single source of truth since TiDB has no Postgres RLS |
| **Storage & CDN** | Supabase Storage (free tier, no card) | `materials` (public, 25 MB) + `submissions` (private, 20 MB); R2 optional later |
| **Web App** | Next.js (`apps/web`) | Minimal paper-and-ink UI following `prototype/STYLESEED.md` |
| **Routing** | Single domain first | Section resolved from DB after login (`a/b/c` subdomains optional later) |
| **CMS & Rate Limits** | Built-in `cms_pages` + Cloudflare rate limit | Add Upstash Redis & QStash/Resend notifications in v2 |

## Next Execution Steps

1. Confirm creating a new Supabase project (`classhub` in `ap-south-1`, leaving existing projects untouched).
2. Apply the lean 11-table schema + `@vvitu.ac.in` signup restriction trigger.
3. Use Supabase Storage (`materials` + `submissions` buckets) for file uploads; optionally switch to Cloudflare R2 later if egress grows.
4. Port the clean `STYLESEED.md` UI from `prototype/public/` into `apps/web`.

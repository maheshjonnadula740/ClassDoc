# ClassHub --- Phase 1E Continuation Handoff

**Handoff date:** 2026-12-28\
**Status:** Phase 1E is pending independent source review and is not
approved.

## 1. Workflow and guardrails

-   Antigravity implements; the user shares reports and exact source
    files.
-   ChatGPT independently reviews actual source, not just reports.
-   Findings are discussed before approval.
-   The user explicitly approves each next milestone.
-   No hosted Supabase operations without explicit user permission.
-   Phase 2 must not begin before Phase 1E review and explicit approval.
-   Passing tests do not constitute approval.
-   Never claim tests were run unless actually run.

## 2. Milestone status

-   Phase 0: complete
-   Phase 1A: complete
-   Phase 1B: complete
-   Phase 1C: complete
-   Phase 1D: complete and approved
-   Phase 1E: implementation/local validation reported complete;
    independent review pending
-   Phase 2: not started; on hold

## 3. Latest Antigravity report (not independently verified)

Antigravity identifies these final source-of-truth files:

1.  `20261228000300_phase1e_timetables_notifications_storage.sql`
2.  `0007_phase1e_timetables_notifications_storage.sql` (`plan(91)`)
3.  `verify_outbox_lock_race.mjs`

### Reported lease-expiry fixes

The report says `renew_notification_outbox_lease()`,
`complete_notification_outbox_job()`, and
`fail_notification_outbox_job()` each: - acquire the row using
`SELECT ... FOR UPDATE`; - validate processing status, claim token, and
lease expiry using `clock_timestamp()`; - include
`locked_until >= clock_timestamp()` in the final `UPDATE` predicate;
and - return `FOUND` immediately after the update.

It also says `enforce_outbox_before_update()` returns `NULL` to skip
stale worker updates when the lease expires between predicate evaluation
and trigger execution. The scheduler's expired dead-letter path is
reportedly preserved only for jobs at or beyond maximum attempts.

The report says deterministic stall-trigger pgTAP tests cover renew,
complete, and fail, asserting `false` and unchanged status, attempts,
claim token, and `locked_until`.

The race script reportedly uses four separate local `psql` connections
and `pg_stat_activity` lock-wait checks. After leases expire during lock
waits, all three worker operations reportedly return `f`, and all three
rows remain unchanged.

### Reported local validation

  -----------------------------------------------------------------------------
  Command                                  Reported result
  ---------------------------------------- ------------------------------------
  `corepack pnpm exec supabase db reset`   Exit 0; all 8 migrations applied

  `corepack pnpm exec supabase test db`    Exit 0;
                                           `Files=7, Tests=348, Result: PASS`

  Phase 1E pgTAP file                      91 assertions, matching `plan(91)`

  `node .../verify_outbox_lock_race.mjs`   Exit 0; complete, fail, renew
                                           returned `f`; all 3 rows unchanged
  -----------------------------------------------------------------------------

Antigravity states that tests ran only against the local stack
(`127.0.0.1:54321` / `127.0.0.1:54322`), no hosted Supabase operations
occurred, Phase 1A--1D were unchanged, and Phase 2 was not started.

## 4. Files actually available in this conversation

Only these earlier uploads are currently attached:

-   `20261228000300_phase1e_timetables_notifications_storage(5).sql` ---
    `turn3file0`
-   `0007_phase1e_timetables_notifications_storage(6).sql` ---
    `turn3file1`

The exact final `verify_outbox_lock_race.mjs` is not attached.

**Source/report discrepancy:** The currently attached SQL files do not
contain all the latest reported corrections: - The uploaded migration
still raises `P0001` for an expired processing-to-processing update with
an unchanged/null claim token; it does not show the reported
`RETURN NULL` correction. - The uploaded migration does not show the
reported general expiry rejection for expired processing-to-sent/failed
worker transitions in the relevant trigger branch. - The uploaded pgTAP
stall test exercises renewal, not the reported deterministic coverage
for completion and failure; it expects `P0001`, not `false`. - The
multi-connection race script is missing.

Previously inspected locations: - Migration: approximately lines
980--1058 (`turn3file0`) - pgTAP: approximately lines 650--714
(`turn3file1`)

A report or filename is not a substitute for the exact source used in
the successful validation run.

## 5. Required next action

Ask Antigravity to attach the exact final versions of all three files:

1.  `20261228000300_phase1e_timetables_notifications_storage.sql`
2.  `0007_phase1e_timetables_notifications_storage.sql`
3.  `verify_outbox_lock_race.mjs`

They must be the exact versions used for the reported local database
reset, pgTAP run, and concurrency test.

## 6. Independent review checklist

### Outbox lease behavior

-   All three worker RPCs lock the row before validating the lease.
-   Lease validity is checked with `clock_timestamp()` after lock
    acquisition.
-   The final update predicate includes lease validity.
-   `FOUND` is checked immediately after the update.
-   Trigger-level `RETURN NULL` correctly skips stale renew, complete,
    and fail updates, yielding `false` without mutating row state.
-   Expired workers cannot use the scheduler dead-letter path.
-   Scheduler dead-lettering remains limited to expired jobs at maximum
    attempts.
-   Legitimate reclaim rotates the claim token and increments attempts
    exactly once.
-   Old claim tokens cannot mutate reclaimed jobs.
-   Jobs at maximum attempts cannot be reclaimed as ordinary work.

### Tests

-   Deterministic stall tests cover renew, complete, and fail.
-   Each stale operation returns `false`.
-   Each test checks status, attempts, claim token, and `locked_until`
    remain unchanged.
-   Active-lease success paths work.
-   Reclaim, token rotation, old-token rejection, max-attempt, and
    dead-letter behavior are covered.
-   The pgTAP plan matches the assertion count.

### Multi-connection race script

-   Uses genuinely separate database connections.
-   Coordinates lock-holder and worker connections deterministically.
-   Confirms lock waits through `pg_stat_activity`, not elapsed sleeps
    alone.
-   Verifies leases expire while workers are blocked.
-   Checks all three RPC results and row state afterward.
-   Uses bounded timeouts and reliable cleanup on success and failure.

### Full migration/security review

Inspect the entire Phase 1E migration: - timetable workflows and version
synchronization; - internal sync-token table, RLS, grants, and
token-consuming functions; - notification tables and outbox functions; -
device-token and notification-preference access; - storage buckets and
policies; - `SECURITY DEFINER` ownership and `search_path`; -
grants/revokes, including service-role-only RPC execution; -
constraints, indexes, triggers, and reset behavior.

## 7. Approval boundary

Do not approve Phase 1E solely because reported commands passed.
Approval requires the exact final three files, independent review,
resolution of findings, and the user's explicit approval.

Until then: - Phase 1E remains pending. - Phase 2 remains unstarted and
on hold. - No hosted Supabase operations, deployment, or production
changes are authorized.

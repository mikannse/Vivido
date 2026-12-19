---
title: '启动不干重活：完整性与孤儿清理挪到空闲'
type: feature
ticket: 3
created: '2026-12-19'
status: in-progress
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - src/services/database.ts
  - App.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-12, E03-REQ-13, E03-REQ-14, E03-REQ-15, E03-REQ-16, INV-5, INV-6, OKR-3

**Problem:** `initDatabase()` ends with `runIntegrityCheck()`, running `PRAGMA integrity_check` and four orphan `DELETE`s on every cold start before the app can render; these are maintenance work that does not need to block startup.

**Approach:** Remove the maintenance call from `initDatabase` and schedule the same integrity + orphan cleanup once after the database is ready and the app has rendered, from an idle callback (`InteractionManager.runAfterInteractions` or equivalent), without blocking interaction. Keep startup schema creation/migration and retry behavior intact.

## Boundaries & Constraints

**Always:** INV-6 — typecheck and tests pass. Keep startup `CREATE TABLE`/`ensure*` migrations and schema-version checks. Keep the same integrity + orphan SQL semantics: `PRAGMA integrity_check`, orphan draft cleanup, orphan media cleanup, both orphan diary_tags cleanups; log a non-ok integrity result. `ensureDraftTable`'s one-time old-FK-migration DELETE is exempt and must stay inside init. Schedule maintenance only after DB is ready AND a render has completed; run once per cold start, no repeating timer. DB init failure/retry behavior remains (E04 owns the startup UI; keep a clean isReady signal/hook it can reuse). Any retry that makes DB ready for the first time may still schedule the one maintenance run.

**Never:** Do not change the database schema or add tables. Do not perform maintainance during initDatabase. Do not add periodic/background timers or intervals. Do not move integrity/cleanup to write paths. Do not implement E04's skeleton/font changes in this story (only add the idle hook/call needed here).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-12 | cold start SQL | fresh existing-schema DB, `initDatabase()` | SQL contains no `PRAGMA integrity_check` | — |
| E03-REQ-13 | cold start SQL | same | no `runIntegrityCheck` orphan DELETE during startup; `ensureDraftTable` legacy migration DELETE exempt | — |
| E03-REQ-14 | idle after render | DB ready, app rendered, interactions idle | maintenance runs once without blocking UI | maintenance errors logged, app unaffected |
| E03-REQ-15 | orphans exist | orphan draft, media, diary_tags (both parent kinds) | idle maintenance deletes all of them | — |
| E03-REQ-16 | integrity non-ok | `PRAGMA integrity_check` returns non-`ok` | check still runs and logs non-ok result (`console.error`) | the other cleanup deletes still run |
| no double-run | repeated ready/re-render | isReady stays true / re-renders | maintenance callback runs at most once per app mount | — |
| INV-5 | measurement | before → after same harness | warm-start SQL 14 → 9 (1 integrity + 4 deletes moved out); integrity/cleanup still observable on idle; record | — |
| INV-6 | checks | done | typecheck + full tests pass | — |
| OKR-3 | outcome | start path shorter, maintenance still effective after idle | startup count reduction; all old cleanup effects preserved | — |

</frozen-after-approval>

## Code Map

- `src/services/database.ts` — `runIntegrityCheck` (~103-132) holds the PRAGMA + 4 DELETEs and console.error; `initDatabase` (~134-165) calls it at the end (line 164). Remove that call. Export a maintenance entry point (e.g. `runDatabaseMaintenance()`) that invokes the same check exactly once when idle; keep the function behavior for tests. Do not touch `ensureDraftTable`'s migration DELETE.
- `App.tsx` — currently calls `initDatabase()` in mount effect and sets `isReady` (and has `retryInit`). Add a small hook/call that, once `isReady` is true and after a render, schedules `runDatabaseMaintenance()` via `InteractionManager.runAfterInteractions`. It must be safe on retry/unmount and only one maintenance per cold start. E04 will later replace the startup gating but must keep this hook/call; keep it isolated (e.g. `src/hooks/useIdleDatabaseMaintenance.ts`).
- `src/hooks/` — new `useIdleDatabaseMaintenance` (name flexible) to make scheduling testable; mock `InteractionManager.runAfterInteractions` in tests. Alternatively a small scheduler helper.
- Tests — new `tests/database-maintenance.test.ts` (real-SQL `node:sqlite` harness as in evidence) + optional scheduler test. Use `PRAGMA foreign_keys=OFF` on the raw test handle to insert orphans unless the harness already permits it. Verify SQL, cleanup rows, non-ok log via `console.error` spy, and scheduling once via mocked `InteractionManager`.

## Tasks & Acceptance

**Execution:**
- [ ] `src/services/database.ts` — delete the `runIntegrityCheck()` call from `initDatabase`; export an idempotent/single-run maintenance entry point that runs the existing integrity check + four orphan deletes and keeps the non-ok log. Keep the legacy draft migration DELETE inside ensureDraftTable.
- [ ] `src/hooks/useIdleDatabaseMaintenance.ts` (new) + `App.tsx` — after `isReady` and a completed render, schedule maintenance via `InteractionManager.runAfterInteractions` (once per app mount; cancel on unmount; don't reschedule on re-renders). E04 must keep this hook alive after restructuring startup.
- [ ] `tests/database-maintenance.test.ts` + scheduler test — real-SQL checks that init contains no integrity/orphan deletes, maintenance SQL runs and removes orphan draft/media/diary_tags (both directions), non-ok integrity is logged while cleanup still runs, and scheduling fires exactly once after ready+render/idle.
- [ ] Re-measure startup SQL vs baseline (warm 14 → expected 9) and record before/after in Implementation Notes.

**Acceptance Criteria:**
- E03-REQ-12..16: all matrix rows pass by tests; startup path has no `PRAGMA integrity_check` or the four cleanup DELETEs; idle maintenance still performs them and is effective.
- OKR-3 / INV-5: warm startup SQL ops 14 → 9 in the same harness; record the count and idle coverage.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- Scheduling order: `initDatabase` resolves → App sets ready → a render commits → `useEffect` observes ready → `InteractionManager.runAfterInteractions(() => runDatabaseMaintenance())`. Use a ref to guarantee one schedule per app mount, and a cancelled flag for cleanup.
- `runDatabaseMaintenance` can simply be the existing `runIntegrityCheck` exported/renamed, guarded with an in-flight/once flag inside database.ts so concurrent accidental calls don't duplicate. It should return without throwing to the scheduler (the existing try/catch logs). If db is null, no-op.
- Don't swallow the non-ok log: keep `console.error('[DB Integrity] Database corruption detected:', result)` so tests can spy.
- Baseline: warm existing DB startup = 14 SQL ops incl. 1 `PRAGMA integrity_check` + 4 orphan DELETEs; after move = 9 ops in startup, with the 5 maintenance ops observed only after idle. (First-open count similarly drops 15 → 10.)

## Verification

**Commands:**
- `npx jest tests/database-maintenance.test.ts --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Cold-start SQL log: no `PRAGMA integrity_check` / orphan DELETEs. After Home is visible and idle, log shows them once. Injecting orphans then idling removes them; a non-ok integrity result logs an error.

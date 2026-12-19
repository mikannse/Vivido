---
title: '首页翻页查询瘦身：不再统计总数，媒体只取前十条'
type: feature
ticket: 2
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
  - src/screens/HomeScreen.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-09, E03-REQ-10, E03-REQ-11, INV-5, INV-6, OKR-3

**Problem:** Each Home page runs a `COUNT(*)` nobody reads, then a `ROW_NUMBER()` query that returns every media row for the page's diaries and discards everything past the first 10 in JS. With 20 diaries × 12 media, the DB returns 240 rows for 200 shown.

**Approach:** Remove the `COUNT(*)` (and the unused `total`), and cap media in SQL by filtering the ranked rows to the requested per-diary limit before returning (and ordering them deterministically); keep the diary shape, tags, and media ordering exactly.

## Boundaries & Constraints

**Always:** INV-6 — typecheck and tests pass. Keep `PAGE_SIZE = 20` and Home's `hasMore = page has 20 rows` pagination semantics. Keep `getDiariesPaginated` returning each diary with its tags and media ordered by `position ASC, rowid ASC`, capped at 10 rows per diary. Preserve function arguments `(limit, offset, mediaLimitPerDiary=10)` and keep the result shape compatible with the Home caller (`{ diaries: DiaryEntry[] }`; `total` removed is allowed). Return no media rows from the DB beyond the per-diary limit (must be enforced in SQL, not filtered only in JS). Make the per-diary cap never exceed 10.

**Never:** Rewrite search/filter queries; virtualize Home; change the schema (no new columns/tables); change tag ordering/contents; leave an unused total/count query behind. Do not touch Discovery/Editor/Detail functionality.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-09 | load page | `getDiariesPaginated(20, 0)` | zero SQL containing `COUNT(*)`; 3 SQL calls (diaries, tags, media) | propagates DB error as before |
| E03-REQ-10 | >10 media | one diary has 12 media | DB media query returns at most 10 rows for that diary (not 12) and the result has the first 10 | — |
| E03-REQ-11 | page data intact | diaries with tags & media | each diary still has tags and media sorted by position, rowid; other diaries unaffected | — |
| page boundary | pagination | limit 20, offset 0/20 beyond end | same rows as before; empty page yields `{ diaries: [] }` without tag/media queries if no diaries | — |
| tags / no diaries | empty DB | page returns 0 | no extra queries; `{ diaries: [] }` | — |
| INV-5 | measurement | before → after harness | same seed: 4 → 3 SQL calls, COUNT 1 → 0, media rows fetched 240 → 200, median page time down/not worse; record both | — |
| INV-6 | checks | done | typecheck + full tests pass | — |
| OKR-3 | outcome | before/after | query count and fetched rows decrease, returned diaries identical | — |

</frozen-after-approval>

## Code Map

- `src/services/database.ts` — `getDiariesPaginated` (~344-404). Today: COUNT (351-355), diaries page (358-361), tags via `getTagsForDiaries` (368), media all rows with `ROW_NUMBER` then JS `rowNum <= mediaLimitPerDiary` (370-394), return `{diaries,total}`. Replace with (a) no COUNT/total, (b) SQL-capped media query, e.g. CTE `ranked_media` with `ROW_NUMBER() OVER (PARTITION BY diaryId ORDER BY position ASC, rowid ASC)` and `WHERE rowNum <= ?`, ordered by `diaryId ASC, position ASC, rowid ASC` (include rowid alias for tie order), and (c) same map construction. Keep the `if (diaries.length === 0) return { diaries: [] }` short-circuit.
- `src/screens/HomeScreen.tsx` — sole caller: `const { diaries: newDiaries } = await getDiariesPaginated(PAGE_SIZE, page * PAGE_SIZE)` (~83). `total` is never read. After E02.1 it may already be refactored; keep the call shape working.
- Tests — new `tests/database-pagination.test.ts` (or equivalent). The reliable harness is `node:sqlite` in-memory backing a mocked `expo-sqlite` (see `_bmad-output/initiative-vivido-ux-performance/evidence/baseline.measure.test.ts`), so the real SQL executes and adapter call/row counts are observable. At minimum: 0 COUNT, row counts per diary ≤10 in the DB response, ordering and tags intact, pagination limit/offset and empty page behavior, and limit cap.
- No changes needed in `types/index.ts`; `DiaryEntry`/`MediaItem` stay the same.

## Tasks & Acceptance

**Execution:**
- [ ] `src/services/database.ts` — remove COUNT and `total`; implement a SQL media query that returns only the first N rows per diary in deterministic `position, rowid` order; cap the effective limit at 10; keep tags and result shape.
- [ ] `src/screens/HomeScreen.tsx` — verify the call site compiles with the new return shape (change only if needed).
- [ ] `tests/database-pagination.test.ts` — real-SQL tests for matrix rows: seeded 20 diaries with 12 media each and tags; capture SQL operations and incoming media row counts; assert no COUNT, ≤10 rows per diary from the DB, ordered results, tags intact, empty page; allow an isolated test for `mediaLimitPerDiary` cap.
- [ ] Run checks and record the same-method before→after counts in Implementation Notes.

**Acceptance Criteria:**
- E03-REQ-09..11: no COUNT in the page path; DB returns ≤10 media rows per diary; tags and ordered media remain complete.
- OKR-3 / INV-5: record 4 → 3 SQL calls, 1 → 0 COUNT, 240 → 200 media rows fetched, and the page timings from the harness.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- Prefer a CTE (`ranked_media`) and filter `rowNum <= ?` in the outer query over fetching all rows and filtering in JS. The requirement is about rows returned by SQLite to the app, and the test must inspect adapter row counts, not just the JS result.
- Include `m.rowid AS mediaRowId` (or equivalent) in the CTE so the outer `ORDER BY diaryId ASC, position ASC, mediaRowId ASC` stays deterministic for equal positions. The existing tag map order remains unchanged.
- `total` has no callers and is deleted. Keep the returned object as `{ diaries }` to minimize changes; update the return type accordingly.
- Baseline measurement (same seed): 4 SQL calls, 1 COUNT, 240 fetched media rows for 20 diaries, ~1 ms in-process median. The post-change harness should show 3 SQL calls, 0 COUNT, 200 rows.

## Verification

**Commands:**
- `npx jest tests/database-pagination.test.ts --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- With 20 diaries × 12 media seeded, Home shows each diary's first 10 media in original order and all tags; page 2 shows the next 20 diaries.

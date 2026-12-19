---
title: '回到首页不跳顶：列表和位置还在，只有变了才刷新'
type: feature
ticket: 1
created: '2026-12-19'
status: built
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - src/screens/HomeScreen.tsx
  - src/services/database.ts
  - src/services/backup.ts
  - src/services/preferences.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, E02-REQ-05, E02-REQ-06, E02-REQ-07, E02-REQ-08, INV-1, INV-6, OKR-2

**Problem:** Home's focus effect always calls `loadDiariesPage(0, true)`, dropping loaded pages and relying on a rAF scroll hack; switching timeline/carousel re-runs the same effect (it depends on `layout`), so both returning from Detail and toggling layout reload the list and jump.

**Approach:** Track a diary data revision incremented only by diary create/update/delete and backup replacement. Home refreshes only when the revision changed since its last successful load (or on first load / pull-to-refresh); reload preserves the current loaded page count and scroll offset, and layout changes become state-only with no query or page reset.

## Boundaries & Constraints

**Always:** INV-1 — existing diaries, media, drafts and backup imports remain readable. INV-6 — typecheck and tests green. Preserve `PAGE_SIZE = 20`, `hasMore = page returned a full 20 rows`, pull-to-refresh, and load-more append semantics. Draft writes (`saveDraft` / `deleteDraft`) must NOT count as diary-list data changes. Pull-to-refresh is an explicit reload and always runs. A revision is only published after a successful diary write. Data changes must show on the next focus while preserving the visible scroll offset.

**Never:** No layout redesign or merging, no search/filter state persistence, no Home virtualization work (already FlatList), no accessibility work. Do not query the diary list on unchanged focus or layout switch. Do not use the old 1-second TTL as the validity check. Do not change the diary schema.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-01 | return to Home | loaded ≥2 pages and scrolled, then back | same loaded pages and scroll position | — |
| E02-REQ-02 | unchanged focus | no diary write since last load | zero `getDiariesPaginated` calls; pages untouched | — |
| E02-REQ-03 | data changed | create/edit/delete/backup restore, then focus | list reflects the change | failed load keeps old data and retries next focus / pull |
| E02-REQ-04 | refresh after change | changed data with a non-zero scroll offset | reload keeps the current offset (does not jump to top) | clamp if content is shorter |
| E02-REQ-05 | pull-to-refresh | user pulls | reload page 0, replace list, reset pagination to page 0; `refreshing` ends | if it fails, refresh ends and old list remains |
| E02-REQ-06 | load more | scroll to end with `hasMore` | append next page; no duplicates; loaded page index advances | failed page does not append / reset index |
| E02-REQ-07 | layout switch | timeline ↔ carousel, any loaded state | zero list queries | — |
| E02-REQ-08 | layout switch | 2 pages loaded | all loaded items stay (e.g. 40) | — |
| INV-1 | old data | pre-existing diaries / backup import | readable; `replaceAllData` bumps revision | — |
| INV-6 | checks | done | typecheck + tests pass | — |
| OKR-2 | measurement | before/after | no-change focus query count 1 → 0; layout switch 1 → 0; data-change refresh keeps page count/position; record counts | — |

</frozen-after-approval>

## Code Map

- `src/screens/HomeScreen.tsx` — state `diaries`, `refreshing`, `loadingMore`, `hasMore`, `layout`; refs `isLoadingRef`, `currentPageRef`, `diariesRef`, `listRef`, `scrollYRef`; `loadDiariesPage` (~66-99); focus effect + rAF scroll restore (~102-121); `loadMore` (~124-130); `onRefresh` (~132-137); `toggleLayout` (~164); two FlatLists (~212-248). Remove `CACHE_TTL_MS`/`lastLoadTimeRef` reliance for focus refresh; only use revision.
- `src/services/database.ts` — mutation entry points: `createDiary` (~617), `updateDiary` (~642), `deleteDiary` (~671), `replaceAllData` (~683). `saveDraft` / `deleteDraft` must not bump. Export a revision reader e.g. `getDiaryDataVersion(): number` and an internal bump after successful transaction. `replaceAllData` is reached only through backup import (`src/services/backup.ts` line ~524); `getAllDiaries` at import time is not a list change until replace.
- `src/services/preferences.ts` / `src/hooks/usePreference.ts` — `layout` lives in kv-store; layout must not be in the focus-effect dependency array (use a ref or stable callback). The existing scroll preference may stay but must not trigger reloads.
- New tests under `tests/` (e.g. `tests/home-continuity.test.tsx` + database data-version test). `react-test-renderer` 19.2.0 is available; mock navigation, database query fn, preferences and heavy cards. A small extracted pure controller/hook for the home feed is welcome if it makes focus/layout/load-more deterministic.
- E07 (later) will add a lightweight full-store date query above the list; keep Home's list header structure open (e.g. `ListHeaderComponent`) without implementing E07 here. E04 (later) will add a startup skeleton via Home — keep the list structure easy to wrap.

## Tasks & Acceptance

**Execution:**
- [x] `src/services/database.ts` (and/or a small `diaryDataVersion` module) — add revision read/bump; bump after successful `createDiary`, `updateDiary`, `deleteDiary`, `replaceAllData`; never bump for draft operations. Rationale: one cheap, exact dirty signal.
- [x] `src/screens/HomeScreen.tsx` — replace focus-refetch/TTL with revision check; on first load fetch page 0; on changed revision reload up to the current loaded page count, keep scroll offset, update `hasMore`/`currentPageRef`; no-change focus does zero queries and no scroll call; keep `onRefresh` full reset, `loadMore` append guard, `hasMore` semantics. Remove `layout` from focus dependencies and preserve loaded pages on toggle. Use a request sequence/id guard so stale loads cannot overwrite newer data. Keep the existing FlatList rendering and empty/footer states intact.
- [x] `tests/home-continuity.test.tsx` + data-version tests — cover all matrix rows: focus no-change = 0 calls, data-change = 1+ refresh with loaded count preserved and scroll restore, layout switch = 0 calls and loaded items kept, pull-to-refresh reset, load-more append/no duplicates, draft write does not bump, each diary write path and backup replace bump. Use deferred promises to observe in-flight states deterministically.
- [x] Run checks and record measurement notes (before: every focus/layout -> 1 query; after: 0 on unchanged focus/layout, reload on dirty).

**Acceptance Criteria:**
- E02-REQ-01..08: all matrix rows pass via tests + code inspection.
- OKR-2: query counts for unchanged focus and layout switch drop to 0; no loaded pages lost; data-change refresh preserves the scroll offset; record same-method counts in Implementation Notes.
- INV-1 / INV-6: existing data remains readable; typecheck, full test suite, lint and Prettier pass.

## Implementation Notes

Implemented 2026-12-19 on the working tree (baseline `9274c03`). Touched: `src/services/database.ts` (data-version additions only; E03.2 later changed `getDiariesPaginated` in the same file), `src/screens/HomeScreen.tsx`, `tests/database-data-version.test.ts` (new), `tests/home-continuity.test.tsx` (new), `tests/home-render-count.test.tsx` (new), this plan. Review round 2 (same day) patched superseded-loadMore ownership, mixed-snapshot appends, layout-dirty coverage, scroll-restore timing, OKR-2 re-render counts and final INV-6 evidence.

### Changes

- **Diary data version (`src/services/database.ts`).** A module-level, non-persisted `diaryDataVersion` starts at 0 per JS session. `getDiaryDataVersion()` is exported; a private `bumpDiaryDataVersion()` runs only after the `withTransactionAsync` of `createDiary`, `updateDiary`, `deleteDiary` and `replaceAllData` has resolved (success). A rejected transaction never bumps; `saveDraft` / `deleteDraft` never bump; `initDatabase` / `getAllDiaries` / tag helpers do not bump. `replaceAllData` remains the only backup-import write (`src/services/backup.ts:524`). No schema, migration or persisted-version change.
- **Home focus sync (`src/screens/HomeScreen.tsx`).** Removed `CACHE_TTL_MS` / `lastLoadTimeRef` / `diariesRef`. `useFocusEffect` depends only on a stable `syncListOnFocus` (no `layout`): if no successful page-0 load yet → load page 0; else read `getDiaryDataVersion()`; equal to `lastLoadedVersionRef` → return (zero queries, zero scroll calls); different → reload pages `0..currentPageRef.current` sequentially, stop on the first short page, and only apply the complete batch (replace `diaries`, recompute `currentPageRef` / `hasMore`, set `lastLoadedVersionRef` to the version captured before the first await). A write landing during the fetch leaves the baseline stale, so the next focus reloads once more.
- **Failure handling.** Any page failure in a dirty reload discards the partial batch and leaves the old list, page index, `hasMore` and baseline version untouched → next focus (or pull) retries. Initial-load failure leaves the empty list and blocks `loadMore` (`lastLoadedVersionRef === null`), so page 1 is never fetched before page 0 succeeds.
- **Scroll restoration timing.** `scrollYRef` still tracks timeline `onScroll`; the existing `pref.home.scrollY` write on blur stays (focus-effect cleanup reads the current layout via `layoutRef`). A reload stores `pendingScrollRestoreRef = { offset, appliedTarget: null, contentSizeSeen: false }` and schedules one rAF. New-content `onContentSizeChange` records the height, marks `contentSizeSeen` and applies the clamped target `min(offset, max(0, contentHeight - viewportHeight))`, then consumes the pending offset; `onLayout` records the viewport and applies/consumes once a content size has been seen. If the rAF fires before the new size arrives it applies a fallback target with the known (possibly old) measurements without consuming; when the new size then arrives and yields a different target, it corrects once (no extra rAF). Pending restore is cleared at the start of `loadFirstPages` / `onRefresh` / `loadMore` and by a `useEffect([layout])` (no cross-layout mapping). Unchanged focus, layout toggles and pull-to-refresh never call `scrollToOffset`. The pre-existing persisted-offset restore on the first page-0 load is kept (one rAF, only when saved offset > 0).
- **Request ordering / pagination.** `requestIdRef` makes only the latest list request able to apply state (stale successes and stale failures are ignored; a stale request also cannot clear the loading guard of a newer one). `loadMoreRequestIdRef` owns the append spinner: `loadFirstPages` / `onRefresh` call `clearPendingLoadMore()` at start (null the token, `loadingMoreRef=false`, `setLoadingMore(false)`), so a superseded append cannot keep the footer spinner or block a post-refresh page 1; `loadMore`'s `finally` clears `loadingMoreRef` / `setLoadingMore(false)` only when it still owns the token. `loadMore` also requires `getDiaryDataVersion() === lastLoadedVersionRef.current` (plus `hasMore`/`hasMoreRef`/loading guards and `lastLoadedVersionRef !== null`): after a failed reload/refresh on a changed version an append would mix snapshots and is blocked until a focus/refresh reload succeeds. `loadMore` appends with id de-duplication, `hasMore = page.length === PAGE_SIZE`, advances `currentPageRef` only on success, and never advances the page-0 baseline version. `onRefresh` always queries page 0 (even with an unchanged version), replaces the list and resets `currentPageRef`/`hasMore` on success; on failure old data and old page index stay, and `refreshing` ends (a separate `refreshSeqRef` handles overlapping refreshes).
- **Layout switch.** `toggleLayout` only calls `setLayout`; `layout` is read through `layoutRef` in the focus cleanup, so the focus callback keeps its identity and switching layout never re-runs the focus effect. Both FlatLists still read the same `diaries` state, so all loaded pages stay.
- **Tests.** `tests/database-data-version.test.ts` (7 tests): `node:sqlite` in-memory harness running the real `database.ts` SQL (same pattern as `evidence/baseline.measure.test.ts.txt`), only `expo-sqlite` mocked — fresh session = 0, `initDatabase` no bump + legacy row readable, create/update/delete/replaceAllData each +1 and readable, saveDraft/deleteDraft no bump, failed create/update/delete/replace no bump. (`page.total` assertion removed 16:26 after E03.2 removed `total` from `getDiariesPaginated`.) `tests/home-continuity.test.tsx` (23 tests): real HomeScreen (real `usePreference`, FlatList), mocked navigation/DB/preferences/safe-area/heavy cards, a deterministic rAF queue and deferred promises — 16 first-round tests plus 7 review-round tests (see below). `tests/home-render-count.test.tsx` (3 tests): registry-focus mock + `React.Profiler` commit count for unchanged focus / layout switch / dirty reload (see Measurement notes).

### Review round 2 fixes (2026-12-19)

1. **Superseded loadMore spinner/guard.** Added `loadMoreRequestIdRef` + `clearPendingLoadMore()` (called at the start of `loadFirstPages` and `onRefresh`). New tests: `下拉刷新取代进行中的 loadMore…` (spinner off while refresh pending, page 1 loads after refresh without waiting for the stale request, stale settlement does not clear the newer append spinner, double end-reached still blocked by the new append guard) and `数据变更重载取代进行中的 loadMore…` (spinner off during the pending reload, reloaded list can continue at page 1, old page-1 response is not appended).
2. **Mixed-snapshot loadMore.** `loadMore` now requires the current `getDiaryDataVersion()` to equal `lastLoadedVersionRef.current`. New tests: `数据版本变了但重载失败：后续触底不追加…` and `数据版本变了但下拉刷新失败：后续触底同样不追加…` (0 append query while mismatched; after reload/refresh success the next append asks offset 40 / 20). The existing consistent-version refresh-failure test still proves page 2 can continue safely when the version is unchanged.
3. **Layout-switch test gap.** New test `数据版本已变时切布局不会重跑 focus 同步…`: with a dirty version, timeline→carousel→timeline must issue 0 queries and keep 40 old rows; the following focus reloads pages 0..1, replaces content, keeps 40 rows and restores 640 once. A callback re-run caused by `layout` state would query on toggle under the tick-based focus mock. The render-count test repeats the same sequence with commit counts (each toggle = 1 commit).
4. **Scroll clamp/restore timing.** Implemented the pending-offset state machine described under "Scroll restoration timing". The existing clamp test now asserts the new content-size event applies the clamped offset (900→0) before the rAF and the rAF does not duplicate it. New test `rAF 先以旧尺寸兜底、新内容尺寸随后才到…` asserts the fallback scroll (900 with the old 4000 height) followed by one corrected scroll (0 with the new 300 height), and no further scrolls on later frames/events. New test `数据变更重载待恢复滚动时切布局…` asserts a layout toggle before the frame invalidates the pending offset (no scroll). Unchanged focus / layout / refresh still assert 0 `scrollToOffset` calls.
5. **OKR-2 re-render counts.** Added `tests/home-render-count.test.tsx` (Profiler commit counts) and ran a throwaway baseline harness built from `git show 9274c03:src/screens/HomeScreen.tsx`; see Measurement notes for exact method and numbers.
6. **INV-6 evidence.** Re-ran after E01/E02.2/E03.1/E03.2 settled; see Evidence below. Old concurrent-failure/lint caveats are superseded.

### Evidence (2026-12-19, review round 2)

- `npx jest tests/home-continuity.test.tsx --runInBand` → 1 suite, 23 tests passed.
- `npx jest tests/home-render-count.test.tsx --runInBand` → 1 suite, 3 tests passed.
- `npx jest tests/database-data-version.test.ts --runInBand` → 1 suite, 7 tests passed.
- `npm run typecheck` → exit 0.
- `npm test -- --ci` → 17 suites / 222 tests passed at 16:32 (includes 23 home-continuity + 3 home-render-count + 7 database-data-version = 33 E02.1 tests; the full suite also passed 6 consecutive runs 16:30–16:31 after the final render-count test fix).
- `npx eslint src/screens/HomeScreen.tsx tests/home-continuity.test.tsx tests/home-render-count.test.tsx tests/database-data-version.test.ts --max-warnings=0` → exit 0.
- `npx eslint src tests --max-warnings=0` → exit 0.
- `npx prettier --check .` → pass (project-wide).
- `npm run lint -- --max-warnings=0` → exit 0 (project-wide, after other agents settled).
- No simulator/device manual walkthrough was run in this session; behaviour is covered by the component + database + render-count tests above.

### Measurement notes (OKR-2)

**Query counts** — same method as `evidence/baseline-metrics.md`: `getDiariesPaginated` call counts from the Home tests.

| Scenario | Before (baseline `9274c03`, `baseline-metrics.md`) | After (tests in this story) |
| --- | --- | --- |
| Unchanged focus after 2 pages + scroll | 1 query (`loadDiariesPage(0, true)`), resets to 20 rows | 0 queries (call count stays 2 = initial 1 + load-more 1), 40 rows kept, 0 `scrollToOffset` calls |
| Layout switch after 2 pages | 1 query (focus effect depended on `layout`), resets to 20 | 0 queries for both toggles and the following focus, 40 rows kept |
| Data-change focus with 2 loaded pages | 1 query (only page 0), scroll re-hack | 2 queries (pages 0..1), 40 rows kept, one `scrollToOffset({offset:640,animated:false})` after 1 rAF; next load-more asks offset 40 |
| Pull-to-refresh with 40 loaded | page-0 reload (1 query), page reset | 1 query (offset 0) even with unchanged version, 20 rows, next load-more asks offset 20 |
| Load-more at end | 1 query per page | 1 query per page (double `onEndReached` during a pending request → still 1), deduped append; short page → `hasMore=false` |
| Draft write then focus | (was not distinguished) | `saveDraft`/`deleteDraft` bump 0 → focus stays at 0 queries (database test + unchanged-focus test) |
| Diary write paths | no revision existed | create/update/delete/replaceAllData each +1 on success, failed writes +0 |

**Re-render counts (React.Profiler commits for the HomeScreen subtree).** Counted via a throwaway harness (removed after recording) with the same mocks/fake DB/rAF queue for both variants: seed 45 diaries → mount → load page 1 (40 rows) → `onScroll` to 640 → reset counters → run the scenario. Focus used a registry `useFocusEffect` mock: the callback runs on mount and on callback-identity change; an external focus event invokes registered callbacks without re-rendering (matches React Navigation's focus-listener behaviour). `commits` = `React.Profiler onRender` invocations for the HomeScreen subtree during the scenario (one per commit, not a per-component function-call count); queries = `getDiariesPaginated` calls; rows = `diaries.length` after the scenario. Baseline component: `git show 9274c03:src/screens/HomeScreen.tsx` → `tests/_okr2-baseline/HomeScreenBaseline.tsx`, only import paths rewritten (`../` → `../../src/`).

| Scenario | Baseline `9274c03` queries / commits / rows | After queries / commits / rows |
| --- | --- | --- |
| Unchanged focus | 1 / 1 / 20 | 0 / 0 / 40 |
| Layout switch timeline→carousel | 1 / 2 / 20 | 0 / 1 / 40 |
| Dirty reload (new diary prepended, version +1) | 1 / 1 / 20 | 2 / 1 / 40 |

Raw harness log (16:25):

```
[OKR2-RENDER] unchanged-focus/after: queries=0 commits=0 rows=40
[OKR2-RENDER] unchanged-focus/baseline: queries=1 commits=1 rows=20
[OKR2-RENDER] layout-switch/after: queries=0 commits=1 rows=40
[OKR2-RENDER] layout-switch/baseline: queries=1 commits=2 rows=20
[OKR2-RENDER] dirty-reload/after: queries=2 commits=1 rows=40
[OKR2-RENDER] dirty-reload/baseline: queries=1 commits=1 rows=20
```

Reading: unchanged focus makes **0 Home subtree commits** in this harness (baseline: 1, caused by the reload's `setDiaries`/`setHasMore`), layout switch makes **1 commit** (the `setLayout` state update itself; baseline: 2 = layout commit + reload data commit), and dirty reload makes **1 commit** for the rebuilt 2-page batch (same as baseline's 1 for its 1-page reset, but keeps 40 rows vs 20). The after-side counts are locked by `tests/home-render-count.test.tsx`. That permanent test uses fake timers (so VirtualizedList's 50 ms cell-batching `setTimeout` cannot add a stray commit inside the measured window) plus the deterministic rAF queue; without fake timers the 2nd-toggle commit count was intermittently 2 under full-suite load. The baseline comparison was a single synchronous throwaway run whose per-scenario counts matched these after-only assertions.

### Residual risk / notes

- **First-load persisted scroll.** Keeping the baseline `pref.home.scrollY` restore means the first page-0 load (only when a saved offset > 0) also does one rAF `scrollToOffset`; unchanged focus, layout toggles and pull-to-refresh do not. This preserves the existing cold-start return-position behaviour; if "only dirty reload restores" is read strictly, drop the `restoreScroll` flag on the first `loadFirstPages(1, ...)` call.
- **`loadMore` and the baseline revision.** A successful append does not advance `lastLoadedVersionRef` (only page-0 batch loads set it). A write before/during an append therefore still triggers a full reload on the next focus; the normal no-write path is unchanged.
- **Layout switches do not map offsets.** Per the story boundary, switching timeline ↔ carousel preserves loaded pages/data but does not translate the timeline's absolute offset to the carousel (and back). A pending timeline restore is invalidated on layout change; a dirty reload while in carousel reloads all loaded pages and skips the timeline scroll restore.
- **Scroll-restore fallback timing.** If the rAF fires before the new content-size event, the list first lands on the fallback target computed from the previous measurements and then makes one corrective clamp when the new size arrives; if the size event arrives first (normal test order) there is exactly one scroll call. After a same-height reload, the pending restore stays armed until the next content-size event (its target equals the already-applied target, so it does not scroll) or is cleared by loadMore / refresh / reload / layout change.
- **Initial loading state.** No new loading/skeleton UI was added (E04 owns that); the existing empty state/footer/FlatList structure is untouched.
- **E03.2 signature change.** `getDiariesPaginated` no longer returns `total` (E03.2, 16:26); E02.1's mocks/tests were updated the same minute and typecheck/tests pass. `src/services/database.ts` also carry E03.2's query changes, not this story's.

## Plan Change Log

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 6 valid (4 medium, 2 low evidence/test), 0 false. All valid findings patched in the implementer session; no deferrals.
  - `medium / patch` — superseded loadMore left spinner/guard locked and stale finally could clear a newer append. Added loadMore request ownership token and `clearPendingLoadMore()` at reload/refresh start; finally clears only its own token. Tests cover refresh/dirty-reload superseding pending append and stale settlement.
  - `medium / patch` — failed reload/refresh on a changed revision could append mixed-revision pages. loadMore now also requires `getDiaryDataVersion() === lastLoadedVersionRef.current`; failure-path tests confirm no append until successful reload.
  - `medium / patch (test)` — layout-switch tests didn't catch a layout focus-dependency because version was unchanged. Added dirty-version toggle test (0 queries/40 old rows kept) then focus reload; also covered in Profiler test.
  - `medium / patch` — scroll clamp could read stale pre-reload content height. Replaced with pending restore state machine consumed by onContentSizeChange/onLayout with rAF fallback and single correction; tests cover new-size-first and rAF-first order, clamp, and toggle clearing.
  - `low / patch` — OKR-2 lacked same-method re-render counts. Added permanent Profiler test + throwaway baseline from `git show 9274c03:…HomeScreen` (unchanged focus queries 1→0/commits 1→0/rows 20→40; layout switch 1→0/2→1/20→40; dirty reload 1→2 queries /1→1 commit/20→40). Method/raw log in Implementation Notes.
  - `low / patch (evidence)` — updated plan to final green evidence (17 suites/222 tests, typecheck/lint/prettier green) after concurrent work settled; plan's earlier failure caveats removed.

## Design Notes

- Revision is a module-level counter exported from the database layer (or a tiny separate module used by it). It is not persisted: a fresh JS session starts at 0 and Home's first load has no prior load anyway. `replaceAllData` is the backup path and must bump.
- Focus decision tree: if no successful load yet → page 0; else read `getDiaryDataVersion()`; equal to last loaded revision → do nothing; different → reload pages `0..currentPageRef.current` (stop early on a short page), replace `diaries`, recompute `hasMore` and `currentPageRef`, set loaded revision to the revision captured before the fetch. Preserve `scrollYRef`/`scrollYRef.current` and restore with a single rAF after state commits only when refreshing from a dirty revision (not on an unchanged focus; not on layout toggles).
- Request ordering: capture `version` before awaiting; increment a request id; ignore stale completions; on success record the captured version (so a write during the fetch triggers one more refresh on the next focus). Never let no-change focus call `scrollToOffset`.
- `onRefresh`: always force reload page 0, replace (not append), reset page ref to 0, set revision to captured version. `loadMore`: guard re-entry with a ref (state alone is async), preserve existing order and `hasMore = newPage.length === PAGE_SIZE`; don't use `force` to clear loaded pages.
- `toggleLayout` only calls `setLayout`; the focus callback must not depend on `layout` (capture it via ref for the scroll-preference cleanup). Both FlatLists read the same `diaries` state, so pages survive.
- Tests can exercise the real SQLite-like harness with `node:sqlite` (see `_bmad-output/initiative-vivido-ux-performance/evidence/baseline.measure.test.ts`) for data-version bump coverage, or mock expo-sqlite. Keep tests fast.

## Verification

**Commands:**
- `npx jest tests/home-continuity.test.tsx --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Load 2 pages, scroll to mid-list, open a diary then back: no query, same 40 rows, same offset.
- Edit that diary, save, return: list still at same offset with the new title.
- Toggle timeline ↔ carousel with 40 loaded: stays 40, no query; pull down refreshes to 20; scroll end adds 20.

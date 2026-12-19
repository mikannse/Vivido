---
title: '打开另一篇也不闪：详情先留上一帧'
type: feature
ticket: 2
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
  - src/screens/DetailScreen.tsx
  - src/services/database.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-09, E02-REQ-10, E02-REQ-11, E02-REQ-12, E02-REQ-13, E02-REQ-14, INV-1, INV-6, OKR-2

**Problem:** Every load in Detail replaces the whole screen with 「加载中...」, so opening the next/previous diary, or returning from the editor, flashes the entire page and discards the current frame. A failed load also only offers 「返回」 with no retry.

**Approach:** While a diary is already on screen, keep rendering it during a reload and overlay a small top progress indicator; replace it in place only when the new diary arrives. Keep the existing full loading state for a first load with no previous content, and provide an error message with a retry action for failures.

## Boundaries & Constraints

**Always:** INV-1 — existing diaries/media remain readable; keep existing delete, edit, share, refined/quick mode, media, audio, and tag behavior intact. INV-6 — `npm run typecheck` and `npm test` stay green. Every focus/route change MUST still re-read the diary from the DB so returning from editing shows the updated content. First load (`diary == null && loading`) shows the existing loading state. Keep the 8-second/App-level work out of this story.

**Never:** No previous/next date-title preview, no reading-position persistence, no visual redesign, no accessibility work. Do not change the database schema or `getDiaryById` / `getAdjacentDiaryIds` contracts. Do not leave stale content interactive in a way that targets the wrong diary.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-09 | switch diary | a diary is displayed; load another diaryId | previous title/content/media stay visible until the new diary resolves | — |
| E02-REQ-10 | loading state | previous content displayed, request pending | non-blocking progress indicator at the top; content remains visible/scrollable | — |
| E02-REQ-11 | arrival | new diary resolves | previous content is replaced by new diary (title/content/media) | — |
| E02-REQ-12 | first load | no previous content, request pending | existing loading state is shown | — |
| E02-REQ-13 | failure | `getDiaryById`/adjacent query rejects (or diary missing) | error message + a 「重试」 action that reloads | first-load error can also go back; an existing frame may remain visible |
| E02-REQ-14 | return from edit | Detail refocuses after editing | old content stays; progress shows; updated diary replaces it; no full-screen loading | same as REQ-13 |
| INV-1 | existing data | old diary/media data | still opens and renders unchanged | — |
| INV-6 | checks | complete | typecheck + tests pass | — |
| OKR-2 | measurement | before/after | same API-call count, no extra full-screen reload | — |

</frozen-after-approval>

## Code Map

- `src/screens/DetailScreen.tsx` — single state owner: `diary`, `loading`, `loadError`, `loadDiary` (~105-130), `useFocusEffect` (~126), early `if (loading)` (~161-169), `if (!diary)` (~171-182), header actions and `confirmDelete` (~132-148, 236-264), `FullScreenGallery` (~381), and styles at the bottom. `diaryId` comes from `route.params`.
- `src/services/database.ts` — `getDiaryById(diaryId): Promise<DiaryEntry | null>` and `getAdjacentDiaryIds(diaryId)`. No changes needed; mock these in tests.
- Testing — new `tests/detail-continuity.test.tsx`. **Dependency:** `.test.tsx` matching comes from E01.1's `jest.config.js` change (`testMatch` → `**/*.test.{ts,tsx}`), NOT from baseline `9274c03`; that config change is committed with E01.1 and is not duplicated in E02.2's diff. `jest-expo` is configured. Mock navigation (`useNavigation`, `useRoute`, `useFocusEffect`) and heavy native child components; use `react-test-renderer` (present transitively at 19.2.0; ambient types in `tests/react-test-renderer.d.ts`) and deferred promises to hold requests open. Do not add test-only branches to production code.

## Tasks & Acceptance

**Execution:**
- [x] `src/screens/DetailScreen.tsx` — separate "has displayed diary" from "request pending"; stop clearing `diary` at load start and stop early-returning the full loading view when `diary` exists. Add a request-sequence guard so a late response for an older diaryId cannot overwrite a newer one. On success replace diary + adjacent ids; on failure record the error message while preserving any existing diary; on retry call the loader again.
- [x] `src/screens/DetailScreen.tsx` — render a lightweight top progress indicator while `loading && diary`, and render an inline error card with message + 「重试」 when `loadError && diary`. On first load, keep the existing full-screen loading state; show error + retry (and a way back) when there is no diary. Ensure the progress/error UI has stable testIDs.
- [x] `src/screens/DetailScreen.tsx` — make displayed-diary actions (edit/share/delete/gallery and navigation) operate on the diary actually shown so a pending target cannot make an action hit the wrong diary; disable bottom prev/next while a target load is pending if that prevents stale navigation. Keep stable-id behavior unchanged.
- [x] `tests/detail-continuity.test.tsx` — cover all matrix rows: initial loading, delayed switch keeps old content + progress, arrival replaces, edit-return refocus replaces without full-screen loading, failure on first load, failure with previous frame, retry success, and stale-response ordering if practical.
- [x] Run the checks below and record evidence in Implementation Notes.

**Acceptance Criteria:**
- E02-REQ-09..14: all pass in the component tests and by code inspection.
- OKR-2: no extra full-screen loading flash on switch or edit return; `getDiaryById` still called on each focus (no fewer updates), and response ordering is safe.
- INV-1 / INV-6: existing detail behavior unchanged; `npm run typecheck`, `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

Implemented 2026-12-19 on the working tree (baseline `9274c03`); revised the same day for review round 2 (stale-frame actions/delete, switch-failure view, target-scoped error, commit-phase invalidation, OKR-2 measurement, Code Map dependency). Touched: `src/screens/DetailScreen.tsx`, `tests/detail-continuity.test.tsx`, `tests/react-test-renderer.d.ts` (ambient types; `react-test-renderer` ships none), this plan. Not touched: `jest.config.js` (E01.1), `EditorScreen.tsx` / `StyledDialog.tsx` / `database.ts` (other stories), ticket markdown.

### Changes (final state)

- **State / requests.** `diary` is the last successful snapshot, `loading` the request state, and `loadError` is `{ targetId, message } | null` so an error belongs to one requested diary. `loadDiary` captures `targetDiaryId = diaryId`, takes a monotonically increasing `requestSeqRef` id, and only the latest request may set `diary` / adjacency / `loadError` / `loading`. A change of `route.params.diaryId` bumps the sequence in `useLayoutEffect` — commit phase, never during render, so a discarded React 19 render cannot invalidate the committed request; the focus effect then starts the new request. A late success or rejection for an older target is dropped (cannot change diary, error or loading).
- **Failure semantics.** `getDiaryById → null` → `这篇日记不存在或已被删除`; a rejection (including `getAdjacentDiaryIds`, both inside `Promise.all`) → `无法加载这篇日记`. On failure the frame is kept only when the failed target is the displayed diary (`setDiary(prev => prev?.id === targetDiaryId ? prev : null)`): same-id reloads (e.g. edit return) keep the frame + inline `detail-error` banner (message + 「重试」); a failed switch (reject or null) clears the old frame and shows the full error view `detail-error-view` (message + 「重试」 `detail-retry` + 「返回」 `detail-error-back`), so no mismatched stale frame persists. Retry calls `loadDiary` again; from the error view it shows the existing full-screen `加载中...` (`detail-loading`) because no frame is displayed, then the target or the error view.
- **Render order.** `!diary && loading` → full-screen `加载中...`; `!diary` → `detail-error-view`; otherwise the normal layout always renders. `currentError = loadError?.targetId === diaryId ? loadError : null`: a stale error from a previous target is ignored on the first render after a route switch. `showProgress = loading || (!isSameDiary && !currentError)` → 3px non-blocking top bar `detail-loading-progress` (`pointerEvents="none"`, absolute, `top: insets.top` from `useSafeAreaInsets()`, no layout shift) shows from the first frame of a switch even after a same-id reload failure. The inline banner renders only `currentError` inside the normal layout (same-id failure).
- **Actions while a target is pending.** `actionsDisabled = loading || diary.id !== diaryId`. Header 分享 / 编辑 / 删除 are `disabled` + `opacity: 0.4` and their handlers also guard (a direct `onPress` is a no-op); bottom `detail-prev` / `detail-next` use the same condition. Reading/scrolling and the 精致/随手记 toggle stay usable. On arrival actions re-enable and navigate with the new `diary.id`. Edit/share use `diary.id`.
- **Delete confirmation guard.** The dialog binds the displayed diary when opened (`pendingDeleteRef`); any change of `diary?.id` or `diaryId` closes it and clears the snapshot (`useEffect`). `confirmDelete` aborts unless `target.id === displayedId === requestedId`, using committed ids from `liveTargetRef` (updated in `useLayoutEffect`, so even a stale handler captured before the change cannot delete). Delete success/failure behavior unchanged.
- **Scroll.** A different `diary.id` arriving also scrolls the main ScrollView back to top (baseline reload landed at the top); a same-id refocus keeps the position. No persistence.
- **testIDs.** `detail-loading`, `detail-loading-progress`, `detail-error-view`, `detail-error`, `detail-error-message`, `detail-retry`, `detail-error-back`, `detail-back`, `detail-share`, `detail-mode-toggle`, `detail-edit`, `detail-delete`, `detail-prev`, `detail-next`, `detail-media-<mediaId>`.
- **Tests.** `tests/detail-continuity.test.tsx` (15 tests; react-test-renderer + deferred promises + pausable focus-effect mock + React `Profiler`; mocked navigation/DB/storage/preferences/heavy children). Coverage: first load → loading → render (title/content/media/tags/audio); delayed switch keeps old frame + progress and no `加载中...` / `detail-loading`, then replaces everything incl. adjacency; edit-return refocus reloads without full-screen loading; first-load rejection (error view + retry + back; retry → loading → success); first-load and switch `null`; switch rejection → error view (not stale frame) → retry success; same-id reload failure → frame + inline error (no full-screen) → retry success; stale-error-then-switch first frame (paused focus effect) shows progress and no stale banner; `getAdjacentDiaryIds` rejection on first load and on switch; pending switch disables Share/Edit/Delete + bottom nav, direct handlers no-op, reading / mode toggle / old gallery media still work, arrival re-enables for the new id; delete guard (dialog auto-closes on target change, stale confirm deletes nothing, later confirm deletes B); stale-response ordering (slow A after B ignored, late C rejection after D ignored); existing behavior (mode toggle, cancel delete, delete-failure dialog, delete success). No stale-frame-action expectations remain.

### OKR-2 measurement (before → after)

Same-method DB calls per Detail focus (baseline and final both call `getDiaryById(diaryId)` once and `getAdjacentDiaryIds(diaryId)` once inside the single `loadDiary` invoked by `useFocusEffect`):

| metric | baseline `9274c03` | after | how measured |
| --- | --- | --- | --- |
| `getDiaryById` per focus | 1 | 1 | test assertions: mount 1, switch 2, refocus 3; retry +1 |
| `getAdjacentDiaryIds` per focus | 1 | 1 | same |
| DB calls per focus | 2 | 2 | same; mode toggle / cancel delete add 0 |
| Profiler commits, mount | 3 | 3 | `React.Profiler onRender` in the OKR-2 test (baseline in throwaway harness) |
| Profiler commits, switch pending | 2 | 2 | same |
| Profiler commits, switch total | 4 | 4 | same |
| Profiler commits, edit-return pending | 2 | 2 | same |
| Profiler commits, edit-return total | 3 | 3 | same |
| full-screen loading commits during switch / edit-return pending | 1 each | 0 | baseline by inspection; after = pending-state assertions (`detail-loading` absent, progress present) |

Baseline render commits were measured with a throwaway harness rendering `git show HEAD:src/screens/DetailScreen.tsx` (imports re-based) under the same mocks, Profiler and scenario; it was deleted after recording the numbers (`{afterMount:3, switchPending:2, switchTotal:4, refocusPending:2, refocusTotal:3}`). Counts are Profiler commits for the whole Detail subtree, so they include one child-driven re-render at switch arrival (identical on both sides); this is stated so the numbers are not read as Detail-only state renders. The same OKR-2 test also pins the DB call counts per focus (1+1) and that mode toggle/cancel add no `getDiaryById` calls.

### Evidence (2026-12-19, after review round 2)

- `npx jest tests/detail-continuity.test.tsx --runInBand` → 1 suite, 15 tests passed.
- `npm run typecheck` → exit 0.
- `npm test -- --ci` → 14 suites / 184 tests passed (latest run after concurrent stories settled).
- `npm run lint -- --max-warnings=0` → exit 0 (project-wide).
- `npx prettier --check .` → pass (project-wide).
- No simulator/device manual walkthrough was run in this session; behaviour is covered by the component tests above.

### Residual risk / notes

- After a failed switch the old frame is intentionally discarded (error view for the target); 「返回」 leaves, 「重试」 re-requests the target. Same-id reload failure keeps the frame + inline banner, with actions enabled because displayed and requested id match.
- Commit-phase invalidation relies on `useLayoutEffect` (runs before paint / passive effects, so no promise callback can interleave between the route commit and invalidation). Under React StrictMode double-effect invocation the sequence advances twice; only the latest request wins.
- `.test.tsx` matching comes from E01.1's `jest.config.js` change, not from the `9274c03` baseline; E02.2 does not modify `jest.config.js`.

## Plan Change Log

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 6 valid (2 high, 3 medium, 1 low), 1 documentation/process low, 0 false. All valid code findings were patched in the same implementer session; no deferrals.
  - `high / patch` — E02-REQ-14 stale-frame edit path: editing the displayed old diary during a pending/failed switch returned to the route target, not the edited diary. Fixed: Share/Edit/Delete and prev/next are disabled while `loading || diary.id !== diaryId`; failed switches clear the old frame and show the error view; same-id failure keeps frame + inline error. Tests added for pending actions, failed switch + retry, same-id failure.
  - `medium / patch` — stale delete confirmation could delete A after B arrived. Fixed: dialog snapshot is cleared/closed on diary change; `confirmDelete` requires target id === displayed id === requested id via `liveTargetRef`; tests cover auto-close and stale confirm no-op.
  - `medium / patch` — stale `loadError` could hide first-frame progress on a route switch. Fixed: error carries `targetId`; `currentError` only applies to the requested id; `showProgress` uses `!currentError`; regression test added.
  - `medium / patch` — `requestSeqRef` mutated during render could be lost on a discarded concurrent render. Fixed: invalidation moved to a commit-phase `useLayoutEffect`; stale-response tests remain green and loading settles.
  - `medium / patch` — missing boundary tests (same-id failure, adjacency rejection, pending actions, delete guard). Added 4 tests (11 → 15) and rewrote old stale-frame expectations.
  - `low / patch` — OKR-2 render/query count was unrecorded. Added a Profiler harness and baseline comparison (mount 3→3, switch 2→2, switch total 4→4; full-screen loading commits during switch/edit-return 1→0; DB calls 2 per focus unchanged).
  - `low / patch (docs)` — `.test.tsx` matching and ambient `react-test-renderer` types come from the E01 bundle; plan Code Map/evidence corrected. `jest.config.js` is staged/committed with E01.1, not duplicated here.

## Design Notes

- Separate the displayed snapshot (`diary`) from the requested id (`route.params.diaryId`) and the request state (`loading`, `loadError`). Do not null out `diary` when a load starts.
- Use a monotonically increasing request id; only the latest request may set diary/error/loading. On route change, `useFocusEffect` + loader dependency change triggers the fetch; `diary` remains the last successful snapshot.
- Render order: `!diary && loading` → full loading view; `!diary` → error/not-found view with retry + back; otherwise always the normal layout. `loading && diary` adds the thin progress bar; `loadError && diary` adds an inline error/retry banner. Never use a full-screen blocking view when a diary is already displayed. **Review round 2 revision:** a failure for a *different* target clears the frame and shows the full error view (message + 重试 + 返回); the inline banner is only for a same-id reload failure. `showProgress` also covers the route-change first frame before `loading` flips (and a stale error from a previous target is ignored via `targetId`).
- The existing media-index reset effect keys on `diary?.id`; when the new snapshot arrives the media viewer resets as before. Preserve the existing ScrollView/content structure so replacing data is in place.
- Consider disabling or scoping actions during pending loads using the displayed `diary.id`, never the unarrived `diaryId`, to avoid acting on the wrong entry. **Review round 2 revision:** header Share/Edit/Delete and bottom prev/next are disabled whenever `loading || diary.id !== diaryId`; delete confirmation is guarded against a target that no longer matches the displayed/requested diary.

## Verification

**Commands:**
- `npx jest tests/detail-continuity.test.tsx --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Open a diary, press 下一篇 with a delayed DB: previous frame remains with a slim progress indicator at the top; then it swaps to the next diary.
- Edit a diary, save, return: updated content appears without the full-screen 加载中... state. Simulate a rejection: error message + 重试 reloads.

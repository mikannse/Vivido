---
title: '冷启动先见界面：骨架先出，字体数据后填，失败可重试'
type: feature
ticket: 1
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
  - App.tsx
  - src/screens/HomeScreen.tsx
  - src/theme/index.ts
  - src/services/database.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E04-REQ-01, E04-REQ-02, E04-REQ-03, E04-REQ-04, E04-REQ-05, E04-REQ-06, E04-REQ-07, E04-REQ-08, E04-REQ-09, E04-REQ-10, E04-REQ-11, E04-REQ-12, E04-REQ-13, INV-5, INV-6, OKR-4

**Problem:** `App.tsx` blocks the whole app behind a full-screen 「加载中...」 until all three custom fonts load and `initDatabase()` finishes. There is no skeleton, no startup timeout, and no retry after a hung init; a font failure blocks everything forever.

**Approach:** Mount the navigation shell immediately on native, with Home showing a skeleton while the DB is not ready; start font loading and DB initialization in parallel; use system text until fonts resolve, then re-render in place without remounting or resetting scroll. Show an 8 s DB-timeout / init-failure error with 「重新尝试」, restart initialization on retry, and treat font errors as non-blocking fallback. Keep the Web screen unchanged and preserve E03's idle maintenance after DB-ready + render.

## Boundaries & Constraints

**Always:** INV-6 — typecheck and tests green. Render the navigation shell before fonts/DB finish; do NOT show a full-screen loading page during startup. Home shows a skeleton in place of the diary list while diary data is not ready. Font loading and `initDatabase` start in parallel and independently; do not gate navigation on fonts. While fonts are not loaded, startup shell text uses the system font. When fonts finish loading, custom typography applies without a full-screen reload or scroll reset; font errors never block content (system fallback). DB init timeout = 8 s (font loading is not timed out). DB failure or timeout shows the 「无法打开日记」 message + 「重新尝试」 button; retry restarts `initDatabase` (once per attempt) and success shows Home content without app restart. Web still shows 「Web 版本暂不可用」. Keep startup schema/migrations/schema check; E03.3 idle maintenance must still run once after DB is ready and a render has happened. DB init runs once on initial startup and once per retry (not per render).

**Never:** No full-screen loading gate, no brand startup animation, no font subsetting, no schema changes, no accessibility work. Do not reset navigation/list/scroll on font-ready re-render. Do not change Web behavior. Do not make font loading cause timeouts. Do not remove the E03.3 idle-maintenance hook. Do not break E02.1 Home continuity semantics (no list query until DB ready; unchanged focus = 0 queries; layout switch = 0 queries).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E04-REQ-01 | cold start | native mount, fonts+DB pending | navigation shell/Home renders immediately | — |
| E04-REQ-02 | data pending | DB not ready / first list load pending | Home shows skeleton in place of list | — |
| E04-REQ-03 | startup in progress | fonts/DB pending | no full-screen 「加载中...」 view | — |
| E04-REQ-04 | parallel start | mount | `useFonts` and `initDatabase` both invoked without awaiting each other | — |
| E04-REQ-05 | ready | fonts + DB resolve | Home content fills in place; shell/navigation not remounted | — |
| E04-REQ-06 | fonts pending | fonts unresolved, DB ready | shell text visible with system font; content not blocked on fonts | — |
| E04-REQ-07 | fonts resolve | loaded true after shell shown | custom typography re-renders; no full-screen reload/scroll-position jump | — |
| E04-REQ-08 | DB timeout | init pending after 8000 ms | error shown with 「无法打开日记」 + 「重新尝试」 | font-not-ready alone never times out |
| E04-REQ-09 | init failure | initDatabase rejects before timeout | error shown with retry action | clear timer; no infinite loading |
| E04-REQ-10 | retry | press 「重新尝试」 | initDatabase called again (new attempt, state pending) | guard against duplicate callbacks/stale attempt |
| E04-REQ-11 | retry success | retry init resolves | Home content appears; no app restart/remount of shell | — |
| E04-REQ-12 | font failure | `useFonts` returns error | content still shows with system fallback; no timeout/block | log only |
| E04-REQ-13 | web | Platform.OS === 'web' | 「Web 版本暂不可用」 screen; no DB init/nav shell | — |
| idle maintenance | E03 handoff | DB ready + render → idle | `useIdleDatabaseMaintenance` still invoked once with ready=true | — |
| INV-5 | measurement | before → after harness | baseline: first render is only 「加载中...」, no shell/skeleton. After: shell + skeleton present at initial render with pending promises; record | — |
| INV-6 | checks | done | typecheck + tests pass | — |
| OKR-4 | outcome | scenarios | shell first, fill in place, 8s retry, font fallback; all pass | — |

</frozen-after-approval>

## Code Map

- `App.tsx` — current `useFonts` + `initDatabase` gate (~52-149) and full-screen loading, error screen, Web screen, `ErrorBoundary`. Replace startup with: unconditional native shell + startup context, parallel fonts/DB; keep `ErrorBoundary`, `SafeAreaProvider`, `NavigationContainer`, `Stack.Navigator` screen list. Current error UI text: 「无法打开日记」 and 「重新尝试」; keep those exact strings. `retryInit` (~85-99) is the retry seed; replace with guarded attempt logic.
- E03.3's file(s) — after implementing E03.3, `App.tsx` contains an idle-maintenance hook/call (e.g. `useIdleDatabaseMaintenance(isReady)`), and `src/hooks/` has the scheduler. Keep and pass the DB-ready signal. Read current `App.tsx` before editing.
- `src/screens/HomeScreen.tsx` — after E02.1 this owns revision-based feed loading + startup-independent focus logic. Read E04 startup state from a context/hook: do not call `getDiariesPaginated` until DB ready; show `<HomeSkeleton/>` while DB not ready or the first page is still loading; when ready, load the initial page and keep all E02.1 revision/layout/pagination/scroll semantics. On retry success (ready false→true) the initial load must trigger once. Hide/disable actions that cannot work before DB ready if practical, without changing post-ready behavior.
- New startup plumbing (suggested `src/contexts/AppStartupContext.tsx` or `src/hooks/useAppStartup.tsx`) — provider exposes `{ databaseReady, startupError, retryDatabase, fontsLoaded, fontsFailed }`; default (no provider, e.g. standalone Home tests) must behave as ready so existing tests don't break. `useFonts` returns `[loaded, error]`; treat `loaded || error` as font settled (no blocking) and only `loaded` as custom typography ready.
- New `src/components/HomeSkeleton.tsx` — skeleton blocks in the list area; testIDs, `home-skeleton`; small pulse animation optional. Should not say 「加载中...」 or cover the header. Uses existing style values for now (E06 tokenizes later).
- Tests — new `tests/startup*.test.tsx` and extend Home tests. Mock `expo-font`, `./src/services/database` (`initDatabase`), navigation/screens as needed; use fake timers (8000 ms), deferred promises, and React context. Verify `Platform.OS === 'web'` via a mocked/spied value. Since `App` contains a navigator, either let real React Navigation render test screens or mock heavy screens; keep assertions about shell/skeleton/error/retry/fonts/parallel calls.

## Tasks & Acceptance

**Execution:**
- [ ] Startup state hook/context — guarded attempt lifecycle: call `initDatabase` once on mount; 8 s timer only for DB; clear timer on success/failure/unmount; token guards ignore late results from timed-out/failed earlier attempts; `retryDatabase()` starts a fresh attempt; fonts independent (`fontsLoaded`, `fontsFailed`); no JSX gate before DB.
- [ ] `App.tsx` — on native, render ErrorBoundary + SafeAreaProvider + startup provider + NavigationContainer + navigator immediately. Continue launching fonts and DB in parallel. Add startup error overlay/view with 「无法打开日记」 + 「重新尝试」 (full-screen error allowed; keep navigation mounted beneath for in-place recovery). Keep Web screen (`Platform.OS === 'web'`) unchanged and avoid DB init on Web. Keep E03 idle maintenance wired to DB-ready + render. Remove the unconditional full-screen 「加载中...」 path.
- [ ] `src/components/HomeSkeleton.tsx` + `src/screens/HomeScreen.tsx` — show skeleton while DB not ready or initial diary page pending; once first fetch settles show list/empty state; when `databaseReady` flips true trigger initial load; preserve E02.1 no-change-focus/layout/no-query behavior and scroll; keep both layouts/icons intact. Add testIDs. Use system font for shell text while fonts not loaded (conditional style via startup context); custom typography once loaded; context update re-renders without remount/scroll reset.
- [ ] Font lifecycle — fonts pending: shell/content text uses system font/fallback, no blocking; fonts fail: content still shown, log; fonts load: same mounted shell switches to custom font, scroll untouched. No full-screen or navigation reset.
- [ ] Tests — cover every E04-REQ row with App/startup + Home tests: initial shell & skeleton with pending fonts/DB, no loading screen, parallel invocation, fill-in-place, font pending/failure/resolution, 8001 ms timeout error, init rejection error, retry call + success content + no duplicate init, Web screen, idle maintenance still scheduled after ready+render. Also ensure E02.1 Home tests still pass under the default context.
- [ ] Record before→after evidence in Implementation Notes (baseline: first frame full-screen 「加载中...」, shell absent; after: shell+skeleton on first render, then fill).

**Acceptance Criteria:**
- E04-REQ-01..13 all pass via tests/inspection; no full-screen 「加载中...」 during startup; shell is rendered before fonts/DB complete; error states include retry; retry success shows content without restart; Web unchanged.
- OKR-4 / INV-5: record initial-render visibility evidence and the preserved 8 s timeout; note startup query savings come from E03.3 (14→9 ops).
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass. All prior story tests (E01–E03) still pass.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- **No gated component:** keep `ErrorBoundary`, `SafeAreaProvider`, and `NavigationContainer` mounted from the first native render. Only the Home content area varies (skeleton → list/empty). Use a context so `HomeScreen` can react to `databaseReady` and `fontsLoaded` without props through the navigator.
- **Attempt + timer:** e.g. an effect on `attempt` starts `initDatabase`; increments a `runId`; sets `status='pending'`; sets timer for 8000 ms; success → status ready, clear timer; failure → status error, clear timer; timeout → status error (timeout message) if same runId and still pending. `retryDatabase` increments attempt and clears old timer. Old promise callbacks compare runId before touching state. Cleanup clears timer and invalidates runId. `initDatabase` is called once per attempt.
- **Error presentation:** While status is error, show the old error UI strings 「无法打开日记」 + message + 「重新尝试」. It may overlay the mounted navigator (absolute/full-screen) so retry restores in place without remounting NavigationContainer; a test should verify nav/screen state survives retry if practical. Do not use that overlay for loading.
- **Startup shell / fonts.** Use `useFonts` result `[loaded, error]`; `fontsSettled = loaded || Boolean(error)`. Never wait on fonts to render. Home's header/title/skeleton should explicitly use system font while `!fontsLoaded` (conditionally omit the custom fontFamily or apply a system style), and custom styles when loaded; a context value change should re-render Home in place. If fonts fail, keep system styles and content; do not retry-loop or timeout. No `key` changes on the navigator when fonts flip.
- **Home data gating.** Initial Home render while `!databaseReady` must not call database getters. When ready flips true, trigger the initial feed load exactly once; show skeleton until the first load settles (including while DB ready but first list pending). An empty DB first response then shows the existing empty state. Maintain E02.1's loaded revision, scroll restore, load-more and layout switch behavior; don't reset them on font re-render. Any retry that causes ready false→true should load again.
- **Baseline measurement:** initial render with pending init + fonts: first render contains only the loading view (no shell/skeleton). After: initial tree contains header/shell + `home-skeleton`, and 「加载中...」 is absent. Record from the tests.

## Verification

**Commands:**
- `npx jest tests/startup --runInBand` (plus the relevant Home test) — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Kill and relaunch app: shell + skeleton appear immediately; never a full-screen 加载中. Fonts/DB arrive → Home list in place. Delay DB >8 s → error + 重新尝试 works. Font failure still shows content. Web still shows the Web-unavailable screen. Idle maintenance still runs after Home renders.

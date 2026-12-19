# Vivido UX / performance initiative — implementation delivery summary

Date: 2026-12-19 (Asia/Shanghai)
Tree: all 12 stories across E01–E07 implemented, reviewed (quick lens), tokenized, and committed.
Ticket state: all 12 story plans are `built` (ticket tool state `review`, 12/12) awaiting owner acceptance/manual device pass.

## Final verification

- `npm run typecheck` → exit 0
- `npm test -- --ci` → **41 suites / 475 tests passed**
- same suite on pinned Node **22.13.0** → **41 suites / 475 tests passed** (typecheck too)
- `npm run lint -- --max-warnings=0` → exit 0
- `npm run format:check` → all matched files Prettier-clean
- `node _bmad-output/initiative-vivido-ux-performance/evidence/token-audit.mjs` → **0 violations across 29 UI files**, incl. styleConstant/styleReturn rules (`color 229→0`, `fontFamily 41/35→0`, `fontSize 155→0`, `lineHeight 22→0`, `spacing 325→0`, `radius 84→0`, `shadow 42→0`).
- Git tree clean except pre-existing untracked `_bmad/` tooling config; no remote push.

## Story outcomes

| Story | Outcome / measured evidence |
| --- | --- |
| E01.1 Writing trust | Real 草稿 state row, 2s debounce, background/keyboard/leave flush, 放弃/存草稿退出/保存, baseline-signature revert guard, pre-init flush, discard/delete error handling; 66 E01 tests. |
| E02.1 Home continuity | Unchanged focus queries **1→0**, layout switch **1→0**, loaded pages/scroll kept; dirty reload preserves loaded page count + scroll (clamped); pull refresh resets; append guard; Profiler: unchanged focus 1→0 commits, layout 2→1, rows 20→40; same-method baseline harness. |
| E02.2 Detail previous frame | Old frame stays + top thin progress; arrival replaces; first load loading; error+retry; edit return in place; stale requests guarded; actions disabled while target mismatch; full-screen loading commits on switch/edit-return **1→0**; DB calls unchanged (2 per focus); 15 tests. |
| E03.1 Discovery query/cache | Filter change SQL **5→3**, tag calls **1→0**, word-freq recomputes **1→0**; filter→result median **2.0→~0.67 ms**; cloud independent of filters, single 「近 30 天关键词」 title; revision+local-day cache, midnight/focus+AppState freshness; old rows kept; 33 discovery tests incl. real-SQL integration. |
| E03.2 Pagination slimming | SQL **4→3**, COUNT **1→0**, DB media rows **240→200** (≤10/diary in SQL); returned diary data identical; timing flat/not worse. |
| E03.3 Idle maintenance | Warm startup SQL **14→9**, first open **15→10**; startup DB-path median **0.454–0.521→0.052–0.058 ms** at 500 diaries; 5 maintenance ops still run once via `requestIdleCallback` (+InteractionManager fallback), orphans deleted, non-ok logged; timing + SQL evidence. |
| E04.1 Cold start | Navigation shell + HomeSkeleton on first frame (no full-screen 加载中); fonts & DB parallel; real cards use system fallback until fonts load then switch in place; 8s DB timeout only; failure/timeout error + 「重新尝试」; Web unchanged; idle maintenance preserved; retry + stale-attempt guards; 24 startup tests. |
| E05.1 Discovery virtualization | First pass **10 mounted**, settled **19 (max 20)** of 100 (baseline 100/100); unchanged rows with fresh objects **0 re-renders** (baseline 100/100); first-render harness **10.93→3.74 ms**; search fixed, header before rows, empty/error/refresh preserved; real VirtualizedList callback trajectory + archived baseline harness. |
| E05.2 Video posters | First missing-poster show 1 generate, remount 0 (baseline 2 mounts→2); concurrent requests 1; persisted deterministic poster + DB thumbnail; pick-time queue; failure fallback; cleanup on delete/remove/discard; backup cleanup; collision-safe hex names; bounded waits; no data-version false invalidation; 23 component + 18 editor + service/DB/storage/backup/detail tests. |
| E06.1 Visual tokens | Exact-keyed shared color/typography/spacing/radius/shadow tokens; UI literal audit zero across 29 files (incl. helper/constant rules); legacy exports preserved; shadow/alpha exact parity; 8 theme tests; review removed two hidden numeric helpers. |
| E06.2 Home icons | 4 header glyphs → shared View-drawn AppIcon (grid/layers/compass/settings), same 20×20 ink box + 40×40 buttons, state mapping timeline→grid / carousel→layers, actions/label intact; old glyphs 4→0 repo-wide; rendered real card/skeleton/empty tests. |
| E07.1 On this day | Local createdAt year/month/day matcher + full-store lightweight query; all matches sorted year desc then createdAt desc; 「那年今日」/`YYYY 年`/`N 篇`/「无标题」; both layouts above list; tap→Detail; focus + AppState overnight refresh + timezone-pinned tests; nested-scroll capped match list; responsive CarouselCard media height; shared tokens; 93 targeted tests. |

## Known limitations / follow-ups

- No simulator/device walkthrough or screen recording was possible in this CLI environment. Native rendering/layout and the real `react-native-view-shot` capture of a generated `VideoThumbnail` remain device-level checks; failure paths fall back safely. Plan files state this explicitly.
- Manual-walkthrough rows in the story matrices are covered by Jest/rendered structural tests, not a human device pass.
- A pre-existing diary-save edge (post-save `deleteDraft` rejection misreports as 保存失败) is recorded in `deferred-work.md`.
- `node:sqlite`-backed tests required raising `.nvmrc`/CI/engines to Node **22.13.0** (verified on 22.13.0 and local 25.9.0).
- `_bmad/` tooling config remains untracked as before the session; it was not committed.

## Commits (local, not pushed)

- `5681a86` chore(test): enable tsx Jest tests and add renderer typings
- `12941f9` docs: add UX performance plans, baseline evidence, and poster recon
- `2d5d249` feat(editor): show honest draft status and flush drafts on fallback triggers
- `dc65165` feat(detail): preserve previous diary frame while loading and add retry
- `cc61211` feat: complete continuity, discovery cache, startup, and poster build
- `18e2d00` feat: unify visual tokens and harden video poster lifecycle
- `8aa0f3a` feat: add on-this-day note, unify Home icons, and close token gaps
- `32891a9` fix(on-this-day): handle overnight resume, long match lists, and carousel fit

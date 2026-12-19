---
title: '那年今日：只在有旧日记时出现的一张安静纸条'
type: feature
ticket: 1
created: '2026-12-19'
status: in-review
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - src/screens/HomeScreen.tsx
  - src/services/database.ts
  - src/utils/date.ts
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-08, E07-REQ-09, E07-REQ-10, E07-REQ-11, E07-REQ-12, E07-REQ-13, E07-REQ-14, E07-REQ-15, E07-REQ-16, INV-3, INV-6, OKR-7

**Problem:** Home only shows the newest-first feed; old entries are never resurfaced naturally, even when a diary from an earlier year was written on today's local month/day.

**Approach:** Add a quiet 「那年今日」 section above the Home diary list when — and only when — a lightweight full-store local-date query + pure matcher finds earlier-year diaries with today's local month and day. List all matches by year newest first, then createdAt newest first; show the year, title or 无标题, and the count; tapping opens Detail. Recompute on Home focus (covers data changes and local date changes). Use shared tokens and no network/notifications/streaks.

## Boundaries & Constraints

**Always:** INV-3 — fully local, no network, no push/notifications, no streaks/targets/red dots. INV-6 — typecheck and tests green. Match by `createdAt` converted to the device's LOCAL year/month/day; only years earlier than the current local year. On Feb 29 match only Feb 29 diaries from earlier (leap) years and never crash. Find matches across the **whole diary store**, independent of Home pagination/cache. Preserve Home ordering, pagination, scroll position, cache behavior and both layouts. Section appears above the diary list only when matches exist. Use shared theme tokens (E06) for styling. Data changes (create/edit/delete/import) must be reflected on next Home focus; a local date change must be recomputed on the next focus. All matching entries are shown (no cap): order year desc, then createdAt desc. Display 「那年今日」, matched year as `YYYY 年`, diary title or 「无标题」, and `N 篇`. Keep no new page/settings toggle. Do not add DB tables/columns; a lightweight read query is allowed (explicit handoff exception to E02's no list re-query).

**Never:** No notifications, streak counts, goal prompts, badges, or network/AI. No new page or settings switch. No visual redesign of existing Home sections; no accessibility-only campaign. Do not replace the Home list or move it into the section; do not query `getDiariesPaginated` just to compute matches. Do not change existing date filters/detail/edit behavior.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E07-REQ-01 | match exists | earlier-year diary has today's local month/day | Home shows 「那年今日」 section above list | — |
| E07-REQ-02 | no match | none matching this local date | section not rendered at all | — |
| E07-REQ-03 | same-year only | only this year's same-date diary | excluded; section hidden | — |
| E07-REQ-04 | local date matching | entries at different times/years; ±1 day off | local month/day exact match; off-by-one excluded | DST/timezone-safe via local Date getters |
| E07-REQ-05 | content | matched diary with/without title | section title 「那年今日」 + matched `YYYY 年` + title or 「无标题」 | — |
| E07-REQ-06 | order | multiple years + multiple per year | all listed; year newest first, then createdAt newest first | — |
| E07-REQ-07 | tap | tap a matched entry | navigates to Detail with that diaryId | — |
| E07-REQ-08 | data changed | create/edit/delete/import changes match; refocus Home | section updated/removed | — |
| E07-REQ-09 | no side effects | code/network inspection | no notification/streak/network calls | — |
| E07-REQ-10 | leap day | today is Feb 29 (fake time), old Feb 29 entries + Feb 28 | only Feb 29 from earlier years; no crash | — |
| E07-REQ-11 | date change | local date advances; Home refocuses | matches recomputed for new local date | — |
| E07-REQ-12 | quietness | inspect section | no red dots, streak count, goal prompts | — |
| E07-REQ-13 | position | matches present | section is above the Home diary list | — |
| E07-REQ-14 | count | 3 matches | displays `3 篇` (matching count) | — |
| E07-REQ-15 | full store | 20+ newer diaries loaded in page + 1 old match outside page | old match still shown | — |
| E07-REQ-16 | token styling | inspect styles | all colors/spacing/typography from `src/theme` shared tokens (E06) | — |
| INV-3 | local only | offline | feature works from local data only | — |
| INV-6 | checks | done | typecheck + full tests pass | — |
| OKR-7 | scenario matrix | all above | shown iff old match; tap works; leap/cross-year boundaries pass | — |

</frozen-after-approval>

## Code Map

- `src/utils/date.ts` — existing local date helpers (`formatLocalDateKey`, `getDateRangeForKey`, etc.); add a pure OnThisDay matcher here or a new `src/utils/onThisDay.ts`. Matcher should take a list of lightweight `{ id, title, createdAt }` and a `now` date/timestamp (injectable) and return filtered + sorted matches + local year; use local `getFullYear/getMonth/getDate`, not UTC/ISO slicing.
- `src/services/database.ts` — add a lightweight full-store read, e.g. `getOnThisDayCandidates(): Promise<{id;title;createdAt}[]>` doing `SELECT id, title, createdAt FROM diaries` (only needed columns; no media/tags join); do not change the schema. Do not call `getDiariesPaginated` for this. E02.1's `getDiaryDataVersion` may be used to avoid extra reads, but not required; a local query per focus is allowed.
- `src/screens/HomeScreen.tsx` — after E02.1/E04/E06, Home owns the revision-based feed, startup skeleton gate, shared tokens/icons, navigation and two layouts. Add a separate focus-driven on-this-day refresh (request-sequence guarded); skip it until DB is ready (E04 startup context). Render `<OnThisDaySection ...>` above the diary list (above the layout branch so it works for both timeline and carousel), or as a list header if compatible with both; preserve list scroll/pagination and no-change-focus behavior. Tap → `navigation.navigate('Detail', { diaryId })`. On query error, fail quietly (log; no section change or leave previous) without disturbing the feed.
- New `src/components/OnThisDaySection.tsx` — styled with E06 theme tokens; title 「那年今日」 + count `N 篇`, list year + title/无标题, touch targets → onPress(id), testIDs; use no red dot/streak UI.
- Tests — new `tests/on-this-day.test.ts` (pure matcher: fake local dates, multiple matches, ordering, same-year exclusion, ±1 day, Feb 29, cross-year, date change, no match) + an integration test (Home/section: hidden without matches, visible above list with title/year/count/无标题, tap → Detail, full-store match beyond loaded page, refocus after data/date change, tokens usage). Mock database/navigation where needed.
- `src/theme/index.ts` has E06 tokens; don't add hardcoded style literals.

## Tasks & Acceptance

**Execution:**
- [x] `src/utils/onThisDay.ts` (new, or in date.ts) — pure local matcher/sorter with injectable `now`; leap-day and year-boundary handling; return matched entries sorted year desc then createdAt desc. Add `getOnThisDayMatches`/labels helpers as useful.
- [x] `src/services/database.ts` — lightweight full-store candidate query selecting only `id, title, createdAt`; no pagination limit, no changes to existing queries.
- [x] `src/components/OnThisDaySection.tsx` (new) — quiet themed card/list: title, count (`N 篇`), year (`YYYY 年`), title or 无标题, tap callback; hidden by parent when empty; stable testIDs; no dots/streaks/targets.
- [x] `src/screens/HomeScreen.tsx` — load/recompute via focus effect (including date changes) with a stale-response guard; wire section above the diary list for both layouts; keep E02.1 feed cache/scroll/pagination, E04 startup gating, and E06 icons/tokens intact; tapping opens the right Detail.
- [x] Tests — pure matcher coverage of all boundary rows + a focused component/integration probe for section visibility, order/count/content, tap, full-store beyond pagination, refocus after data/date change, and token usage (no hardcoded style literals).
- [x] Run checks and record the evidence in Implementation Notes.

**Acceptance Criteria:**
- E07-REQ-01..16 / INV-3 / OKR-7: every matrix row passes; section appears only with earlier-year local month/day matches, lists all sorted entries with year/title/count, tap works, and Home feed behavior is unchanged.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.
- No notifications/network/streak/red dot code introduced.

## Implementation Notes

**Status: implemented, in review (2026-12-19; task-12).** No commit, no ticket markdown, no schema/DB-column change, no network/notification/streak code.

### What landed

- **`src/utils/onThisDay.ts` (new)** — pure local matcher/sorter. `getOnThisDayMatches(candidates, now?: Date | number)` → `{ localYear, localMonth, localDay, matches }`; each match is `{ id, title, createdAt, year }`. Match = local `getMonth()`/`getDate()` equal to `now` and local `getFullYear()` strictly earlier; timestamps parsed with local `new Date(ts)` getters only. All matches kept, sorted **year desc → createdAt desc → id** (stable). Feb 29 needs no special case (non-leap Feb 29 normalizes to Mar 1 and never matches); NaN timestamps/now are ignored safely. Labels: `getOnThisDayYearLabel` → `YYYY 年`, `getOnThisDayCountLabel` → `N 篇`, `getOnThisDayTitle` → title or `无标题`; constants `ON_THIS_DAY_TITLE` / `ON_THIS_DAY_UNTITLED`.
- **`src/services/database.ts`** — added `getOnThisDayCandidates()`: `SELECT id, title, createdAt FROM diaries ORDER BY createdAt DESC`. No LIMIT/OFFSET, no JOIN/media/tags, read-only, does not bump `diaryDataVersion`, does not call `getDiariesPaginated`. (Only change: type import + this block.)
- **`src/hooks/useOnThisDay.ts` (new)** — separate focus-driven loader used by Home: `useOnThisDayMatches(databaseReady)`. Every focus runs the lightweight candidate query and recomputes with `new Date()`; skips entirely until DB-ready; clears matches when DB goes not-ready; monotonic request-sequence guard + blur cleanup invalidation; errors are logged (`Failed to load on-this-day diaries:`) and previous matches are kept (first failure renders nothing) without touching the feed. Result equality is guarded before `setState`, so an unchanged refocus adds **0 Home commits** (keeps E02.1 `home-render-count` green). Never calls `getDiariesPaginated`.
- **`src/components/OnThisDaySection.tsx` (new)** — quiet note: 「那年今日」 + `N 篇`; one row per match showing `YYYY 年` + title or 「无标题」; all matches listed (no cap); tap → `onPress(diaryId)`; returns null for empty matches too. Colors/fonts/sizes/line-heights/spacing/radius/shadow come only from `src/theme`; E04.1 font fallback via `useAppStartup` (system font until loaded). No icons/dots/streaks/targets. testIDs: `on-this-day-section`, `-heading`, `-count`, `-row-<id>`, `-year-<id>`, `-entry-title-<id>`.
- **`src/screens/HomeScreen.tsx`** — `const onThisDayMatches = useOnThisDayMatches(databaseReady)`; when non-empty renders `<OnThisDaySection matches={…} onPress={(diaryId) => navigation.navigate('Detail', { diaryId })} />` as a **sibling above the layout branch** (before the timeline/carousel FlatList), so both layouts share it and list data/scroll/pagination are untouched. E06.2 `AppIcon` header and E04 skeleton gating unchanged.
- **Existing Home tests** — authorized mock update: `getOnThisDayCandidates: jest.fn(async () => [])` added to `home-continuity`, `home-icons`, `home-render-count`, `startup-app`, `startup-card-fonts`, `startup-home` (all other behavior/assertions untouched). They pass unchanged, including `home-render-count`'s 0-commit no-change-focus check.

### Tests added

| File | Tests | Coverage |
|---|---|---|
| `tests/on-this-day.test.ts` | 28 | pure matcher: match/no-match, same-year + future excluded, ±1 day, local-vs-UTC, cross-year, Feb 29 (leap + non-leap), multi-year order + 30-entry no-cap, date-change recompute, NaN robustness, labels/无标题 |
| `tests/on-this-day-database.test.ts` | 4 | real SQL via `node:sqlite`: only 3 columns, no LIMIT/JOIN, 26 rows incl. a match beyond page 0, empty store, read-only + no data-version bump |
| `tests/on-this-day.integration.test.tsx` | 23 | section content/order/tap/empty; theme token values + source audit + font fallback; real hook + matcher harness: visibility, full store, ordering, Feb 29, data-change refocus, date-change refocus, DB-ready gating, stale-response guard both orders, quiet failure, no-change-focus 0 commits, static no-network/no-notification/no-red-dot |
| `tests/on-this-day-home.test.tsx` | 12 | real Home: timeline + carousel/toggle placement above list, E06.2 icons intact, tap → Detail, full store beyond loaded page, data-change refocus, date-change refocus with 0 list re-query, DB-ready gating, E02.1 scroll/pagination preservation, candidate error isolation, Home-level stale-response guard |

Also `tests/theme-tokens.test.ts` (8 tests) automatically scans the new `OnThisDaySection.tsx` and passes with zero violations.

### Verification evidence (exact, final tree)

- `npx jest tests/on-this-day.test.ts tests/on-this-day-database.test.ts tests/on-this-day.integration.test.tsx tests/on-this-day-home.test.tsx tests/theme-tokens.test.ts --runInBand` → **5 suites, 75/75 pass** (28 + 4 + 23 + 12 + 8).
- `npx jest tests/home-continuity.test.tsx tests/home-icons.test.tsx tests/home-render-count.test.tsx tests/startup-app.test.tsx tests/startup-card-fonts.test.tsx tests/startup-home.test.tsx --runInBand` → **6 suites, 48/48 pass**.
- `npm test -- --ci --runInBand` → **38 suites, 453/453 pass**.
- `npx tsc --noEmit` (same as `npm run typecheck`) → exit 0.
- `npm run lint -- --max-warnings=0` (whole repo) → exit 0; also `npx eslint --max-warnings=0` on all 15 touched/added TS/TSX files → exit 0.
- `npm run format:check` (whole repo) → exit 0; also `npx prettier --check` on the same 15 files → exit 0.

### Trace notes

- E07-REQ-01/02/03/04: matcher + Home visibility tests; E07-REQ-05/14: section content/count tests; E07-REQ-06: ordering tests (pure + Home); E07-REQ-07: component tap + Home `navigate('Detail', { diaryId })`; E07-REQ-08/11: hook harness + Home data/date refocus; E07-REQ-09/12: static source checks + rendered text check; E07-REQ-10: matcher + hook Feb 29; E07-REQ-13: Home section-above-list (timeline + carousel); E07-REQ-15: DB + Home beyond-page; E07-REQ-16: runtime token assertions + source audit; INV-3: local-only static/SQL checks; INV-6: all checks above.
- Ambiguity note: no manual device walkthrough was performed (CLI-only environment); behavior is covered by the component/hook/Home tests above.

## Plan Change Log

- 2026-12-19 — Implementation detail (no frozen-intent change): focus loading is encapsulated in a new `src/hooks/useOnThisDay.ts` (`useOnThisDayMatches`) so Home keeps a one-line integration and E02.1's focus effect is untouched; `getOnThisDayMatches` additionally returns `localMonth` / `localDay` next to `localYear` and has an id tie-break for deterministic ordering; an equality guard avoids Home commits when a refocus yields identical matches.

## Review Triage Log

## Design Notes

- **Local date, not UTC.** For a timestamp, use `const d = new Date(ts); d.getFullYear(); d.getMonth(); d.getDate()`. For "today", construct from `now` (default `new Date()`); inject `now` in the pure matcher for fake-time tests. Local year comparison is `diaryYear < todayYear`; month/day must both equal. Feb 29 needs no special-case beyond matching month/day and year<today; a Feb 29 local date can only come from a leap year (still add a safe test).
- **Sorting.** `year = localYear(createdAt)`; sort by `year desc`, then `createdAt desc` when years tie. Keep every match. Return/compute `year` for display with `YYYY 年`, count with `${matches.length} 篇`.
- **Full store, low cost.** `SELECT id, title, createdAt FROM diaries ORDER BY createdAt DESC` (or no order) is tiny and does not join media/tags; it is not the diary list query E02 prohibits. Filter in JS with the pure matcher. Run this query on Home focus; skip while DB isn't ready; guard with a sequence id so an older response can't replace newer. Local date is recomputed on every focus.
- **Placement.** Render the section as a sibling above the conditional FlatList (so both timeline and carousel layouts show it identically and the list's scroll offset/pagination state is untouched). Only render when matches.length > 0. If a past query errored, keep previous matches or none and do not break the feed; log quietly.
- **Focus triggers.** A separate `useFocusEffect` (or a callback from the existing one) that fires on every focus, independent of E02.1's revision check, handles data updates and date changes. Skip until startup DB-ready. Avoid causing a `getDiariesPaginated` call.
- **Styling.** Use E06 shared theme tokens only (colors/spacing/typography/radius/shadow). Keep it visually quiet: no icons/badges needed, just title + count + rows. Ensure `testID`s identify section, count, year, title, and rows for tests.
- **Section sizing.** All matches must be listed. Do not cap to the first match. The list remains a sibling; if there are many matches it may take vertical space above the list — acceptable per ticket.

## Verification

**Commands:**
- `npx jest tests/on-this-day.test.ts tests/on-this-day.integration.test.tsx --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Create an entry dated last year today → Home shows 「那年今日」, year, title or 无标题, count; tap opens Detail. Change its date to yesterday → section disappears on return. With only this year's today → no section. Set device date to Feb 29 → only old Feb 29 matches. No network/notification/red-dot UI.

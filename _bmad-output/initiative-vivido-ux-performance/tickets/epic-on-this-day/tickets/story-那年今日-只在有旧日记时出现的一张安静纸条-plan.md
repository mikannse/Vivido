---
title: '那年今日：只在有旧日记时出现的一张安静纸条'
type: feature
ticket: 1
created: '2026-12-19'
status: in-progress
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: low
review: ''
review_source: ''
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
- [ ] `src/utils/onThisDay.ts` (new, or in date.ts) — pure local matcher/sorter with injectable `now`; leap-day and year-boundary handling; return matched entries sorted year desc then createdAt desc. Add `getOnThisDayMatches`/labels helpers as useful.
- [ ] `src/services/database.ts` — lightweight full-store candidate query selecting only `id, title, createdAt`; no pagination limit, no changes to existing queries.
- [ ] `src/components/OnThisDaySection.tsx` (new) — quiet themed card/list: title, count (`N 篇`), year (`YYYY 年`), title or 无标题, tap callback; hidden by parent when empty; stable testIDs; no dots/streaks/targets.
- [ ] `src/screens/HomeScreen.tsx` — load/recompute via focus effect (including date changes) with a stale-response guard; wire section above the diary list for both layouts; keep E02.1 feed cache/scroll/pagination, E04 startup gating, and E06 icons/tokens intact; tapping opens the right Detail.
- [ ] Tests — pure matcher coverage of all boundary rows + a focused component/integration probe for section visibility, order/count/content, tap, full-store beyond pagination, refocus after data/date change, and token usage (no hardcoded style literals).
- [ ] Run checks and record the evidence in Implementation Notes.

**Acceptance Criteria:**
- E07-REQ-01..16 / INV-3 / OKR-7: every matrix row passes; section appears only with earlier-year local month/day matches, lists all sorted entries with year/title/count, tap works, and Home feed behavior is unchanged.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.
- No notifications/network/streak/red dot code introduced.

## Implementation Notes

## Plan Change Log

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

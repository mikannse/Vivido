---
title: '回顾岛长列表按需渲染：滚到哪画到哪'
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
  - src/screens/DiscoveryScreen.tsx
  - src/hooks/useDiscovery.ts
  - src/components/EmptyDiscovery.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E05-REQ-01, E05-REQ-02, E05-REQ-03, E05-REQ-04, E05-REQ-05, INV-5, INV-6, OKR-5

**Problem:** Discovery renders all result rows with `ScrollView` + `diaries.map`; with 100+ results every row is mounted at once and each row is an inline closure, so filter changes re-render all rows. Scrolling a long result list gets heavier the more results there are.

**Approach:** Move the result list into a virtualized `FlatList` with the search bar fixed above it and the filter/tag/word-cloud sections as the list header. Extract the row into a `React.memo` component with value-based comparison (new object identities from queries must not defeat memo) and stable callbacks. Preserve every existing filter, empty state, error retry and navigation behavior.

## Boundaries & Constraints

**Always:** INV-5/INV-6 — record before/after measurements, typecheck + tests green. Keep search bar fixed at top; filter chips, month picker, active-filter pills, error retry, tags, word cloud all above the rows in the same order and scroll with the list. Keep all filter interactions and click-word→search behavior. Keep `EmptyDiscovery` unchanged when there are no results. Returning from Detail must keep results (existing screen state). No pagination/infinite scroll: all existing results are the data set. `initialNumToRender`/`windowSize`/`maxToRenderPerBatch` must keep the first-mount row count low (guidance: ≤20 mounted rows for a 100+ result list) while scrolling to the end can reveal every row.

**Never:** Do not add pagination or new search/filter UX. Do not redo result-card visuals or add a general component library. Do not change the word-cloud/query-cache behavior delivered by E03.1; if `useDiscovery` needs a stable callback or extra state (e.g. `rowKey`), keep it backwards compatible. Do not virtualize Home. No accessibility work.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E05-REQ-01 | large list mount | 100+ results | only rows near the viewport are mounted (first mount ≤20; verify mounted row count) | — |
| E05-REQ-02 | scroll to end | 100+ results | every result can be seen, count matches results, no missing/duplicate rows | — |
| E05-REQ-03 | header order | any results | search bar fixed above; filters/month/active pills/error/tags/word cloud appear before rows and remain operable | — |
| E05-REQ-04 | row memo | filter/state change that yields same row object *values* (new object identity) | unchanged rows do not re-render (render count stable) | — |
| E05-REQ-05 | empty | no results, with/without active filters | existing `EmptyDiscovery` type is rendered; header still visible | — |
| error/retry | query failure | `error` set | existing error card + 重试 stays above rows and works | — |
| return from detail | refocus | existing results present | results remain (no flash/clear) and scrolling/selection still works | — |
| INV-5 | measurement | before → after harness | baseline: 100/100 rows mounted. After: ≤20 mounted on first render; record exact count + render-count evidence | — |
| INV-6 | checks | done | typecheck + tests pass | — |
| OKR-5 | outcome | scroll / filter | mount count and re-renders drop vs baseline with all rows reachable | — |

</frozen-after-approval>

## Code Map

- `src/screens/DiscoveryScreen.tsx` — top: header/search input, then `ScrollView` with filters/month/active filters/error/tags/word cloud and `diaries.map` rows (~143-304). `hasActiveFilters`, `handleTagSearch`, month modal. Replace only the results container; keep search bar outside the list. Use `FlatList` with `ListHeaderComponent` for everything currently before the "日记" section, `ListEmptyComponent` for EmptyDiscovery, `ListFooterComponent` for bottom padding, `refreshControl` for pull-to-refresh, and `keyExtractor={item => item.id}`. Rows need the same press → `Detail` navigation and styles.
- New `src/components/DiscoveryRow.tsx` (suggested) — the row card currently inline (title, date, preview, tag dots); wrap in `React.memo` with an exported comparator comparing diary by value (id, title, content, createdAt, tags by id/name/color) and callbacks by identity. Screen passes a stable `onPress` (e.g. `useCallback` by id) and stable row props so memo actually works. Rows' testID e.g. `discovery-row-${id}` for tests.
- `src/hooks/useDiscovery.ts` — after E03.1, ensure the data array and handlers are as stable as practical; do not change query/cache logic. `hasActiveFilters` etc. remain screen-level.
- Tests — new `tests/discovery-virtualization.test.tsx`. `react-test-renderer` + FlatList in jest-expo: a probe showed FlatList renders `initialNumToRender` unique rows (`initialNumToRender=10` → 10 unique `renderItem` outputs / 20 matched nodes). Count unique `discovery-row-*` testIDs; optionally fire `onLayout`/`onScroll`/`onEndReached` or assert FlatList has virtualization props and `getItemLayout`/window settings. Test memo with `DiscoveryRow` directly or a render-count spy over two renders with new object values; assert `EmptyDiscovery`; assert header order via tree positions; assert `RefreshControl` still passed.
- Note: E06 (later) will tokenize styles; keep style values in the file as normal for now.

## Tasks & Acceptance

**Execution:**
- [ ] `src/components/DiscoveryRow.tsx` — extract the row with testIDs and `React.memo` + value-based comparator; props include diary, onPress; stable compare (do not compare `diary` by reference only). Keep current markup/styles/truncation/tag dots behavior.
- [ ] `src/screens/DiscoveryScreen.tsx` — replace ScrollView+map with a virtualized FlatList; move the existing top section into `ListHeaderComponent` (search stays fixed above), keep empty/retry/refresh/bottom padding; configure initial render/windowing (`initialNumToRender≈10`, `windowSize≈5–7`, `maxToRenderPerBatch≈10`, `removeClippedSubviews` where safe); pass stable onPress.
- [ ] `useDiscovery.ts` / row callbacks — only the minimal stability changes needed (e.g. a stable navigate-by-id callback); preserve E03.1 behavior and all cache tests.
- [ ] `tests/discovery-virtualization.test.tsx` — cover all matrix rows, especially first-mount unique row count ≤20, header before rows, no empty regression, memo render-count with fresh object identities, and all-results reachability (data set unchanged; can inspect FlatList data/keys and call renderItem for all).
- [ ] Record baseline 100/100 mounted → after unique mounted count and render counts in Implementation Notes.

**Acceptance Criteria:**
- E05-REQ-01..05 pass via tests + code inspection; 100+ results mount only near-viewport rows on first display; scrolling can reach all; top region stays before rows; unchanged rows skip re-render; empty state unchanged.
- OKR-5 / INV-5: baseline `100/100` rows mounted and `0` memoization vs after first-mount ≤20 unique rows (actual recorded) and unchanged-row render count 0 on repeated equivalent data.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- Use FlatList, not ScrollView. `ListHeaderComponent` should include the existing filter/controls/word-cloud markup (including the section title "日记" if it was above the empty state before). `ListEmptyComponent` = existing `EmptyDiscovery type=...` (and, if needed, the title). Set `keyboardShouldPersistTaps="handled"` so header controls remain tappable; `RefreshControl` keeps `refreshing={isLoading}` and `onRefresh={refresh}`.
- Memo comparator must ignore object identity: compare `prev.diary.id === next.diary.id`, title, content, createdAt, and tag id/name/color, plus callback equality. `searchDiaries` returns fresh objects on every fetch, so the shallow default would rerender every row. Provide `onPress` once per row id via stable callback (e.g. row calls `onPress(diary.id)`); avoid inline arrow props passed to memo children.
- Virtualization defaults in FlatList can still mount many rows if `windowSize=21`; choose a smaller window and `initialNumToRender` to satisfy the measured ≤20 initial target. Leave `getItemLayout` unset (variable row height) unless you can guarantee height; tests should not assume it.
- Row testIDs and FlatList testID make measurement deterministic: count unique `discovery-row-*` ids after initial render. Compare against baseline 100/100 rows from the ScrollView map. If testing scroll increments is unreliable in Jest, record the exact prop-level windowing configuration and verify `renderItem` over all 100 keys + the data length equals 100.
- Keep FlatList's `contentContainerStyle` for the old ScrollView `content` (flex: 1) and bottom padding to preserve empty-state centering as much as possible.

## Verification

**Commands:**
- `npx jest tests/discovery-virtualization.test.tsx --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Search/tags/time/month/word-cloud interactions still work; a 100+ result list shows a window of rows, scrolls to the last, filters update, empty state and retry remain; header is above the rows and search remains fixed.

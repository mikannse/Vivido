---
title: '回顾岛筛选不等待：旧结果先留，词云不重算'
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
  - src/hooks/useDiscovery.ts
  - src/screens/DiscoveryScreen.tsx
  - src/services/database.ts
  - src/utils/wordcloud.ts
  - src/components/WordCloud.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-01, E03-REQ-02, E03-REQ-03, E03-REQ-04, E03-REQ-05, E03-REQ-06, E03-REQ-07, E03-REQ-08, INV-4, INV-5, INV-6, OKR-3

**Problem:** Every Discovery filter/search change sends one query each for results, tags, and word frequency; the word-cloud query applies the active filters even though the product always defines it as the last 30 days of all diaries, and the screen shows three competing headings. Word-frequency recomputation on the JS thread dominates filter latency.

**Approach:** Decouple discovery loading: results fetch on filter/search changes while keeping the previous list until the new result arrives; tags fetch on focus only; word frequency is computed once for a 30-day window of all diaries and cached by diary data revision + local day, so filter changes reuse it. Show exactly one heading 「近 30 天关键词」.

## Boundaries & Constraints

**Always:** INV-4 — the word cloud always aggregates the last 30 days of all diaries, independent of search/tag/time/date/month filters and tag selection. INV-6 — typecheck and tests stay green. Keep search debounce (300 ms), result request ordering (latest wins), click-a-word → search, clear filters, time/month/date filters, tag multi-select (OR), error retry, and the existing word-cloud algorithm (tokens/stopwords/levels/Top 20) unchanged. First focus still loads data. When a filter/search changes, the current `diaries` stay rendered until the new result arrives; on success they are replaced. When Discovery regains focus, tags are re-fetched. After diary create/edit/delete/import, the next word-frequency request reflects the new content, including after midnight rollover of the 30-day window.

**Never:** Do not virtualize the result list here (E05). Do not redesign search/filter UX. Do not make word frequency depend on filters again. Do not add network/AI. Do not count a draft save as diary-content change. Do not add a new persistent store or schema; an in-memory cache is enough. Do not change wordcloud tokenization semantics.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-01 | filter/search change while request pending | list currently has old results | old rows remain visible until new results arrive | — |
| E03-REQ-02 | new results arrive | latest request resolves | shown list is replaced by new results | stale/older responses ignored |
| E03-REQ-03 | filter/search changes | any filter or search change | zero extra `getAllTags` calls | — |
| E03-REQ-04 | refocus | screen regains focus | `getAllTags` runs again; new tags visible | — |
| E03-REQ-05 | filter/search changes | cache valid for current data revision + day | zero `getWordFrequency` calls; cloud unchanged | — |
| E03-REQ-06 | content changed | diary created/edited/deleted/imported then next word-frequency request | new word frequency reflects changed content (data revision differs) | — |
| E03-REQ-07 | word cloud visible | has active filters or not | exactly one title node: 「近 30 天关键词」; no hidden/duplicate heading | — |
| E03-REQ-08 | word cloud with filters | active search/tag/time/date/month filters | cloud still includes all last-30-day diaries, unaffected by filters | — |
| INV-4 | 30-day boundary | diaries older than 30 days / newer than boundary | excluded; inside included | — |
| INV-5 | measurement | before → after same harness | filter change: 5 SQL calls → 3 (results only), tag calls 1 → 0, word-frequency recompute 1 → 0; record timings/counts | — |
| INV-6 | checks | done | typecheck + tests pass | — |
| OKR-3 | outcome | filter change | cache hit, results replace old list, all filters still work | error card + 重试 remains |

</frozen-after-approval>

## Code Map

- `src/hooks/useDiscovery.ts` — current `fetchData` (~69-121) runs `Promise.all([searchDiaries, getAllTags, getWordFrequency])`; debounce 300 ms (~54-67); filter setters (~127-169); `refresh` (~171-173). State `isLoading`, `error`, `diaries`, `tags`, `wordCloudData`; `fetchIdRef` guards stale results. Split into stable result/tag/word-freq paths; focus callback must not depend on filter state.
- `src/screens/DiscoveryScreen.tsx` — `useFocusEffect(useCallback(() => { refresh(); }, [refresh]))` (~74-78) currently reruns on filter changes because `refresh` changes; replace with a stable focus callback. Word-cloud block (~256-263) currently has three headings (`本月关键词`, hidden text, hint `wordCloudTitle`) and `wordCloudTitle = hasActiveFilters ? ...`. Replace with exactly one 「近 30 天关键词」 heading. Preserve `RefreshControl`, retry, search input, filter pills, month modal and row navigation.
- `src/services/database.ts` — `getWordFrequency` (~574-615) currently calls `buildDiscoveryWhereClause` with query/tags and builds a 30-day bound; change it to always select all diaries created in the last 30 days, with no filter arguments affecting it. Use the E02.1 `getDiaryDataVersion()` revision reader (already exported for Home) to key the cache; do NOT bump on draft writes. `searchDiaries` / `getAllTags` stay as they are.
- `src/utils/wordcloud.ts` — tokenizer/weights; don't change algorithms. Extract/move the Map → `WordFrequency[]` Top-20/level mapping if useful for tests; keep output semantics.
- `src/components/WordCloud.tsx` — display only; no heading changes inside unless needed. Top-20 is in the hook today.
- Tests — new `tests/discovery-cache.test.tsx` (hook/screen harness) and/or SQL-level tests. Mock `getAllTags` / `getWordFrequency` / `searchDiaries` and `getDiaryDataVersion` to assert call counts, deferred promises for old-results retention, and focus triggers. A small pure cache helper (key = revision + local day) is encouraged for boundary tests (midnight).

## Tasks & Acceptance

**Execution:**
- [ ] `src/services/database.ts` — make `getWordFrequency()` filter-independent (last 30 days of all diaries). Keep a deterministic start boundary and exclude future/old rows appropriately. If signature changes, update the single caller; don't leave misleading params. Add a revision-aware cache-key helper or local-day key if the hook shouldn't build it.
- [ ] `src/hooks/useDiscovery.ts` — split result loading from auxiliary loading: filter/search changes trigger only `searchDiaries` (keep old results until latest response, ignore stale); focus triggers tag reload + result refresh + a word-frequency “ensure” that only queries when the revision/day cache key is stale/invalid. Debounced query stays 300 ms. Expose stable focus handlers for the screen. Cache word frequency data (and Top-20 conversion) by data revision + local day; dedupe concurrent word-freq fetches. Preserve retry/refresh semantics and error handling.
- [ ] `src/screens/DiscoveryScreen.tsx` — wire the stable focus handler so focus reloads tags but filter changes don't; remove all alternate cloud titles and render exactly one 「近 30 天关键词」. Keep all controls and list rendering working.
- [ ] Tests — cover every matrix row and the baseline/after measurements: tag calls across filters/focus; word-freq calls across filters; content change → next request; date rollover cache invalidates; old results preserved during deferred fetch and replaced on arrival; stale response ignored; cloud ignores filters; single title; error/retry preserved.
- [ ] Run checks and record before→after counts in Implementation Notes (baseline numbers from `evidence/baseline-metrics.md`: 5 SQL / tag 1 / word-freq 1 per filter change).

**Acceptance Criteria:**
- E03-REQ-01..08 / INV-4: all matrix rows pass via tests.
- OKR-3 / INV-5: filter-change word-frequency recomputes = 0 when cache is valid, tag refetch on filter = 0, and result SQL drops from 5 to 3 calls; record the comparable measurement.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- **Triggers.** Filter/search (including debounced search) → result fetch only. Focus → tags fetch + result refresh + word-freq freshness check. Pull-to-refresh/retry → explicit refresh (results + tags + word-freq check). Ensure the focus callback is stable (refs or stable callbacks) so it does not rerun on filter changes; avoid double initial result requests.
- **Cache key.** `wordFreqKey = `${getDiaryDataVersion()}:${localDayKey}`` where `localDayKey` is local YYYY-MM-DD. Capture the key before the query. Only cache/set data if the key is still current, or always store under the captured key and re-check on the next freshness check. A cache hit does zero DB queries. If data changes mid-flight, the next ensure sees a new key and refetches. Draft writes never change the revision. The day key makes the window roll over at local midnight even if the screen stays mounted.
- **Old results.** Never clear `diaries` at request start; only replace after the latest request resolves. Keep `fetchIdRef` so a slow earlier response can't overwrite a newer filter's results. On error keep prior results and show the existing error card/重试.
- **Word cloud scope.** `getWordFrequency()` must not call `buildDiscoveryWhereClause` with query/tag/time/date/month. It is "all diaries with createdAt in the last 30 days" (same start-of-day window as the baseline implementation). Top-20/level mapping stays with raw frequency and the same thresholds.
- **Focus wiring.** A stable hook function (e.g. `handleFocus`) can be called from DiscoveryScreen's `useFocusEffect` whose callback depends only on that stable function; or the hook itself uses `useFocusEffect`. Either way filter changes must not re-run tag loading.
- **RefreshControl.** `isLoading` can reflect the result request; previous content still visible. Keep `refreshing={isLoading}` semantics as today.

## Verification

**Commands:**
- `npx jest tests/discovery-cache.test.tsx --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Discovery: change tags/search/filters → previous rows stay until the new ones arrive; tags do not reload, cloud does not recompute. Leave and return → tags refresh; edit/delete a recent diary then return → cloud reflects it. Only 「近 30 天关键词」 is shown and stays unchanged when filters change.

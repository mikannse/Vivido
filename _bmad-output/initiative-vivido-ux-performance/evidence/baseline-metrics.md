# Vivido UX / performance — baseline measurements

- Date: 2026-12-19 (Asia/Shanghai)
- Baseline revision: `9274c03315de30ddec950a181d73cb1c06d4c403`
- Harness: Jest (`jest-expo`) + Node 25.9.0 built-in `node:sqlite` in-memory database, using the
  real `src/services/database.ts` SQL. Seed: 500 diaries over ~10.4 days (the 20 newest diaries each
  have 12 media rows and a tag); 4 tags and tag links. Timings are in-process and relative only;
  query / row counts are the primary, reproducible signal. Raw log: `baseline-db.log`; harness:
  `baseline.measure.test.ts.txt` (archived here; run from `tests/` with `npx jest
  tests/_baseline.measure.test.ts.txt --runInBand --silent=false` if re-running the pre-change code).

## E03 — query and cache batch (INV-5)

| Metric | Baseline | How measured |
| --- | --- | --- |
| Startup SQL operations on an existing DB | 14 | `initDatabase()` after the schema exists |
| `PRAGMA integrity_check` during startup | 1 | same |
| Orphan-cleanup `DELETE`s during startup (`drafts`, `media`, `diary_tags` ×2) | 4 | same |
| Home page SQL calls (`getDiariesPaginated(20, 0)`) | 4 | 1 COUNT + 1 diaries page + 1 tags + 1 media |
| Home page `COUNT(*)` calls | 1 | same |
| Media rows fetched for 20 diaries (12 media each) | 240 (JS keeps 200; DB still scans/returns 240) | adapter row count on the media query |
| Home page median round time | 1.0 ms | 50 runs, in-process |
| Discovery filter change: SQL calls | 5 | searchDiaries (3) + getAllTags (1) + getWordFrequency (1) |
| Discovery filter change: word-frequency recomputes | 1 per filter/search change | code path `useDiscovery.fetchData` |
| Discovery word-frequency rows fetched for sample filter | 200 | `SELECT content FROM diaries …` |
| Discovery filter → result median | 2.0 ms | 5 runs, in-process |
| Discovery tag query count per filter/search change | 1 | `getAllTags()` inside `fetchData` |
| Word-cloud titles | 3 nodes (`本月关键词`, hidden text, hint) | `DiscoveryScreen.tsx` lines 258-260 at baseline |

## E02 — continuity baseline (from code inspection at baseline revision)

| Scenario | Baseline |
| --- | --- |
| Home regains focus with no data change | `useFocusEffect` calls `loadDiariesPage(0, true)` → 1 `getDiariesPaginated` query and resets loaded pages to 20 |
| Home layout switch timeline ↔ carousel | `useFocusEffect` depends on `layout`, so callback re-runs and calls `loadDiariesPage(0, true)` → 1 query |
| Detail loads another diary | `setLoading(true)` renders only full-screen `加载中...`; previous diary unmounted |
| Detail after returning from Editor | every focus calls `loadDiary`; `loading` becomes true → full-screen loading again |
| Detail failure | full-screen error with only 「返回」 (no retry) at baseline |

## E04 — cold-start baseline (from code inspection at baseline revision)

- `App.tsx` returns only a full-screen 「加载中...」 while `!isReady && !initError` or `!fontsLoaded`.
- The navigation shell and Home are not mounted until both `initDatabase()` and the three custom fonts
  finish. There is no skeleton and no startup timeout (8 s timeout was added by this initiative).
- `initDatabase` and `useFonts` start on mount; the previous 14-op startup path includes the
  integrity check and four cleanup deletes above.

## E05 — list and poster baseline

| Metric | Baseline | How determined |
| --- | --- | --- |
| Discovery result rows mounted on entry (100-result sample) | 100 / 100 | `ScrollView` + `diaries.map` in `DiscoveryScreen.tsx` |
| Row-level memoization | none | inline `<TouchableOpacity>` in the map |
| Card / Detail video poster generation | 1 `generateThumbnailsAsync` call per mount per view | `VideoPoster.tsx` effect has no stored-poster short circuit |
| Repeat mount with a stored `thumbnail` | stored thumbnail is preferred, so 0 calls, but no new poster is persisted for old videos | `VideoPoster.tsx` baseline effect |
| Newly picked video `thumbnail` | absent until first card/detail mount | `EditorScreen.pickImage` mapping |

## Existing checks (all green before changes)

- `npm run typecheck` — pass
- `npm test -- --ci` — 7 suites / 70 tests pass
- `npm run lint -- --max-warnings=0` — pass (0 warnings)

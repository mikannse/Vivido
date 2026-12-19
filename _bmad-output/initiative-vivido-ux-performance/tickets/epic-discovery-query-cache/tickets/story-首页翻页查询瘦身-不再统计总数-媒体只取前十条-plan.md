---
title: '首页翻页查询瘦身：不再统计总数，媒体只取前十条'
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
- [x] `src/services/database.ts` — remove COUNT and `total`; implement a SQL media query that returns only the first N rows per diary in deterministic `position, rowid` order; cap the effective limit at 10; keep tags and result shape.
- [x] `src/screens/HomeScreen.tsx` — verify the call site compiles with the new return shape (change only if needed). 无需改动：3 处调用都只解构 `{ diaries }`，从不读 `total`。
- [x] `tests/database-pagination.test.ts` — real-SQL tests for matrix rows: seeded 20 diaries with 12 media each and tags; capture SQL operations and incoming media row counts; assert no COUNT, ≤10 rows per diary from the DB, ordered results, tags intact, empty page; allow an isolated test for `mediaLimitPerDiary` cap.
- [x] Run checks and record the same-method before→after counts in Implementation Notes.

**Acceptance Criteria:**
- E03-REQ-09..11: no COUNT in the page path; DB returns ≤10 media rows per diary; tags and ordered media remain complete.
- OKR-3 / INV-5: record 4 → 3 SQL calls, 1 → 0 COUNT, 240 → 200 media rows fetched, and the page timings from the harness.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

### 改动摘要

- `src/services/database.ts` — `getDiariesPaginated`
  - 删除 `SELECT COUNT(*) as count FROM diaries` 与返回值 `total`；返回类型改为 `Promise<{ diaries: DiaryEntry[] }>`。空页短路保持原样：`{ diaries: [] }`，只执行 1 条日记页 SQL，不查标签 / 媒体。函数参数 `(limit, offset, mediaLimitPerDiary = 10)` 不变。
  - 媒体改为 SQL 内裁剪：CTE `ranked_media` 里取 `m.*, m.rowid AS mediaRowId, ROW_NUMBER() OVER (PARTITION BY m.diaryId ORDER BY m.position ASC, m.rowid ASC) AS rowNum`；外层 `WHERE rowNum <= ?`，只 `SELECT id, diaryId, type, uri, thumbnail, position ... ORDER BY diaryId ASC, position ASC, mediaRowId ASC`。JS 的 `rowNum <= mediaLimitPerDiary` 过滤已删除，Map 构造与字段映射保持原样；`position` 相同时由 `mediaRowId`（rowid）决定先后。
  - 新增 `MAX_MEDIA_PER_DIARY = 10` 与 `clampMediaLimitPerDiary()`：有效上限 = `min(max(floor(mediaLimitPerDiary), 0), 10)`（非有限数回落 10）；传给 SQL 的绑定值就是夹取后的值。
  - 标签查询 `getTagsForDiaries` 与标签顺序未改；搜索 / 词频 / 写入 / 其它函数未动；无 schema / 索引变更。
- `src/screens/HomeScreen.tsx` — **未编辑**（E02.1 的 patch 不受影响）：3 处调用都只解构 `{ diaries }`（`pageDiaries` / `newDiaries` / `freshDiaries`），不读 `total`；`PAGE_SIZE = 20` 与 `hasMore = diaries.length === PAGE_SIZE` 语义不变。`npm run typecheck` 与 Home 两条测试套通过验证调用兼容。
- `tests/database-pagination.test.ts`（新增，10 tests）— 用 `node:sqlite` 内存库 + mock `expo-sqlite` 执行真实 SQL；adapter 记录每条 SQL 的文本、参数、返回行数与返回行，因此 SQL 调用数 / COUNT / 媒体行数是 adapter 侧真实观察。覆盖 20 篇 × 12 媒体 + 标签、position 相同时的 rowid tie-break、<10 / 0 条媒体日记、limit/offset 分页、越界末页、空库、`mediaLimitPerDiary` 50→10 / 3 / 0 / 默认 10，以及日记页 / 媒体查询失败时错误原样抛出。
- `tests/database-data-version.test.ts` — 按 lead 协调**未由我编辑**；E02.1 已删掉其唯一的 `page.total` 断言（`total` 删除后仓库里唯一的旧引用）。

### Before → after（同 seed / 同 harness）

Harness：Jest + `node:sqlite` 内存库 + mock `expo-sqlite`（`getAllAsync` 记录 SQL 文本、参数、返回行数），seed = 20 篇日记 × 12 媒体 + 每篇 1 个标签（4 个标签），调用 `getDiariesPaginated(20, 0)`。Before 用同一 harness 在改代码前实跑；After 为本次实现。测量用临时 harness（2 个文件）在记录后已删除，下表是当次输出。

| 指标 | Before（改前，同 harness） | After（本次） |
| --- | --- | --- |
| SQL 调用数 / 一页 | **4** = COUNT + 日记页 + 标签 + 媒体 | **3** = 日记页 + 标签 + 媒体 |
| 含 `COUNT(*)` 的 SQL | **1** | **0** |
| DB 媒体查询返回行数（20 × 12 表数据 = 240） | **240**（每篇最多 12） | **200**（每篇最多 10） |
| JS 保留 / 返回的媒体 | 200 | 200（每篇前 10 条，顺序不变） |
| 返回 diaries 摘要（JSON FNV 哈希:长度） | `ac7c44bd:22911` | `ac7c44bd:22911`（逐字节一致） |
| 中位页耗时（50 runs，in-process `performance.now`） | 1 ms（3 次：1 / 1 / 1；min 0，max 4 / 1 / 1） | 1 ms（3 次：1 / 1 / 1；min 0，max 1） |
| HR-time A/B（300 次交错，旧实现副本 vs 新实现） | 中位 0.5598 / 0.5972 / 0.5593 ms；均值 0.5809 / 0.6986 / 0.5835 ms | 中位 0.5549 / 0.5949 / 0.5524 ms；均值 0.5756 / 0.7059 / 0.5653 ms |

说明：20 篇的内存库数据量很小，`performance.now()` 的毫秒中位已到分辨率下限，A/B 的均值在噪声内（3 次中 2 次略低、1 次略高）；中位 3 次均持平或略低 → 按「down / not worse」记为**不劣于改前**。确定的收益是少 1 次 DB 往返、少 60 行跨 adapter 边界（多出的 40 行在 SQL 里就被裁掉），且返回 diaries 完全一致；计数是可复现主信号，耗时仅是同机相对参考。

### Checks（实际运行）

- `npx jest tests/database-pagination.test.ts --runInBand` → **10 passed / 10**（Time 0.153 s）
- `npm run typecheck` → exit 0
- `npm test -- --ci` → **17 suites / 222 tests passed**（Time 1.241 s；删掉临时测量 harness 后的最终全量）
- `npm run lint -- --max-warnings=0` → exit 0（另单独 eslint 过我改的 2 个文件，0 warning）
- `npm run format:check` → All matched files use Prettier code style!
- 相关回归（全量运行内）：`database-data-version.test.ts`、`home-continuity.test.tsx`、`home-render-count.test.tsx` 均通过；调 `total` 的旧断言已由 E02.1 移除，类型检查通过。

### 测试与矩阵映射

- E03-REQ-09 → 「20 篇 × 12 媒体：3 次 SQL、0 次 COUNT(*)、DB 只返回 200 条媒体（每篇 10 条）」：断言 3 条 `getAllAsync`、无 `COUNT(*)`、SQL 文本与参数（`[20, 0]` 等）、`Object.keys(page) === ['diaries']` 且无 `total`。
- E03-REQ-10 → 同测试断言 adapter 媒体查询 `rows === 200`、按 `diaryId` 分组每篇 10（表内实际 240）；「传入 50 仍只取 10 条/篇」断言 SQL 绑定上限 = 10。
- E03-REQ-11 → 「媒体按 position ASC, rowid ASC 排序…」校验 DB 返回行序与 JS 结果序（含同 position 的 rowid tie-break、内部列不外泄）；「少于 10 条…」校验短媒体 / 空媒体 / 空标签 / 日记字段完整；「20 篇 × 12 媒体」校验每篇仍拿到前 10 条与原顺序、标签仍在。
- page boundary → 「limit 20、offset 0/20/40…offset 60」校验每页 ID 与媒体量、页间无重复、越界只 1 条 SQL 且 `{ diaries: [] }`；「空库」校验 `{ diaries: [] }` + 1 条 SQL + 无 tags / media 查询。
- INV-5 / OKR-3 → 上表 before→after；`tests/database-pagination.test.ts` 把 after 的 3 / 0 / 200 固化为断言；返回 diaries 摘要 before = after。
- 错误处理 → 「日记页查询失败…」「媒体查询失败…」均 `rejects.toThrow('mock db failure')`，不吞错、不返回缺媒体的半成品。
- cap → 「传入 50…」「传入 3…」「传入 0…默认 10」覆盖 `mediaLimitPerDiary`。

### 残余 / 风险

- SQLite 内部仍需对页内候选媒体行算 `ROW_NUMBER()`（窗口函数不能只算 10 行）；计划要求的是「DB 返回给 app 的行」每篇不超过 10，已满足（240 → 200）。为不改 schema 未加索引；20 × 12 小页的页耗时基本持平。
- `mediaLimitPerDiary` 语义收紧：>10 一律夹到 10；`0` 返回空媒体；`NaN` / `Infinity` 回落 10。当前唯一调用方 Home 不传第三个参数（默认 10），行为不变。
- `total` 已从返回值删除：仓库内无其它调用方（Home 3 处只解构 `diaries`；`tests/database-data-version.test.ts` 旧断言已由 E02.1 删除）。若有仓库外消费者读 `total` 会受影响。
- 验证为 Jest + `node:sqlite` 内存库自动化测试，未做真机 / 模拟器手工走查。
- 未触碰 Discovery / Editor / Detail、HomeScreen、E02.1 测试、ticket markdown 或 `_bmad/` 配置；临时测量 harness 已删除。

## Plan Change Log

- 2026-12-19：实施完成。未改范围 / 验收 / 边界；勾选任务、补 Implementation Notes 与 before→after 证据，状态置 in-review。

## Review Triage Log

- **2026-12-19 review pass (quick):** no findings. Reviewer verified COUNT removal, SQL-only media cap, deterministic position/rowid ordering, tag/empty/error paths, Home caller compatibility, and real-SQL matrix coverage; before→after counts were recorded in Implementation Notes.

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

---
title: '回顾岛筛选不等待：旧结果先留，词云不重算'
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
- [x] `src/services/database.ts` — make `getWordFrequency()` filter-independent (last 30 days of all diaries). Keep a deterministic start boundary and exclude future/old rows appropriately. If signature changes, update the single caller; don't leave misleading params. Add a revision-aware cache-key helper or local-day key if the hook shouldn't build it.
- [x] `src/hooks/useDiscovery.ts` — split result loading from auxiliary loading: filter/search changes trigger only `searchDiaries` (keep old results until latest response, ignore stale); focus triggers tag reload + result refresh + a word-frequency “ensure” that only queries when the revision/day cache key is stale/invalid. Debounced query stays 300 ms. Expose stable focus handlers for the screen. Cache word frequency data (and Top-20 conversion) by data revision + local day; dedupe concurrent word-freq fetches. Preserve retry/refresh semantics and error handling.
- [x] `src/screens/DiscoveryScreen.tsx` — wire the stable focus handler so focus reloads tags but filter changes don't; remove all alternate cloud titles and render exactly one 「近 30 天关键词」. Keep all controls and list rendering working.
- [x] Tests — cover every matrix row and the baseline/after measurements: tag calls across filters/focus; word-freq calls across filters; content change → next request; date rollover cache invalidates; old results preserved during deferred fetch and replaced on arrival; stale response ignored; cloud ignores filters; single title; error/retry preserved.
- [x] Run checks and record before→after counts in Implementation Notes (baseline numbers from `evidence/baseline-metrics.md`: 5 SQL / tag 1 / word-freq 1 per filter change).

**Acceptance Criteria:**
- E03-REQ-01..08 / INV-4: all matrix rows pass via tests.
- OKR-3 / INV-5: filter-change word-frequency recomputes = 0 when cache is valid, tag refetch on filter = 0, and result SQL drops from 5 to 3 calls; record the comparable measurement.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

### 改动摘要

- `src/services/database.ts`
  - `getWordFrequency()` 去掉全部筛选参数，只查 `createdAt >= 窗口起点 AND createdAt <= 窗口终点` 的「近 30 天全部日记」；新增并导出 `getWordFrequencyWindow(now)`：起点 = `now - 30 天` 所在本地自然日 00:00（基线同口径）；**终点 = `now` 所在本地自然日 23:59:59.999**（review 修正：窗口是本地自然日的纯函数，同一天任何时刻都相同，与只含日期的缓存键一致；基线只有下界 → 按「当天结束」补上界，明天及以后仍排除，自然日滚动后进入窗口）。不再走 `buildDiscoveryWhereClause`，删掉仅它使用的 `DiscoveryWhereOptions` / `options` 分支（`searchDiaries` 的查询/筛选行为未变）。
  - 缓存版本直接用 E02.1 的 `getDiaryDataVersion()`；未新增任何 bump（草稿写入仍不 bump），无新 schema / 持久化。
- `src/utils/wordcloud.ts`：新增 `buildWordCloudData()`，把原在 hook 里的「Map → Top 20 + 1–5 级」映射原样搬出（`raw >= 1`、按 `weighted` 排序、`raw / maxRaw` 阈值 0.8 / 0.6 / 0.4 / 0.2 不变）；分词 / 停用词 / 权重算法未动。
- `src/hooks/useDiscovery.ts`
  - 拆三条路径：`loadResults`（筛选 / 防抖搜索变化 → 只调 `searchDiaries`，请求开始不清空 `diaries`，结果序号 latest-wins）、`loadTags`（聚焦 / 显式刷新 / 重试，独立序号守卫）、`ensureWordFrequency`（聚焦 / 显式刷新 / 重试 **以及每次筛选 / 搜索变化**——review 修正：缓存命中时只是 no-op（0 次 `getWordFrequency`），只有数据版本或本地自然日变了才重算；因此屏幕一直聚焦跨过零点后改筛选也能换到新窗口）。
  - 缓存键 `buildWordFrequencyCacheKey(revision, now)`：`revision` + 本地 `YYYY-MM-DD`（`formatLocalDateKey(now)`）；模块级内存 `Map`（只保留最近 4 键）+ 同键 in-flight Promise 去重；失败不写缓存。
  - `ensureWordFrequency` 是「以当前键为准」的循环（review 修正）：请求返回时键已变（版本 / 自然日）→ 旧结果不写回，立即对新键继续 ensure（成功就补算新键；旧键失败也不会被吞掉）。错误只在「当前键」上暴露：新键也失败 → 错误卡 + 重试；旧键失败但新键成功 → 不显示错误。
  - 导出稳定 `handleFocus`（= 结果 + 标签 + 词频 ensure）；`refresh` 仍未变（用于 RefreshControl `onRefresh` 与「重试」）。首次挂载由 `handleFocus` 统一加载、筛选 effect 首帧跳过 → 无重复初始请求。
  - 错误拆成 result / tags / word-freq 三个标志，任一失败仍暴露原有 `error: '加载数据失败'`；各自成功时清除。pending 与失败时旧 `diaries` / `tags` / `wordCloudData` 都不清空。`isLoading` 仍只反映结果请求（`refreshing={isLoading}` 语义不变）。
- `src/screens/DiscoveryScreen.tsx`：`useFocusEffect` 只依赖稳定的 `handleFocus`（筛选变化不再重跑 focus）；删除 `wordCloudTitle`、隐藏文本与「本月关键词 / 筛选结果关键词」，词云区只剩一个 `sectionTitle`「近 30 天关键词」；其余控件、月份 modal、错误卡 / 重试、行导航不变。

### Before → after（一次筛选变化，同口径）

| 指标 | Before（`evidence/baseline-metrics.md`，baseline 9274c03） | After（本次） | 证据 |
| --- | --- | --- | --- |
| SQL 次数 / 筛选变化 | **5** = searchDiaries 3 + getAllTags 1 + getWordFrequency 1 | **3** = searchDiaries 3，标签 0，词频 0 | `tests/discovery-word-frequency.test.ts`（500 篇同数据集：initial 5 → filter change 3）；`tests/discovery-cache.test.tsx`（search +1 / tags +0 / word-freq +0） |
| `getAllTags` 调用 / 筛选变化 | 1 | **0**（仅 focus / refresh / retry 各 1） | `tests/discovery-cache.test.tsx` |
| `getWordFrequency` 调用 / 筛选变化 | 1（并重算 JS 词频） | **0**（缓存命中；仅数据版本或自然日变化后的下一次 focus / 筛选变化才 1） | `tests/discovery-cache.test.tsx`、`tests/discovery-word-frequency.test.ts` |
| 筛选 → 结果中位耗时（5 runs，in-process） | 2.00 ms（5 次 SQL 的 Promise.all） | **0.67–0.76 ms**（3 次 SQL，仅 `searchDiaries`） | `tests/discovery-word-frequency.test.ts` 的 `[E03.1 after]` 日志；同机 5 查询组合复测 1.87–2.18 ms，与基线 2.00 ms 对齐（可比性自检） |
| 词频重算耗时（真实 `getWordFrequency`，500 篇同 seed） | `wordFrequency only 0.00 ms` / 读 **200** 行（`evidence/baseline-metrics.md`：`performance.now()` 单次 + `toFixed(2)`，0.00 是四舍五入后的显示（<0.005 ms），不是零耗时；基线按筛选只读 200 行） | `wordFrequency only` 中位 **1.01–1.12 ms**（25 runs）/ 读 **500** 行；hook 重算路径 `getWordFrequency + buildWordCloudData` 中位 **0.99–1.03 ms**；每次筛选变化的重算次数 1 → 0 | `tests/discovery-word-frequency.test.ts` 的 `[E03.1 after]` 日志（`process.hrtime.bigint`） |
| 初始聚焦 | search 1 + tags 1 + word-freq 1 = 5 SQL | 同左（5 SQL；词频只算一次） | 同上两个测试文件 |
| 无内容变化的重新聚焦 | tags 1 + search 1 + word-freq 1（5 SQL） | tags 1 + search 1 + word-freq **0**（4 SQL；缓存命中） | `tests/discovery-cache.test.tsx` |
| 词云标题节点 | 3（本月关键词 / 隐藏文本 / hint） | **1**：「近 30 天关键词」 | `tests/discovery-cache.test.tsx`（`countExact === 1`，无另两个标题） |

补充：词云固定全量口径后，一次**重算**会扫描窗口内全部 500 篇（基线按筛选只读 200 行，2.5× 行数）；但筛选变化不再触发重算（0 次），只在数据版本 / 自然日变化后重算一次。计数是主信号，耗时是同机同 harness（Jest + node:sqlite 内存库、500 篇 / 20 篇带 12 媒体 / 4 标签）的相对值：基线 word-frequency 计时为**单次** `performance.now().toFixed(2)`（0.00 ms 是 `toFixed(2)` 舍入后的显示（<0.005 ms）、无中位数，1 次读完 200 行）；After 为 25 次 `process.hrtime.bigint()` 中位数、读 500 行，hook 重算路径不含 React 状态调度开销。基线为 `0.00 ms` 与 After 的 `1.0+ ms` **不可直接相减**（行数 200→500、精度/采样不同）；验收主依据是计数与「筛选 0 重算」。

### Checks（review 第二轮后实际运行）

- `npx jest tests/discovery-cache.test.tsx --runInBand` → 22 passed / 22
- `npx jest tests/discovery-cache-integration.test.tsx --runInBand` → 3 passed / 3
- `npx jest tests/discovery-word-frequency.test.ts --runInBand` → 8 passed / 8
- `npx jest tests/wordcloud.test.ts --runInBand` → 12 passed / 12
- `npm run typecheck` → exit 0
- `npm test -- --ci` → 21 suites / **246** tests passed（其他 story 已收尾后的全量运行）
- `npm run lint -- --max-warnings=0` → exit 0（0 warnings）
- `npm run format:check` → All matched files use Prettier code style!
- **Node 版本**：SQL 层与集成测试使用 `node:sqlite`；仓库已把 `.nvmrc` / CI / `engines` 对齐到 **Node 22.13.0**。本轮本地命令在 Node v25.9.0 下通过；Lead 已在 Node 22.13.0 下验证三个 SQLite 测试套件通过（本机未安装 22.13，未复跑）。

### 测试与矩阵映射

- 新增 `tests/discovery-cache.test.tsx`（22）：首焦与单一标题；筛选 + 搜索词 pending 旧结果保留 / 到达替换；过期响应忽略；标签只在 focus / refresh / retry 重拉；词频缓存（筛选 0 调用、版本变化重算、跨零点重算、**屏幕一直聚焦跨零点仅改筛选 / 搜索也重算**、mid-flight 版本变化自动 re-ensure、并发去重、卸载重挂载命中）；错误 / 重试（结果、词频、标签、**旧键失败且键变化不吞错 / 新键失败可重试 / 旧键失败新键成功不报错**）；既有交互（点词搜索、标签 OR、清空筛选、月份筛选、300 ms 防抖）。
- 新增 `tests/discovery-cache-integration.test.tsx`（3，真实 database + node:sqlite，不 mock database）：真实创建 / 编辑 / 删除 / 草稿 → 真实 `getDiaryDataVersion()` → hook 缓存键失效 → 真实 `getWordFrequency()` → 词云更新；真实写入后不重新聚焦、仅改筛选的新鲜度检查触发重算；真实 30 天窗口 + 聚焦跨零点后改筛选按新窗口重算（11-19 日记掉出）。
- 新增 `tests/discovery-word-frequency.test.ts`（8）：窗口边界（起点前 1ms / 起点 / now / 当天 23:59:59.999 / 次日 00:00）、同一天窗口恒定 + 次日整体后移、跨月 / 跨年、忽略旧筛选参数、SQL 形状、E03-REQ-06 新建 / 编辑 / 删除 / 导入 + 草稿不 bump、INV-5 计数 + `wordFrequency only` / hook 重算路径计时复测。
- 补 `tests/wordcloud.test.ts`（+3）：`buildWordCloudData` 排序 / level 阈值 / Top 20 / `raw < 1` 过滤，锁定抽出的映射语义不变。
- 矩阵对应：E03-REQ-01/02 →「筛选变化时旧结果保留…」「过期响应被忽略…」「搜索词变化同样保留旧结果…」；E03-REQ-03/04 →「筛选变化 0 次重拉标签…」「下拉刷新与重试都会重拉标签」「标签拉取失败…」；E03-REQ-05 →「筛选 / 搜索变化 0 次 getWordFrequency…」「跨过本地零点…」「屏幕一直聚焦跨过本地零点…」「并发词频请求去重…」「离开再回到回顾岛…」；E03-REQ-06 →「内容变化（数据版本 +1）…」「词频请求进行中数据版本变了…」「词频旧键失败…」+ SQL 层 E03-REQ-06 describe + 真实 SQLite 集成 describe；E03-REQ-07 →「首次聚焦一次加载…」；E03-REQ-08 / INV-4 → SQL 层窗口边界 +「不接受筛选参数」+ 筛选后词云不变 + 集成测试真实窗口跨零点；INV-5 → 上表与 SQL 层 INV-5 describe；OKR-3 → 旧结果保留 / 缓存命中 / 错误卡 + 重试 + 既有交互。

### Review 反馈修复（第二轮）

1. **Midnight rollover while focused**：筛选 / 搜索变化的 effect 现在同时调用 `ensureWordFrequency()`（缓存命中是 no-op → 正常筛选变化仍是 0 次 `getWordFrequency`）；新增「屏幕一直聚焦跨过本地零点…仅改筛选 / 搜索也会重算」用例（`tests/discovery-cache.test.tsx`）与「真实 30 天窗口 + 聚焦跨零点」集成用例。
2. **Upper-bound / cache-key drift**：选择「当天结束」上界——`getWordFrequencyWindow(now).end = 本地当天 23:59:59.999`，窗口成为本地自然日的纯函数；新增同一天恒定 / 次日整体后移测试、边界整点与次日 00:00 的排除测试，SQL 参数断言改为 `[WINDOW_START, WINDOW_END]`。未来日期日记在当天不计入，跨日后才进入窗口；不再出现「同一缓存键下随时间漂移」。
3. **Word-frequency failure during a key change**：`ensureWordFrequency` 改为按当前键循环 re-ensure；旧键失败 + 键变化不再 return 吞错，而是对新键重新 ensure：新键失败 → 当前键错误卡 + 重试；旧键失败 / 新键成功 → 不显示错误。新增两个回归用例（`词频旧键失败 + 请求途中键变化…`、`词频旧键失败但新键成功…`）。
4. **OKR-3 / INV-5 measurement**：新增 word-frequency 耗时行（见上表）：基线 `wordFrequency only 0.00 ms / 200 行`（单次 + `toFixed(2)` 显示舍入）vs After `wordFrequency only` 中位 1.01–1.12 ms / 500 行、hook 重算路径 0.99–1.03 ms（25 runs，`hrtime`）；明确不可直接相减、计数为主信号。
5. **Matrix test gaps**：新增搜索词变化 pending / stale 用例；新增 `tests/discovery-cache-integration.test.tsx` 真实 SQLite 集成桥（真实写入 → 真实版本 → 缓存失效 → 真实查询 → 新词），不再只靠 mocked version 增量。
6. **Plan / evidence**：更新本节、Checks、Node 22.13 说明与 fresh 全量数字；未改 frozen / ticket / Review Triage Log。

### 残余 / 风险

- 词频窗口上界为「本地当天 23:59:59.999」（按日对齐缓存键；明天及以后暂不计入，跨日自动进入窗口）。今天稍晚时间戳的日记当天即计入，同一本地日内结果不再随时间漂移；基线只有下界（未来日期也会算），这是有意的口径收紧，窗口起点与基线一致。
- 词频请求途中数据版本 / 自然日变化：旧响应不写回状态，并自动对新键 re-ensure（无需等下一次 focus / refresh）；极端情况下键在连续多次请求间不断变化会继续循环（现实写入是串行用户操作，不会发生）。
- 词频缓存是模块级内存、不落盘：新 JS 会话首焦点会重算；同会话离开再回来可复用；只保留最近 4 个键。
- 仅做 Jest + 内存 SQLite 自动化验证，未做真机 / 模拟器手工走查（无设备连接）。
- 未触碰范围外文件（HomeScreen / DetailScreen / EditorScreen / StyledDialog 及其测试、ticket markdown、`_bmad/` 配置、Review Triage Log）。

## Plan Change Log

- 2026-12-19：实施完成；未变更范围 / 验收 / 边界，仅补 Implementation Notes 与复测证据。
- 2026-12-19：按 review 第二轮修正（跨零点筛选新鲜度、窗口按日对齐上界、旧键失败不吞错并 re-ensure、词频耗时复测、搜索词 pending/stale 与真实 SQLite 集成桥）；同步更新 Implementation Notes / Checks / 风险。

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 6 valid (1 high environment, 4 medium functional/test, 1 low measurement), 0 false; all patched.
  - `high / patch (toolchain)` — new SQLite tests import `node:sqlite`, unavailable on the repo's pinned Node 20. Lead bumped `.nvmrc`/CI/engines to Node 22.13.0 and README prerequisite; verified the SQLite suites under Node 22.13.0. Plan records the requirement.
  - `medium / patch` — window/day rollover only happened on focus/refresh; a still-focused screen crossing midnight didn't recompute. Filter/search effect now calls the cache-key `ensureWordFrequency()` (cache-hit no-op normally; recompute only when revision/day changes). Tests cover focused midnight + filter/search and normal filter 0-query behavior.
  - `medium / patch` — `createdAt <= now` upper bound drifted within a day-keyed cache (future-dated entries). Window end is now end-of-current-local-day, a pure function of local date matching the cache key; tomorrow+ still excluded. Boundary tests updated.
  - `medium / patch` — word-frequency rejection during a mid-flight key change was swallowed. ensure now loops to the current key; stale-key success is not written; errors surface only on the current key. Failure+key-change and success+key-change tests added.
  - `medium / patch (tests)` — added search-term pending/stale coverage and `discovery-cache-integration.test.tsx` (real SQLite writes + real revision + hook cache invalidation, no DB mock); plus real focused rollover.
  - `low / patch (measurement)` — recorded word-frequency timing through the real path (500 rows: ~1.0–1.1 ms median) and honest baseline caveat (0.00 ms single round, 200 filtered rows; not directly subtractable); counts remain primary.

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

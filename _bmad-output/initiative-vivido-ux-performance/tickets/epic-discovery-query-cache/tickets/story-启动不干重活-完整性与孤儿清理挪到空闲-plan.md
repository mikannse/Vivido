---
title: '启动不干重活：完整性与孤儿清理挪到空闲'
type: feature
ticket: 3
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
  - App.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E03-REQ-12, E03-REQ-13, E03-REQ-14, E03-REQ-15, E03-REQ-16, INV-5, INV-6, OKR-3

**Problem:** `initDatabase()` ends with `runIntegrityCheck()`, running `PRAGMA integrity_check` and four orphan `DELETE`s on every cold start before the app can render; these are maintenance work that does not need to block startup.

**Approach:** Remove the maintenance call from `initDatabase` and schedule the same integrity + orphan cleanup once after the database is ready and the app has rendered, from an idle callback (`InteractionManager.runAfterInteractions` or equivalent), without blocking interaction. Keep startup schema creation/migration and retry behavior intact.

## Boundaries & Constraints

**Always:** INV-6 — typecheck and tests pass. Keep startup `CREATE TABLE`/`ensure*` migrations and schema-version checks. Keep the same integrity + orphan SQL semantics: `PRAGMA integrity_check`, orphan draft cleanup, orphan media cleanup, both orphan diary_tags cleanups; log a non-ok integrity result. `ensureDraftTable`'s one-time old-FK-migration DELETE is exempt and must stay inside init. Schedule maintenance only after DB is ready AND a render has completed; run once per cold start, no repeating timer. DB init failure/retry behavior remains (E04 owns the startup UI; keep a clean isReady signal/hook it can reuse). Any retry that makes DB ready for the first time may still schedule the one maintenance run.

**Never:** Do not change the database schema or add tables. Do not perform maintainance during initDatabase. Do not add periodic/background timers or intervals. Do not move integrity/cleanup to write paths. Do not implement E04's skeleton/font changes in this story (only add the idle hook/call needed here).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-12 | cold start SQL | fresh existing-schema DB, `initDatabase()` | SQL contains no `PRAGMA integrity_check` | — |
| E03-REQ-13 | cold start SQL | same | no `runIntegrityCheck` orphan DELETE during startup; `ensureDraftTable` legacy migration DELETE exempt | — |
| E03-REQ-14 | idle after render | DB ready, app rendered, interactions idle | maintenance runs once without blocking UI | maintenance errors logged, app unaffected |
| E03-REQ-15 | orphans exist | orphan draft, media, diary_tags (both parent kinds) | idle maintenance deletes all of them | — |
| E03-REQ-16 | integrity non-ok | `PRAGMA integrity_check` returns non-`ok` | check still runs and logs non-ok result (`console.error`) | the other cleanup deletes still run |
| no double-run | repeated ready/re-render | isReady stays true / re-renders | maintenance callback runs at most once per app mount | — |
| INV-5 | measurement | before → after same harness | warm-start SQL 14 → 9 (1 integrity + 4 deletes moved out); integrity/cleanup still observable on idle; record | — |
| INV-6 | checks | done | typecheck + full tests pass | — |
| OKR-3 | outcome | start path shorter, maintenance still effective after idle | startup count reduction; all old cleanup effects preserved | — |

</frozen-after-approval>

## Code Map

- `src/services/database.ts` — `runIntegrityCheck` (~103-132) holds the PRAGMA + 4 DELETEs and console.error; `initDatabase` (~134-165) calls it at the end (line 164). Remove that call. Export a maintenance entry point (e.g. `runDatabaseMaintenance()`) that invokes the same check exactly once when idle; keep the function behavior for tests. Do not touch `ensureDraftTable`'s migration DELETE.
- `App.tsx` — currently calls `initDatabase()` in mount effect and sets `isReady` (and has `retryInit`). Add a small hook/call that, once `isReady` is true and after a render, schedules `runDatabaseMaintenance()` via `InteractionManager.runAfterInteractions`. It must be safe on retry/unmount and only one maintenance per cold start. E04 will later replace the startup gating but must keep this hook/call; keep it isolated (e.g. `src/hooks/useIdleDatabaseMaintenance.ts`).
- `src/hooks/` — new `useIdleDatabaseMaintenance` (name flexible) to make scheduling testable; mock `InteractionManager.runAfterInteractions` in tests. Alternatively a small scheduler helper.
- Tests — new `tests/database-maintenance.test.ts` (real-SQL `node:sqlite` harness as in evidence) + optional scheduler test. Use `PRAGMA foreign_keys=OFF` on the raw test handle to insert orphans unless the harness already permits it. Verify SQL, cleanup rows, non-ok log via `console.error` spy, and scheduling once via mocked `InteractionManager`.

## Tasks & Acceptance

**Execution:**
- [x] `src/services/database.ts` — delete the `runIntegrityCheck()` call from `initDatabase`; export an idempotent/single-run maintenance entry point that runs the existing integrity check + four orphan deletes and keeps the non-ok log. Keep the legacy draft migration DELETE inside ensureDraftTable.
- [x] `src/hooks/useIdleDatabaseMaintenance.ts` (new) + `App.tsx` — after `isReady` and a completed render, schedule maintenance via `InteractionManager.runAfterInteractions` (once per app mount; cancel on unmount; don't reschedule on re-renders). E04 must keep this hook alive after restructuring startup.
- [x] `tests/database-maintenance.test.ts` + scheduler test — real-SQL checks that init contains no integrity/orphan deletes, maintenance SQL runs and removes orphan draft/media/diary_tags (both directions), non-ok integrity is logged while cleanup still runs, and scheduling fires exactly once after ready+render/idle.
- [x] Re-measure startup SQL vs baseline (warm 14 → expected 9) and record before/after in Implementation Notes.

**Acceptance Criteria:**
- E03-REQ-12..16: all matrix rows pass by tests; startup path has no `PRAGMA integrity_check` or the four cleanup DELETEs; idle maintenance still performs them and is effective.
- OKR-3 / INV-5: warm startup SQL ops 14 → 9 in the same harness; record the count and idle coverage.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

### 改动摘要

- `src/services/database.ts`
  - `initDatabase()` 末尾不再调用 `runIntegrityCheck()`；启动路径仍原样执行 `PRAGMA foreign_keys = ON`、建表、`ensureMediaColumns()`、`ensureTagTables()`、`ensureDraftTable()`、`ensureSchemaVersion()`（含 schema 版本写入 / 迁移检查）。`ensureDraftTable` 的旧库缺 FK 迁移块（含豁免的一次性 `DELETE FROM drafts ...`）未动。
  - 原 `runIntegrityCheck` 的 SQL / 日志原样保留，改由导出入口 `runDatabaseMaintenance()` 执行：`PRAGMA integrity_check`（getFirstAsync）→ 四条孤儿 `DELETE`（drafts → media → diary_tags(diaryId) → diary_tags(tagId)，同文本、同顺序、均 runAsync）；非 ok 仍 `console.error('[DB Integrity] Database corruption detected:', result)`；异常仍 `console.error('[DB Integrity] Failed to run integrity check:', error)` 且不外抛（旧 try/catch 语义未变：抛错即停止本次剩余清理）。
  - `runDatabaseMaintenance()` 增加一次性守卫：`db` 为 null 时 no-op（不占用机会）；成功后置 `maintenanceCompleted = true`（失败也置位，本次冷启动不重试）；并发调用共享 `maintenanceInFlight` 同一个 Promise，不重复跑。`maintenanceCompleted` 在本次 JS 会话内不随 `initDatabase()` 重置（每次冷启动最多一次）；`initDatabase()` 失败后重试成功时维护从未跑过，仍能执行一次。
- `src/hooks/useIdleDatabaseMaintenance.ts`（新增）
  - `useIdleDatabaseMaintenance(isReady)`：`isReady === true` 的那次 render 提交后，`useEffect` 才排期；**首选全局 `requestIdleCallback(cb, { timeout: 2000 })`**，cleanup 用 `cancelIdleCallback(handle)`（`IDLE_MAINTENANCE_TIMEOUT_MS = 2000`）；只有 `requestIdleCallback` 不可用的环境才回退 `InteractionManager.runAfterInteractions`（`task.cancel()`）。
  - **review 修正 — 调度器理由**：RN 0.83 的 `InteractionManager.runAfterInteractions` 已是弃用 stub，内部直接 `setImmediate` 触发、没有交互队列，不能代表「空闲」；RN InitializeCore 提供的全局 `requestIdleCallback` 才是空闲调度（交互忙时由 `timeout: 2000` 兜底）。`InteractionManager` 只作无该 API 环境的兜底。
  - `hasRunRef` 在回调真正执行时置位 → 每次挂载最多执行一次、重渲染不重排；cleanup 设 `cancelled` 并取消排期，卸载后即使旧回调被调用也不执行。若 isReady 在空闲前回退，已取消的排期不执行，再次就绪重新排期（仍最多执行一次）。模块级 once 守卫 + hook 的 mount 守卫双重保证「一次冷启动一次」。
- `App.tsx` — E04 重排启动流程后由 E04 接入为 `useIdleDatabaseMaintenance(databaseReady && !isWeb)`（`App.tsx:98`，Web 不排期），并保留注释；本 story 在 E04 in-flight 期间未再改 App.tsx，只改 hook 本身。
- `tests/database-maintenance.test.ts`（新增，9 tests）— `node:sqlite` 内存库 + mock `expo-sqlite` 跑真实 `database.ts` SQL；每个 test 用 `isolateModules` 拿全新的 database 模块实例（模块级一次性标记从零开始）。覆盖：首次打开 10 条 / 暖启动 9 条且 0 条维护 SQL 且建表 / schema 检查仍在；旧库 drafts 缺 FK 时迁移 DELETE 仍在 init 内（豁免）且迁移生效；init 失败重试成功仍可维护一次；已有孤儿时再次 init 不清理，空闲维护 5 条 SQL 顺序不变并删掉 draft / media / diary_tags 双向孤儿、保留正常行与无主草稿；integrity 非 ok 时 `console.error` 记录且四条 DELETE 照跑；维护抛错只记日志不抛错、本次冷启动不重试；并发去重 + 同会话只跑一次（再次 init 也不重置）；未初始化 no-op 且不占用机会。
- `tests/idle-database-maintenance.test.tsx`（新增，7 tests）— 渲染真实 hook；把 `globalThis.requestIdleCallback` / `cancelIdleCallback` 替换为可控队列，mock `runDatabaseMaintenance`。首选路径（5）：未 ready 不排期；ready 渲染提交后才以 `{ timeout: 2000 }` 排期、队列未触发（未空闲）前不执行维护且 `runAfterInteractions` 未被调用；重试首次 ready；重渲染 / isReady 抖动不重复；卸载 `cancelIdleCallback(handle)` 且已取消回调不执行；空闲前 isReady 回退再就绪仍只执行一次。兜底路径（2）：删掉全局 `requestIdleCallback` 后回退 `InteractionManager.runAfterInteractions`（排期 → 执行），卸载 `task.cancel()` 且已取消回调不执行。
- `tests/app-idle-maintenance.test.tsx`（新增，3 tests）— 针对 E04 重构后的真实 `App`（mock 屏幕 / 导航 / 字体 / database 两个函数；保留真实 `useStartupDatabase` 与空闲 hook）：init 成功 → databaseReady 渲染提交 → `requestIdleCallback({ timeout: 2000 })` 排期 → 空闲执行一次且不重复；init 失败不排期、点「重新尝试」成功后才排期一次；空闲前卸载 → `cancelIdleCallback` 取消、旧回调不执行维护。

### Before → after（同 harness，改前实跑 vs 改后）

Harness：Jest（jest-expo）+ Node `node:sqlite` 内存库 + mock `expo-sqlite`，adapter 记录每次 SQL 调用（`execAsync` / `runAsync` / `getAllAsync` / `getFirstAsync`），与 `evidence/baseline-metrics.md` 同口径。改前 / 改后各用一份临时 harness（同样形状：fresh 内存库 `initDatabase()` 记「首次打开」，清空记录再 `initDatabase()` 记「暖启动」；改后再 `runDatabaseMaintenance()` 记「空闲维护」），跑完已删除；`tests/database-maintenance.test.ts` 对 10 / 9 条与 5 条维护 SQL 有持续断言。

| 指标 | Before（改前实跑） | After（本次） |
| --- | --- | --- |
| 首次打开 `initDatabase()` SQL 条数 | **15** | **10** |
| 暖启动（已有 schema）SQL 条数 | **14** | **9** |
| 启动路径 `PRAGMA integrity_check` | **1** | **0** |
| 启动路径 runIntegrityCheck 四条孤儿 DELETE | **4** | **0** |
| 空闲维护首次调用 SQL | 0（当时已并入 init） | **5** = 1 `PRAGMA integrity_check` + 4 条原样顺序 DELETE |
| 空闲维护第二次调用 SQL | — | **0**（同一次冷启动只跑一次） |

- 改前暖启动 14 条 = 9 条建表 / ensure / schema 检查 + 1 `PRAGMA integrity_check` + 4 条孤儿 DELETE（drafts → media → diary_tags(diaryId) → diary_tags(tagId)）。
- 改后暖启动前 9 条与改前第 1–9 条逐条一致：`PRAGMA foreign_keys = ON;`、diaries/media 建表 + 索引、`PRAGMA table_info(media)`、tags/diary_tags 建表、drafts 建表、`PRAGMA foreign_key_list('drafts')`、drafts 索引、schema_version 建表、`SELECT version FROM schema_version ORDER BY version DESC LIMIT 1`。
- 改后空闲 `runDatabaseMaintenance()` 的 5 条与改前第 10–14 条 SQL 文本、顺序、方法完全一致（1 × getFirstAsync + 4 × runAsync）。
- 首次打开 10 条 = 上述 9 条 + `INSERT INTO schema_version ...`（`CREATE TABLE IF NOT EXISTS` 等均保留）。
- 主信号仍是 SQL 条数与空闲维护覆盖（INV-5 同口径）；耗时的同方法补充测量见下。

### Startup-path timing（same-method, in-process；review 补充）

`evidence/baseline-metrics.md` 的 INV-5 还要求「冷启动到可交互时间」。UI 首帧 / 可交互计时属于 E04 的启动壳 / 字体 / 骨架范围，本 story 只测 **DB 启动路径**，不宣称 UI 时间。用同一 harness 的临时 timing 脚本（`node:sqlite` 内存库 + mock `expo-sqlite`，`process.hrtime.bigint()` 计时；跑完已删除）：

- 数据集：与 baseline 同 seed（500 diaries、60 篇 × 12 media = 720、4 tags、60 links）；另做 10× 规模（5,000 diaries、600 篇 × 12 media = 7,200、4 tags、600 links）看是否随库大小放大。
- **baseline path（改前精确复现）**：暖启动 `initDatabase()` 的 9 条 + 在同一位置执行旧 `runIntegrityCheck` 的 5 条（`PRAGMA integrity_check` + 四条孤儿 DELETE，SQL 文本 / 方法 / 顺序同改前）= 14 SQL。
- **after path（本次）**：只跑现在的 `initDatabase()` = 9 SQL。
- **idle maintenance（可选，单独）**：fresh module（once 标记归零）上跑真实 `runDatabaseMaintenance()` = 5 SQL。
- 每轮 A/B 交替（降低漂移）；先 warm-up（500 seed 8 轮 / 5,000 seed 5 轮）再采样；500 seed 60 轮、5,000 seed 30 轮；同一 harness 独立跑了两遍。每次测完都断言 SQL 条数（14 / 9 / 5）。

| Seed | Path（SQL 条数） | Median ms（run 1 / run 2） | Mean ms（run 1） | Min–max ms（run 1） |
| --- | --- | --- | --- | --- |
| 500 diaries | baseline：旧 init = 9 init + 5 old ops（14） | **0.4540 / 0.5210** | 0.4701 | 0.4369–0.7157 |
| 500 diaries | after：新 `initDatabase()`（9） | **0.0524 / 0.0579** | 0.0558 | 0.0458–0.1108 |
| 500 diaries | old 5 ops alone（5，经 adapter 原样复现） | 0.4019 / 0.4637 | 0.4083 | 0.3897–0.4791 |
| 500 diaries | `runDatabaseMaintenance()`（5，fresh module，n=15） | 0.4223 / 0.4848 | 0.4218 | 0.4016–0.4575 |
| 5,000 diaries | baseline（14） | **4.3544 / 5.3675** | 4.4043 | 4.2521–4.6890 |
| 5,000 diaries | after（9） | **0.0588 / 0.1094** | 0.0701 | 0.0470–0.1340 |
| 5,000 diaries | `runDatabaseMaintenance()`（5，fresh module，n=10） | 4.3099 / 4.7847 | 4.3724 | 4.2323–4.5689 |

- **中位差**（baseline − after）：500 seed **0.4016 ms（run1）/ 0.4631 ms（run2）**，约为 baseline 的 88–89%（after 是 baseline 的 11–12%，~8.7–9.0×）；5,000 seed **4.2956 / 5.2581 ms**，约 baseline 的 98%（after 仅 1.4–2.0%）。均值差同量级（run1：500 seed 0.4143 ms；5,000 seed 4.3342 ms）。
- 解读：after 的 9 条 SQL 几乎与数据量无关（0.05–0.11 ms），被移走的 5 条里 `PRAGMA integrity_check` 随数据量增长（5,000 篇时 ~4.3 ms），所以 delta 随库变大；**同一 harness 下差距清晰可观测**，主信号仍是 SQL 条数 14 → 9。两次独立运行绝对值受同机其他 agent 负载影响有漂移（如 500 seed baseline 0.454 → 0.521 ms），方向与比例一致。
- 口径 caveat：in-process 内存 `node:sqlite` 的 **DB 启动路径**相对耗时（无文件 I/O / 设备 CPU / JS-UI 渲染成本），不能当作真实设备冷启动到可交互的时间；真实设备首帧 / 可交互计时属于 E04。

### Checks（实际运行，2026-12-19；review patch 后复跑）

本 story 自己的检查（16:52–16:56）：

- `npx jest tests/database-maintenance.test.ts tests/idle-database-maintenance.test.tsx tests/app-idle-maintenance.test.tsx --runInBand` → **19 passed / 19**（9 + 7 + 3；16:56 前最后复跑仍全绿）
- 回归：E04 的 `tests/startup-app.test.tsx`（Jest 无 `requestIdleCallback`，走 InteractionManager 兜底）单独复跑 → **5 passed / 5**
- 本 story 文件 `npx prettier --check src/hooks/useIdleDatabaseMaintenance.ts tests/idle-database-maintenance.test.tsx tests/app-idle-maintenance.test.tsx` → All matched files use Prettier code style!
- 16:52–16:53 时点：`npm run typecheck` → exit 0；`npm run lint -- --max-warnings=0` → exit 0（0 warnings）；`npm test -- --ci` → **27 suites / 313 tests passed**。
- 16:55:53 全量复跑：**28 suites / 324 tests passed**（E05.2 的新测试已并入）；本 story 3 suite 仍 19/19。

并行 story 的 in-flight 状态（非本 story 回归，按 lead 要求照实记录；变化很快）：

- 16:52 首次复跑时 `src/components/VideoPoster.tsx` 中间态导致 typecheck 1 错（E05.2）；其修好后 16:53 typecheck / lint / 全量均绿。
- 16:55 E05.2 新增 `tests/video-poster.test.tsx`（mid-edit）时：typecheck 报该文件 1 错、lint 报该文件 2 warnings、format:check 报 7 个 E04/E05.2 文件；其测试修好后 16:55:53 全量 28/324 全绿（曾短暂 1 failed suite / 2 failed tests，全在该文件）。
- `npm run format:check` 16:56 仍报 7 个 E04 / E05.2 in-flight 文件：`src/hooks/useDraftAutosave.ts`、`src/screens/DetailScreen.tsx`、`src/screens/EditorScreen.tsx`、`src/services/videoPoster.ts`、`tests/storage.test.ts`、`tests/video-poster-service.test.ts`、`tests/video-poster.test.tsx`；均非本 story 文件。16:56 的 typecheck / lint 也仍只在 E05.2 的 `tests/video-poster.test.tsx` 上红。
- 更早 E03.1 in-flight 时 `tests/discovery-cache.test.tsx` 曾红，其 patch 落定后全绿。
- 复测证据：临时 timing harness 已删除（`ls tests/_maintenance*` 为空）；review patch 前的 before/after 计数 harness 也已在首次实现时删除。

### 测试与矩阵映射

- E03-REQ-12 → `database-maintenance.test.ts`「首次打开…」「暖启动…」：init 调用里 0 次 `PRAGMA integrity_check`；「空闲维护…」：仅 `runDatabaseMaintenance()` 里 1 次。
- E03-REQ-13 → 同上（启动 0 条孤儿 DELETE）+「旧库 drafts 缺 FK…」：`ensureDraftTable` 迁移 DELETE 仍在 init 的 execAsync 内且生效（豁免）；「已有孤儿时再次 init 不清理」：孤儿留到空闲才删。
- E03-REQ-14 → `idle-database-maintenance.test.tsx`（未 ready 不排期；ready 渲染提交后才以 `requestIdleCallback({ timeout: 2000 })` 排期；队列未触发即未空闲时不执行；空闲 → 执行一次；InteractionManager 兜底路径）+ `app-idle-maintenance.test.tsx`（真实 App 同链路）；`database-maintenance.test.ts` 验证维护真实 SQL。
- E03-REQ-15 → `database-maintenance.test.ts`「已有孤儿时再次 init 不清理；空闲维护…」：orphan draft（diaryId 不存在）、orphan media、diary_tags（diary 方向 / tag 方向 / 双缺失）被删；正常行、无主草稿（diaryId IS NULL）保留。
- E03-REQ-16 → 「PRAGMA integrity_check 返回非 ok…」：`console.error('[DB Integrity] Database corruption detected:', <非 ok 文本>)` 且 5 条 SQL 仍全部执行、孤儿被删。
- no double-run → hook 7 个 tests（重渲染 / isReady 抖动 / 卸载 cancel / 重试 / 回退再就绪 / 兜底取消）；database「每次冷启动只维护一次」并发去重、重复调用 0 SQL、再次 init 仍 0 SQL。
- INV-5 → 上方 Before → after 计数表（同 harness：暖 14 → 9、首次 15 → 10、空闲 5 条、二次 0）+ Startup-path timing（500 seed 中位 0.454 → 0.052 ms；5,000 seed 4.354 → 0.059 ms，两次独立运行同向）。
- INV-6 → 本 story 定向检查全绿（3 suites 19/19、本 story 文件 Prettier；16:53 时点 typecheck / lint 全仓 exit 0）；全量 16:53 27/313、16:55:53 28/324 全绿；16:56 的 typecheck / lint / format 红只在 E05.2 in-flight 的 `video-poster.test.tsx` 等文件（见 Checks）。
- 错误处理 → 「维护出错只记录日志、不向调用方抛错」「initDatabase 失败后重试成功…」「未初始化 no-op…」。

### 备注 / 已知边界

- **调度器（review 修正）**：RN 0.83 的 `InteractionManager.runAfterInteractions` 是弃用 stub（setImmediate 立即触发、无交互队列），改为首选全局 `requestIdleCallback({ timeout: 2000 })` + `cancelIdleCallback`；仅当它不可用才回退 `InteractionManager`。Jest 默认没有 `requestIdleCallback`，所以 `tests/startup-app.test.tsx` 的 InteractionManager spy 仍走兜底并通过（真实设备走 requestIdleCallback，不碰 InteractionManager）；`InteractionManager` 的 deprecation `console.warn` 只会出现在兜底环境 / 直接访问它的测试里。若将来 RN 移除 `InteractionManager`，可直接删掉兜底分支。
- 一次性维护标记在 JS 会话内不重置：同一冷启动即使再次 `initDatabase()`（如 E04 将来重连）也不会重复维护；首次失败后重试成功（此前维护从未执行）仍可执行一次。E04 已把调用改为 `useIdleDatabaseMaintenance(databaseReady && !isWeb)`（`App.tsx:98`）并保留注释；E04 后续再重构启动流程时须保留该调用。
- `runDatabaseMaintenance()` 的 try/catch 语义保持旧实现：维护 SQL 抛错会中止本次剩余清理并记录日志；本次冷启动不再重试。E03-REQ-16 的「非 ok 仍继续清理」只针对 `PRAGMA integrity_check` 返回非 ok（不抛错）的情况，已测。
- 未改 schema、未加表 / 定时器；未改 ticket markdown / tickets.toml / `_bmad` 配置。本 patch（review 后）只改 `src/hooks/useIdleDatabaseMaintenance.ts`、两个调度测试（`tests/idle-database-maintenance.test.tsx`、`tests/app-idle-maintenance.test.tsx`）与本 plan；未改 `App.tsx`（E04 in-flight）、`src/services/database.ts` 或别人文件。E04 / E05 正在并行修改 App / Home / Discovery / Editor / Detail 等文件。
- 复跑时 E04 / E05 仍在 in-flight：见下方 Checks 对当时状态的说明（其他 story 的临时红不算本 story 回归）。

## Plan Change Log

- 2026-12-19：实施完成。未改范围 / 验收 / 边界；勾选任务、补 Implementation Notes 与 before→after 证据，状态置 in-review。
- 2026-12-19（review 后 patch）：`useIdleDatabaseMaintenance` 改为 `requestIdleCallback` 主调度、`InteractionManager` 仅兜底（含 fallback 测试）；补充同方法 in-process DB 启动路径计时（500 / 5,000 篇 seed，中位差 0.4016 / 4.2956 ms）与口径 caveat；更新测试、Implementation Notes 与 Checks。未改冻结的范围 / 验收 / 边界，未动 Review Triage Log。

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 2 valid (1 medium scheduling, 1 medium evidence), 0 false. Both patched.
  - `medium / patch` — RN 0.83's `InteractionManager.runAfterInteractions` is a deprecated setImmediate stub, so the maintenance could run immediately after render rather than when idle. Switched primary scheduler to global `requestIdleCallback(run, { timeout: 2000 })` + `cancelIdleCallback`, with `InteractionManager` only as fallback; tests cover idle-queue-not-before-idle, cancel, once/retry, no InteractionManager on primary path, and fallback. `App.tsx` wiring retained (databaseReady && !isWeb), no App edit needed in this round.
  - `medium / patch` — story requires cold-start timing plus SQL counts; only counts existed. Added same-method in-process seeded node:sqlite benchmark: baseline = old 14-op init path, after = new 9-op init. Medians at 500 diaries: 0.454–0.521 ms → 0.052–0.058 ms (~8.7–9×; 5,000 diaries 4.35–5.37 → 0.059–0.109 ms); idle maintenance 5 ops separately measured. Caveat recorded: DB startup path only, no device/UI timing (E04 covers UI first-visible).

## Design Notes

- **Review 更新（2026-12-19）**：主调度改为全局 `requestIdleCallback({ timeout: 2000 })` + `cancelIdleCallback`（RN InitializeCore 提供），`InteractionManager.runAfterInteractions` 只在 requestIdleCallback 不可用时兜底——RN 0.83 的 InteractionManager 已是 setImmediate stub，不等待交互空闲。其余设计（DB 就绪 + 渲染提交后由 effect 排期、一次挂载一次、卸载取消、数据库层一次冷启动一次）不变。
- Scheduling order: `initDatabase` resolves → App sets ready → a render commits → `useEffect` observes ready → `InteractionManager.runAfterInteractions(() => runDatabaseMaintenance())`. Use a ref to guarantee one schedule per app mount, and a cancelled flag for cleanup.
- `runDatabaseMaintenance` can simply be the existing `runIntegrityCheck` exported/renamed, guarded with an in-flight/once flag inside database.ts so concurrent accidental calls don't duplicate. It should return without throwing to the scheduler (the existing try/catch logs). If db is null, no-op.
- Don't swallow the non-ok log: keep `console.error('[DB Integrity] Database corruption detected:', result)` so tests can spy.
- Baseline: warm existing DB startup = 14 SQL ops incl. 1 `PRAGMA integrity_check` + 4 orphan DELETEs; after move = 9 ops in startup, with the 5 maintenance ops observed only after idle. (First-open count similarly drops 15 → 10.)

## Verification

**Commands:**
- `npx jest tests/database-maintenance.test.ts --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Cold-start SQL log: no `PRAGMA integrity_check` / orphan DELETEs. After Home is visible and idle, log shows them once. Injecting orphans then idling removes them; a non-ok integrity result logs an error.

---
title: '冷启动先见界面：骨架先出，字体数据后填，失败可重试'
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
- [x] Startup state hook/context — guarded attempt lifecycle: call `initDatabase` once on mount; 8 s timer only for DB; clear timer on success/failure/unmount; token guards ignore late results from timed-out/failed earlier attempts; `retryDatabase()` starts a fresh attempt; fonts independent (`fontsLoaded`, `fontsFailed`); no JSX gate before DB.
- [x] `App.tsx` — on native, render ErrorBoundary + SafeAreaProvider + startup provider + NavigationContainer + navigator immediately. Continue launching fonts and DB in parallel. Add startup error overlay/view with 「无法打开日记」 + 「重新尝试」 (full-screen error allowed; keep navigation mounted beneath for in-place recovery). Keep Web screen (`Platform.OS === 'web'`) unchanged and avoid DB init on Web. Keep E03 idle maintenance wired to DB-ready + render. Remove the unconditional full-screen 「加载中...」 path.
- [x] `src/components/HomeSkeleton.tsx` + `src/screens/HomeScreen.tsx` — show skeleton while DB not ready or initial diary page pending; once first fetch settles show list/empty state; when `databaseReady` flips true trigger initial load; preserve E02.1 no-change-focus/layout/no-query behavior and scroll; keep both layouts/icons intact. Add testIDs. Use system font for shell text while fonts not loaded (conditional style via startup context); custom typography once loaded; context update re-renders without remount/scroll reset.
- [x] Font lifecycle — fonts pending: shell/content text uses system font/fallback, no blocking; fonts fail: content still shown, log; fonts load: same mounted shell switches to custom font, scroll untouched. No full-screen or navigation reset.
- [x] Tests — cover every E04-REQ row with App/startup + Home tests: initial shell & skeleton with pending fonts/DB, no loading screen, parallel invocation, fill-in-place, font pending/failure/resolution, 8001 ms timeout error, init rejection error, retry call + success content + no duplicate init, Web screen, idle maintenance still scheduled after ready+render. Also ensure E02.1 Home tests still pass under the default context.
- [x] Record before→after evidence in Implementation Notes (baseline: first frame full-screen 「加载中...」, shell absent; after: shell+skeleton on first render, then fill).

**Acceptance Criteria:**
- E04-REQ-01..13 all pass via tests/inspection; no full-screen 「加载中...」 during startup; shell is rendered before fonts/DB complete; error states include retry; retry success shows content without restart; Web unchanged.
- OKR-4 / INV-5: record initial-render visibility evidence and the preserved 8 s timeout; note startup query savings come from E03.3 (14→9 ops).
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass. All prior story tests (E01–E03) still pass.

## Implementation Notes

### 改动摘要

- `src/hooks/useStartupDatabase.ts`（新增）
  - attempt 生命周期：初挂 + 每次 retry 各调用一次 `initDatabase()`（不随 render 重跑）；`enabled=false`（Web）不调、直接视为就绪，retry 为 no-op。`retryDatabase` 只在 error 态生效（pending 中双击 / 再调直接忽略），开新 attempt（phase=pending、清错误、attempt+1）；新 attempt resolve 后才 ready。
  - 8 s 定时器只挂在 DB attempt 上：成功 / reject / 超时 / 卸载都会清掉。启动 effect 只依赖 `[attempt, enabled]`，字体状态不在依赖里：`startup-app`「DB 挂起期间字体状态翻转…」测试证明 t=4000 字体就绪 re-render 后，t=7999 仍等待、t=8000 才超时（计时从 attempt 起点算，不重臂）。超时文案「数据库初始化超时，请重试。」，reject 沿用「数据库初始化失败，请重试。」；日志保留 `console.error('Failed to initialize database:', error)`，超时记 `Database initialization timed out after 8000ms`。
  - 单调 runId + settled 守卫：超时 / 失败 / 卸载后晚到的 resolve / reject 都不改 state、不重复记日志；超时后旧 attempt 才 resolve 仍停在错误态（不会自动 ready）。
  - StrictMode 开发态重复执行 mount effect 时，同一 `(attempt, enabled)` 复用同一个 init promise，`initDatabase` 仍只调用一次（有测试）；真实卸载后重挂是新实例、retry 是新 attempt，都会重新调用。cleanup 清定时器并 `runIdRef++`。
- `src/contexts/AppStartupContext.tsx`（新增）
  - `{ databaseReady, startupError, retryDatabase, fontsLoaded, fontsFailed }` + `AppStartupProvider` + `useAppStartup()`。无 Provider 默认值视为已就绪（databaseReady=true / fontsLoaded=true / startupError=null / noop retry），Home 独立测试与既有调用行为不变。
- `src/components/HomeSkeleton.tsx`（新增）
  - 4 个暖色占位卡片块（`testID="home-skeleton"`，块 `home-skeleton-block-N`），无文本 / 无自定义字体 / 不覆盖页头 / 不出现「加载中...」；`width` 可选（轮播横向列表传屏宽）。静态占位，脉冲动画按计划（optional）未做。
- `App.tsx`
  - 删除 `(!isReady && !initError) || !fontsLoaded` 全屏「加载中...」门禁与 loading 样式；native 首帧直接渲染 `ErrorBoundary → SafeAreaProvider → AppStartupProvider → View → NavigationContainer → Stack.Navigator`（屏幕列表不变）。`Platform.OS === 'web'` 仍在最前返回原「Web 版本暂不可用」页：`useStartupDatabase(false)` 不调 `initDatabase`、不挂导航壳 / 骨架、不排期维护。
  - `useFonts` 与 `useStartupDatabase` 各自启动、互不 await（useFonts 渲染期启动，DB 在自身 effect 启动）；`fontsLoaded` / `fontsFailed=Boolean(fontError)` 进 context。字体错误只 `console.error` 一次，不阻塞、不计时、不重试。
  - 新增 `StartupErrorView`：错误态时以 `StyleSheet.absoluteFillObject` 盖在仍挂载的导航壳上（不替换 / 卸载导航与 Home），显示原字符串「无法打开日记」+ 文案 + 「重新尝试」（`testID="startup-error"` / `"startup-retry"`）。重试成功就地撤下；加载中不使用该层。
  - 保留 `retryInit` handler 名称（旧 `app-idle-maintenance.test.tsx` 按 `onPress.name` 找按钮），`retryInit` 调 context 的 `retryDatabase`。
  - E03.3：`useIdleDatabaseMaintenance(databaseReady && !isWeb)` 保留。**排期只看 DB 就绪 + 渲染提交（E03.3 hook 的 `isReady`），与字体状态无关**：DB 已就绪而字体仍 pending 时，本次渲染提交后的空闲仍会排期一次（`startup-app`「首帧…」正是断言这一点）；DB 未就绪 / 错误态（databaseReady=false）/ Web 不排期；重试成功首次 ready 同样排期一次。E03.3 review 补丁改为首选 `requestIdleCallback`（`InteractionManager` 兜底）后，`startup-app.test.tsx` 安装 `requestIdleCallback` mock 走真机同款主路径，并断言兜底未被误用。
- `src/screens/HomeScreen.tsx`
  - `useAppStartup()` 读 databaseReady / fontsLoaded / fontsFailed，`customFontsReady = fontsLoaded && !fontsFailed`；新增 `initialLoadSettled`（首个列表请求 settle：成功或失败）。`showHomeSkeleton = !databaseReady || !initialLoadSettled`，两个布局都通过 `ListEmptyComponent` 在列表区显示 `<HomeSkeleton/>`（FlatList 不卸载 → 保留滚动 / 已加载页 / 布局状态）。首载失败也 settle → 显示既有空态、不永久骨架，下次 focus 仍重试第 0 页。
  - `useFocusEffect` callback 依赖 databaseReady：`!databaseReady` 直接 return，不调 `getDiaryDataVersion` / `getDiariesPaginated`；false→true 时 callback 变化让 focus effect 重跑 → 恰好触发一次首载（首次启动 / 重试成功）。`loadMore` / `onRefresh` 未就绪时直接 return（`getDiaryDataVersion()` 移到 guard 之后）。未就绪前禁用 Discovery / Settings / 新建入口（`disabled` + 0.4 透明度）；布局切换仍可用；就绪后行为不变。
  - 新增 `useEffect`：databaseReady 回到 false 时丢弃上次基线（清空列表、重置版本 / 页号 / hasMore / refreshing、作废请求、清待恢复滚动），再次 true 会重新取第 0 页；首次未就绪挂载只是空值归位。**这是 Home 对 Provider 的容错契约（真实 startup hook 只在 error 态接受 retry，不会出现 ready→false）；真实 retry 成功路径由 `startup-app` 覆盖。**
  - 字体：`home-title` 与 section header 由 `customFontsReady && typography.*` 条件叠加（原固定 `fontFamily` / `...typography.body` 已拆出）；未就绪 / 失败用系统字体，就绪后同一 Home 实例切换；无 key / 无导航更新，不额外查询、不重挂卡片、不滚动。
  - 新增 testID：`home-title`、`home-list`、`home-layout-toggle`、`home-discovery-button`、`home-settings-button`、`home-add-button`（骨架见上）。E02.1 的版本重载 / 请求序号 / 滚动恢复 / 翻页 / 布局切换逻辑未改。
- `src/components/TimelineCard.tsx`、`src/components/CarouselCard.tsx`（review 补丁：真实 Home 内容字体回退）
  - 两张真实卡片 `useAppStartup()` 读 `fontsLoaded` / `fontsFailed`，`customFontsReady = fontsLoaded && !fontsFailed`；原先固定 `fontFamily` 或 `...typography.*` 的文本全部改为 base 样式 + 条件叠加 `typography.appName` / `.title` / `.body`：TimelineCard 的日期数字 / 月 / 星期 / 标题 / 正文 / 语音标签；CarouselCard 的 date / title / preview / placeholder / audio label / tag。未就绪 / 失败 → 只有 base 样式（系统字体）；loaded → 自定义字体；同一实例切换，布局 / 字号 / 行高 / 颜色不变。无 Provider 默认 `fontsLoaded=true`，既有行为不变。
- 未改 `src/services/database.ts`、`src/theme/index.ts`、导航栈屏幕列表、其他屏幕 / ticket markdown。
- Tests（新增 4 suites / 24 tests；未改既有 Home 测试）
  - `tests/startup-database.test.tsx`（8）— `useStartupDatabase` 生命周期：单次 init、7999/8000 ms 超时边界、reject 清定时器、超时后 retry + 旧 attempt 晚到结果、双击 / pending retry 守卫、卸载清理、enabled=false、StrictMode 复用 promise。
  - `tests/startup-home.test.tsx`（8）— 真实 HomeScreen + Provider（卡片为裸 Text mock，真实卡片字体见 `startup-card-fonts`）：未就绪 0 查询 / 骨架 / 无「加载中...」；ready false→true 恰 1 次首载；空库 / 首载失败结束骨架（空态）；未就绪禁用动作 + 下拉 / 触底不查询；`databaseReady` 再次 false→true 重新取第 0 页（改标为 **Provider 契约 / 容错**，非 retry 证据）；字体 pending → system、resolve → 自定义字体（0 查询 / 卡片不重挂 / 不滚动）；fontsFailed 仍出内容；Provider 就绪态 E02.1 连续性（0 查询、40 条保留）。
  - `tests/startup-app.test.tsx`（6）— 真实 App + 真实 HomeScreen：首帧壳 + 头部 + 骨架（无「加载中...」）+ 并行调用；DB 先就绪（字体 pending）就填内容 + 系统字体 + 空闲维护排期（**与字体状态无关**）；字体后到就地换字（0 额外查询、壳 mount 1、卡片 mount 不变、无 scrollToOffset）；**新增**「DB 挂起期间字体状态翻转不重臂 8 s 超时」（t=4000 字体 pending→loaded re-render；t=7999 仍等、t=8000 超时；init 仍 1 次）；7999/8000 ms 超时 + 错误层 + 旧 resolve 忽略 + retry 成功就地填内容 + 壳不重挂 + 空闲维护；init reject + retry + 定时器已清；字体失败只记日志 + 内容可用 + 不超时；Web 屏 + 0 init / 0 查询 / 0 维护排期。
  - `tests/startup-card-fonts.test.tsx`（2，新增）— 不 mock 卡片，渲染真实 HomeScreen + 真实 TimelineCard / CarouselCard：DB ready + 字体 pending（timeline 与轮播两布局）整棵 Text 无自定义 fontFamily、真实卡片标题 / 正文无 fontFamily；字体 loaded 后就地切回（集合含 PlayfairDisplay / LXGWWenKaiLite / SmileySans；卡片 title=SmileySans、preview/tag=LXGWWenKaiLite），0 额外查询、无 scrollToOffset、列表仍在；fontsFailed=true 同理系统字体 + 内容可见。
  - **console.error 策略**：三个原 suite 的 `console.error` spy 仍抑制输出，但每个 test 都精确断言调用次数（0 次 / 1 次 / 精确文案，期望日志用 `toHaveBeenCalledWith` 校验）；任何意外的 `console.error` 或 React act 警告都会让断言失败（`startup-card-fonts` 同样每 test 断言 0 次）。

### Before → after（INV-5 / OKR-4，改前改后同一口径）

改前 / 改后各用一份临时 Jest + react-test-renderer harness（跑完已删除；改前跑旧 App，改后跑新 App + 真实 HomeScreen / startup context，mock 字体 / DB / 导航 / 偏好 / 卡片；两边都用 pending fonts + pending `initDatabase` 的 deferred）。改后的同一组断言常驻在 `tests/startup-app.test.tsx`。该 harness 的卡片是 mock，仅用于壳 / 标题 / 骨架；**真实 TimelineCard / CarouselCard 的字体回退由 `startup-card-fonts` 单独验证**（见下）。

| 指标（首帧，fonts + DB 均挂起） | Before（改前实跑） | After（本次） |
| --- | --- | --- |
| 首帧根节点 | 仅 1 个居中 `加载中...` View | 导航壳 + 首页头部 + 骨架 |
| 「加载中...」文本 | 存在 | 不存在 |
| 导航壳 (`navigation-container`) | 无 | 有 |
| `home-skeleton` | 无 | 有 |
| `initDatabase` 调用次数（首帧后） | 1 | 1 |
| `useFonts` 调用 | 1 | 1（与 init 互不等待，均挂起） |
| 首帧后列表查询 `getDiariesPaginated` | 0（Home 未挂） | 0（Home 已挂，等 DB） |
| DB 先 resolve、字体仍 pending | 仍只有 `加载中...`，无导航壳（被字体门禁挡住） | 6 条日记已显示；`home-title` 无自定义 fontFamily；无「加载中...」；骨架撤下；列表查询 1 次 |
| 字体 resolve 后 | 需两者同时好才挂壳 | 6 条日记仍在；`home-title` = PlayfairDisplay；列表查询仍 1 次；导航壳 mount=1、6 张卡片 mount 未变；无 scrollToOffset |
| 8 s DB 超时 | 无（旧实现没有超时 / 重试） | 7999 ms 仍骨架；8000 ms 出「无法打开日记」+「重新尝试」；旧 attempt 晚到 resolve 被忽略；重试成功就地 6 条内容 |

改前首帧 JSON（改前 harness 实际输出）：

```json
{"type":"View","props":{"style":{"flex":1,"justifyContent":"center","alignItems":"center","backgroundColor":"#f8f6f3"}},"children":[{"type":"Text","props":{"style":{"fontSize":16,"color":"#827066"}},"children":["加载中..."]}]}
```

改后首帧实测：`{"shell":true,"header":true,"skeleton":true,"loadingGate":false,"initCalls":1,"fontHookCalls":1,"listQueries":0}`；DB 先就绪（字体 pending）：`{"rows":6,"skeleton":false,"titleFontFamily":null,"loadingGate":false,"listQueries":1}`；字体就绪：`{"rows":6,"skeleton":false,"titleFontFamily":"PlayfairDisplay","listQueries":1,"navMounts":1,"timelineCardMounts":6,"errorOverlay":false}`。

- 真实卡片字体证据（`startup-card-fonts`，不 mock 卡片）：DB ready + fonts pending → 整棵 Text 的 fontFamily 集合 `[]`，真实 TimelineCard 标题 / 正文无 fontFamily，切到真实 CarouselCard 同样 `[]`；fonts loaded → 集合含 `PlayfairDisplay` / `LXGWWenKaiLite` / `SmileySans`，真实卡片 title = SmileySans、preview / tag = LXGWWenKaiLite；0 额外列表查询、无 scrollToOffset；fontsFailed=true → 仍 `[]` 且内容可见。
- 8 s 阈值 / 文案：`DB_INIT_TIMEOUT_MS = 8000`，只在 DB attempt 上计时；字体无定时器（字体 pending / failed 时推进 8000 ms 无错误层）。
- 启动 SQL 条数：E03.3 已把暖启动 14 → 9 ops（1 条 `PRAGMA integrity_check` + 4 条孤儿 DELETE 移到空闲维护）；E04 未改 `initDatabase`、未新增启动 SQL。**启动 SQL 的节省来自 E03.3；E04 的收益是「首帧即可见壳 / 骨架」与可重试的启动失败路径，不是 SQL 条数。**

### 冷启动到可交互：结构性时延对比（INV-5 / OKR-4，无真机 wall-clock 计时）

**本环境没有真机 / 模拟器冷启动或录屏计时能力：没有测量「冷启动到首屏 / 可交互」的 wall-clock 毫秒数，也不把 Jest fake timers / in-process 数字当作设备耗时。** 可复核的是「首帧可见性」的结构差异（同一改前 / 改后 Jest harness，fake timers 0 tick 的首帧 commit）：

| 冷启动时点 | Before（改前） | After（本次） |
| --- | --- | --- |
| 首帧 commit（t=0，fonts + DB 均 pending） | 仅全屏「加载中...」；无导航壳 / 无骨架 | 导航壳 + Home 头部 + `home-skeleton`（无「加载中...」） |
| DB 已 resolve、字体仍 pending | 仍只有「加载中...」（字体门禁挡住整屏） | 真实内容已显示：`home-title` 系统字体、真实卡片文本系统字体；字体就绪后才叠自定义字体 |
| 字体 + DB 都完成 | 才首次出现导航壳 / Home | 内容早已显示，仅就地换字体 / 骨架→列表；不重挂、不滚动 |
| DB 8 s 未就绪 | 无超时 / 无重试 | t=8000 ms 错误层 +「重新尝试」；字体状态翻转不重臂计时（t=4000 字体就绪、t=7999 仍等、t=8000 超时） |

- 结构改进：**壳 / 骨架从「必须等 fonts + DB」提前到「首次 commit 即见」（t=0）**；可交互时刻仍取决于 DB 就绪 + 首屏列表加载完成（骨架 → 列表由 deferred 控制证明，不做耗时断言）。
- 真机 cold-start 走查 / 录屏计时是 `## Verification` 的手工项，**本环境未做**，需补测（kill & relaunch：壳 + 骨架即时出现、8 s 超时重试、字体失败回退、Web 屏、空闲维护）。
- E03.3 的启动 SQL / in-process 计时节省（暖启动 14 → 9 ops；`PRAGMA integrity_check` 1 + 4 条孤儿 DELETE 移入空闲维护）属于 E03.3 的证据，不在本 story 重复测量；E04 不改 `initDatabase`、未新增启动 SQL。

### Checks（实际运行，2026-12-19；review 补丁后重新全量复跑）

- `npx jest tests/startup --runInBand` → **4 suites / 24 tests passed**（8 + 8 + 6 + 2）
- `npx jest tests/startup tests/home-continuity.test.tsx tests/home-render-count.test.tsx tests/app-idle-maintenance.test.tsx --runInBand` → **7 suites / 53 tests passed**（含既有 Home 连续性 / 渲染计数 / App 空闲维护）
- `npm run typecheck` → exit 0
- `npm run lint -- --max-warnings=0` → exit 0（全仓，0 warnings）
- `npx prettier --check <E04 touched files>` → pass（App.tsx / HomeScreen.tsx / TimelineCard.tsx / CarouselCard.tsx / useStartupDatabase.ts / AppStartupContext.tsx / HomeSkeleton.tsx / 4 个 startup 测试）
- `npm test -- --ci` → **32 suites / 346 tests passed**
- `npm run format:check` → All matched files use Prettier code style（全仓 pass）
- `npm run lint` / `typecheck` / `format:check` 当次全仓均通过（此前 E05.2 在飞期间曾临时打断，已随 E05.2 落地消解）。

### 测试与矩阵映射

- E04-REQ-01 / 02 / 03 → `startup-app`「首帧…」：挂起 fonts/DB 首帧有 `navigation-container` + `home-title` + `home-skeleton`，text 无「加载中...」，0 列表查询；`startup-home` 第 1/2 条（未就绪 0 查询、骨架占列表区、首载挂起仍骨架）。
- E04-REQ-04 → `startup-app`「首帧…」：挂起时 useFonts 与 initDatabase 均已调用；字体 pending 不挡 DB resolve → 内容先出；DB pending 不挡 useFonts 启动。
- E04-REQ-05 → `startup-app`「首帧…」DB resolve 后 6 条内容、骨架撤下；`startup-home`「DB 未就绪…」ready false→true 恰 1 次查询 `[[20,0]]` 后填列表。
- E04-REQ-06 → `startup-app`「首帧…」DB 先好 / 字体仍 pending：内容显示、`home-title` fontFamily=undefined；`startup-home`「字体未就绪…」（mock 卡片）；`startup-card-fonts`「DB 就绪 + 字体 pending…」：真实 TimelineCard / CarouselCard 的可见文本无自定义 fontFamily（整树 `[]`）。
- E04-REQ-07 → `startup-app`「首帧…」字体 resolve 后 `home-title`=PlayfairDisplay、0 额外查询、导航壳 mount 仍 1、卡片 mount 未变、无 scrollToOffset；`startup-home`「字体未就绪…」refocus 以 `homeScrollY='480'` 写回；`startup-card-fonts` 真实卡片就地切回 SmileySans / LXGWWenKaiLite，0 额外查询、无 scrollToOffset。
- E04-REQ-08 → `startup-database`「8000 ms 才超时…」；`startup-app`「8 s 超时…」7999 vs 8000 ms + 两条文案 + 重试按钮；`startup-app`「DB 挂起期间字体状态翻转…」：字体 re-render 不重臂 8 s 计时；字体 pending / failed 时推进 8000 ms 不出错。
- E04-REQ-09 → `startup-database`「初始化 reject…」；`startup-app`「init reject…」错误层 + 日志 + 定时器已清（推进 8 s 不变超时）。
- E04-REQ-10 → 同两条 retry 测试（init 1→2、错误层撤下、回骨架）；`startup-database`「retry 守卫」同 tick 连点 / pending / 旧 attempt 晚到。
- E04-REQ-11 → `startup-app`「8 s 超时…」「init reject…」重试 resolve → 内容、导航壳 mount 仍 1、维护排期；「8 s 超时…」还在错误前把 Home 切到轮播、重试成功后 FlatList 仍 horizontal（导航下 Home 本地状态跨错误 / 重试保留，未重挂）。（`startup-home`「Provider 契约 / 容错：databaseReady 曾经就绪后再次 false→true」是 Provider 容错契约，不是 retry 证据。）
- E04-REQ-12 → `startup-app`「useFonts 报错…」内容在、系统字体、只记日志、无错误层、8 s 不超时；`startup-home`「字体已失败…」；`startup-card-fonts`「fontsFailed=true…」真实卡片仍系统字体 + 内容可见。
- E04-REQ-13 → `startup-app`「Platform.OS === web…」：「Web 版本暂不可用」、无导航壳 / 骨架 / 错误层、0 次 init / 查询 / 维护排期。
- idle maintenance（E03 handoff） → `startup-app`「首帧…」「8 s 超时…」：DB 就绪 + 渲染提交后 `requestIdleCallback` 排期恰 1 次、空闲回调前不跑、fire 后 `runDatabaseMaintenance` 1 次；**字体 pending 但 DB 已就绪时照样排期**（「首帧…」在字体 flip 前即断言 `idleTasks` 长度 1）；DB 未就绪 / 错误态 / Web 不排期；`app-idle-maintenance` / `idle-database-maintenance` 既有（E03.3 review 补丁更新）通过。
- E02.1 无回归 → 既有 `home-continuity` / `home-render-count` 未改且全过；`startup-home`「Provider 就绪态下保持 E02.1 连续性」、未就绪时 focus / 触底 / 下拉 0 查询；`startup-card-fonts` 字体切换 0 额外查询 / 无滚动。
- INV-5 / OKR-4 → 上方 before→after 表 + 结构性时延对比（明确未做真机 wall-clock 计时）；INV-6 → Checks。
- 回归保护（review 补丁）→ 每个 startup suite 的 `console.error` 调用次数精确断言，意外 error / act 警告会失败；新增「字体翻转不重臂超时」与真实卡片字体测试。

### 备注 / 已知边界

- 骨架用 `ListEmptyComponent` 渲染：FlatList 在启动首帧就挂载（空数据），骨架占列表区；这样不丢滚动 / 分页状态，也让既有「首载未完成时触底不跳页」测试继续成立。`initialLoadSettled` 只影响空列表占位（骨架 ↔ 空态），数据变更重载 / 下拉刷新不会把旧列表换成骨架。
- 首载失败时沿用既有空态（「还没有日记」），不新增列表错误 UI；下次 focus / 下拉仍会重试第 0 页（既有 E02.1 语义）。
- 未就绪前禁用了 Discovery / Settings / 新建入口与下拉刷新 / 触底（`disabled` + guard）；布局切换不受影响。
- 字体未就绪 / 失败时 **Home 启动可见内容**（`home-title`、section header、真实 TimelineCard / CarouselCard 文本）显式回退系统字体；`VideoPoster` 的标签本就没有自定义 fontFamily。其他页面（Detail / Editor / Settings / Discovery）的字体不在启动可见范围，未改（它们出现时若字体仍未加载，平台仍会 fallback）。
- DB 超时 / 失败后旧 `initDatabase()` promise 若最终成功，结果被忽略（不会自动 ready）；需用户点「重新尝试」（stale attempt 不得改 state 的预期行为）。
- React.StrictMode 开发态重复 mount effect 时复用同一 attempt promise（`startup-database` 测试覆盖）；App 根未额外包 StrictMode。
- 真机冷启动计时 / 录屏未在本环境执行（见上方「冷启动到可交互」）；需要手工补测。
- 改动期间其他 story（E05.1 / E05.2 / E03.3 review）的并行改动在工作树里；本 story 未改它们的文件（review 补丁只动了 Home 可见卡片 TimelineCard / CarouselCard 的字体条件叠加）。

## Plan Change Log

- 2026-12-19：实施完成。未改冻结范围 / 验收 / 边界；勾选任务、补 Implementation Notes 与 before→after 证据，状态置 in-review。
- 2026-12-19（review 后 patch）：修正 idle-maintenance 记录（DB 就绪 + 渲染提交后的排期与字体状态无关）；把字体显式回退扩到真实 `TimelineCard` / `CarouselCard`（`customFontsReady` 条件叠加，新增 `startup-card-fonts.test.tsx` 真实卡片样式断言）；新增「DB 挂起跨字体 re-render 不重臂 8 s 超时」测试；startup 各 suite 精确断言 `console.error` 次数；把 `databaseReady` true→false→true 测试改标为 Provider 容错契约；补结构性冷启动时延对比并明确未做真机 wall-clock 计时；更新 `CLAUDE.md` 启动说明。未改冻结范围 / 验收 / 边界，未动 Review Triage Log。

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 7 valid (3 medium, 4 low/evidence/test), 0 false. All patched; no deferrals.
  - `medium / patch` — font-fallback proof was mock-only; real cards still hardcoded custom fontFamily. Fixed: `customFontsReady` drives Home + real TimelineCard/CarouselCard text (date/title/preview/tag/audio/placeholder); base styles no longer hardcode custom families; new `startup-card-fonts.test.tsx` uses real cards and proves pending/failed = system fonts, loaded = custom fonts, no query/scroll/remount.
  - `medium / patch` — DB timeout wasn't tested across a font-driven re-render. Added a test (t=4000 font flip, t=7999 pending, t=8000 timeout, init still 1) proving the 8s timer stays anchored to the DB attempt.
  - `medium / patch (evidence)` — no same-method cold-start-to-interactive timing/manual recording. Plan now records an honest structural latency comparison (baseline blocked until fonts+DB; after shell+skeleton on first commit at t=0) and explicitly states wall-clock/device recording was not measured; E03.3 SQL/timing savings recorded separately.
  - `low / patch` — idle-maintenance wording contradicted code (DB-ready schedules regardless of font state). Plan corrected; startup-app test confirms scheduling before fonts resolve.
  - `low / patch (test)` — synthetic `databaseReady` true→false→true test relabelled as Provider contract/robustness; real retry evidence is startup-app. 
  - `low / patch (test)` — tightened console.error spies: every startup test now asserts exact error counts/arguments, so unexpected errors/act warnings fail.
  - `low / patch (docs)` — CLAUDE.md updated to shell-first/parallel/skeleton/8s retry/system-font fallback (old loading-gate text removed).

## Design Notes

- **Review 更新（2026-12-19）**：字体显式回退范围扩到 Home 启动可见内容 — Home 头部 / section header 与真实 `TimelineCard` / `CarouselCard` 都读 `useAppStartup()` 的 `fontsLoaded && !fontsFailed`，未就绪 / 失败时只保留 base 样式（系统字体），loaded 后条件叠加 `typography.*`（不重挂、不滚动）。空闲维护排期只看 DB 就绪 + 渲染提交，与字体状态无关。`databaseReady` true→false→true 的 Home 重置是 Provider 容错契约，不是真实 retry 路径。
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

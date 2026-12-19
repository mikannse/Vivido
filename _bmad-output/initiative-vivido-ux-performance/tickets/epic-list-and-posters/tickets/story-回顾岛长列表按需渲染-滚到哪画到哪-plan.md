---
title: '回顾岛长列表按需渲染：滚到哪画到哪'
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
- [x] `src/components/DiscoveryRow.tsx` — extract the row with testIDs and `React.memo` + value-based comparator; props include diary, onPress; stable compare (do not compare `diary` by reference only). Keep current markup/styles/truncation/tag dots behavior.
- [x] `src/screens/DiscoveryScreen.tsx` — replace ScrollView+map with a virtualized FlatList; move the existing top section into `ListHeaderComponent` (search stays fixed above), keep empty/retry/refresh/bottom padding; configure initial render/windowing (`initialNumToRender≈10`, `windowSize≈5–7`, `maxToRenderPerBatch≈10`, `removeClippedSubviews` where safe); pass stable onPress.
- [x] `useDiscovery.ts` / row callbacks — only the minimal stability changes needed (e.g. a stable navigate-by-id callback); preserve E03.1 behavior and all cache tests.
- [x] `tests/discovery-virtualization.test.tsx` — cover all matrix rows, especially first-mount unique row count ≤20, header before rows, no empty regression, memo render-count with fresh object identities, and all-results reachability (data set unchanged; can inspect FlatList data/keys and call renderItem for all).
- [x] Record baseline 100/100 mounted → after unique mounted count and render counts in Implementation Notes.

**Acceptance Criteria:**
- E05-REQ-01..05 pass via tests + code inspection; 100+ results mount only near-viewport rows on first display; scrolling can reach all; top region stays before rows; unchanged rows skip re-render; empty state unchanged.
- OKR-5 / INV-5: baseline `100/100` rows mounted and `0` memoization vs after first-mount ≤20 unique rows (actual recorded) and unchanged-row render count 0 on repeated equivalent data.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

### 改动摘要

- 新增 `src/components/DiscoveryRow.tsx`：把原来的内联结果行原样抽成 `DiscoveryRow`（同样的标题 / 日期 / 两行预览 / 最多 3 个标签圆点 / 样式），行根节点 `testID="discovery-row-${diary.id}"`，`props = { diary, onPress }`，`onPress(diary.id)` 回调。用 `React.memo(DiscoveryRowComponent, areDiscoveryRowPropsEqual)`；比较器**按值**比较行真正渲染用到的字段（`id`、`title`、`content`、`createdAt`、tags 的数量与逐项 `id`/`name`/`color`），`onPress` 按身份比较；`updatedAt`/`media` 等行不用的字段不参与比较，因此 `searchDiaries` 每次返回的新对象（字段值不变）不会击穿 memo。
- `src/screens/DiscoveryScreen.tsx`：`ScrollView` + `diaries.map` → `FlatList`（`testID="discovery-list"`）。
  - 搜索栏 / 返回 / 标题仍在列表外（固定）；原结果之前的内容全部移入 `ListHeaderComponent`，顺序不变：FilterChips → 月份选择 → active-filter pills → 错误卡+重试 → 标签筛选 → 「近 30 天关键词」词云 → 「日记」标题。header 用元素传入（不是内联函数组件），避免每次渲染换组件类型导致重建。
  - `ListEmptyComponent` 仍是原来的 `EmptyDiscovery type={hasActiveFilters ? 'filter' : 'general'}`（外面只加回原 `section` 的 16px 水平内边距）；`ListFooterComponent` 仍是 40px 底部留白；`refreshControl` 仍是 `<RefreshControl refreshing={isLoading} onRefresh={refresh} tintColor="#c47030" />`；`keyboardShouldPersistTaps="handled"` 让 header 控件在搜索键盘打开时仍可点。
  - 行：`keyExtractor={item => item.id}`（模块级稳定函数）、`renderItem` 用 `useCallback` 包一层 16px 水平的 `rowWrapper` + `<DiscoveryRow diary={item} onPress={handleRowPress} />`、`ItemSeparatorComponent` 稳定组件给回原 12px 行距；`handleRowPress = useCallback(diaryId => navigation.navigate('Detail', { diaryId }), [navigation])` 是屏幕唯一的稳定回调，所有行共用；`renderItem` 只依赖它。
  - 虚拟化配置：`initialNumToRender={10}`、`windowSize={5}`、`maxToRenderPerBatch={10}`、**不设 `getItemLayout`**（行高可变，文案/标签会改变行高）；**不显式设置 `removeClippedSubviews`**，沿用平台默认（Android 默认开 / iOS 默认关）——没有真机验证，不改 iOS 的裁剪行为；没有 `onEndReached` / 分页，`data` 仍是 `searchDiaries` 一次返回的全部结果。
  - `contentContainerStyle` 用 `flexGrow: 1`（旧 `content: {flex:1}` 的等价物，保持空态居中尽可能不变），FlatList 自身仍用 `styles.content`（`flex:1`）。
  - 删除已移入 `DiscoveryRow` 的 6 个行样式；保留其余样式数值原样（E06 tokens 尚未做）。
- `src/hooks/useDiscovery.ts`：**未改**。E03.1 已有的稳定 action 回调、`handleFocus` 与 `diaries` 状态已足够让屏幕传稳定 props；查询 / 缓存 / 词频行为零改动。`useDiscovery` 新增的稳定性需求（按 id 导航回调）放在 screen 的 `handleRowPress`。
- 新增 `tests/discovery-virtualization.test.tsx`（23 cases）：首帧挂载 + 真实布局收敛挂载 + FlatList 窗口参数；逐段滚动到底的真实轨迹 + 无缺无重 + 无分页 + 每个滚动位置无重复 id；key / renderItem 全量覆盖与稳定 onPress；搜索栏在 FlatList 之外 + header 顺序 + 控件可操作；等价新对象 0 重渲 + 只有变化行重渲 + 比较器单测；EmptyDiscovery general/filter + header 仍在；错误卡/重试在行前；RefreshControl；滚到中段后从详情返回（refocus）滚动窗口 / 结果保留、可再点、可继续滚到底。
- INV-5 证据归档：`evidence/e05.1-baseline.measure.test.tsx.txt`（可重跑 baseline replica + after sanity + 计时 harness）、`evidence/e05.1-baseline.log`（原始输出）、`evidence/e05.1-baseline.md`（怎么重跑 / 口径 / caveat）。

### Review 修补（2026-12-19 quick review）

1. **首屏挂载证据改为真实布局收敛后的数字（E05-REQ-01 / INV-5）**：上一版只做一次布局 pass，`VirtualizedList` 的窗口更新还没跑完就断言了 10 行。现在 `settleListLayout` 反复驱动：已挂载 cell `onLayout` → 列表 ScrollView `onContentSizeChange` / `onLayout`（390×800）→ 50ms batch timer → 窗口重算，直到稳定。实测 pass 轨迹 `[10 → 20 → 19 → 19 → 19 → 19]`：**首帧（native layout 前）10 行；布局收敛后 19 行（0..18；期间瞬时 20，settle 过程最大 20）**。测试断言 settled ≤20、settle 过程最大 ≤20；记录的是「首帧 10 / 收敛 19（瞬时 20）」，不再声称「稳定的 10 行首屏」。
   - 说明：harness 的 cell offset 按 `index * 132` 计算，未计 header 高度；真机 header 会让同一视口覆盖的 cell 更少，因此 19–20 属于偏保守（偏高）的量级。lead 预估约 20（0..19）；本 harness 的精确轨迹是先到 20 再收敛 19。
2. **滚动轨迹按同一真实路径重测**：初始 19 行 → 每次 `onScroll`（+timer 窗口更新）后再让新挂载 cell 报布局：`[1200:28, 2400:37, 3600:41, 4800:41, 6000:41, 7200:41, 8400:41, 9600:41, 10800:41, 12000:32, 12400:29]`；**结束时 29 行，滚动过程最大 41 行（onScroll 事件 + timer 窗口更新之后、cell 布局前瞬时最大 42）**；曾出现过的行并集 100/100、无缺无重。上一版 max 35 是「没有后续布局 pass」的假象，已作废；断言改为 `maxMounted ≤ 45` 且 `< 100`。
3. **去掉 `removeClippedSubviews` 显式开启**：plan 说 "where safe"，但无真机验证；显式开启会改变 iOS 上 FlatList 的默认（iOS 默认关）且有裁切动态 header/内容的风险。已删除该 prop，沿用平台默认；测试断言 `flat.props.removeClippedSubviews === undefined`。
4. **删掉「打开搜索 → 0 行重渲」的伪 memo 证据**：`VirtualizedListCellRenderer` 自身是 PureComponent，数据没变时根本不会调 `renderItem`，所以它不能证明行 memo。测试与 plan 都删掉这一条（不再有「打开搜索」用例/表格行）。memo 证据改为：筛选变化后 `data` 是新数组 / 新对象（断言 `dataAfter !== dataBefore` 且 `dataAfter[0] !== dataBefore[0]` 但值相等）→ 已挂载行 0 重渲；「值真的变化」用例里恰好 4 个变化行走同一条 data 更新路径重渲（总数 10 → 14，其余 6 行仍 1 次）；加 13 条 comparator 单测。
5. **INV-5 可复现 + first-render 计时**：把改动前 baseline harness 归档（`evidence/e05.1-baseline.*`）。old screen 已不在工作树，harness 内含 `BaselineList`：复制 pre-E05.1 结果列表 section（`ScrollView` + `diaries.map` + 同样的内联 `TouchableOpacity` 行 markup / 样式；filter 变化把列表换成全新对象），可 `cp` 到 `tests/` 重跑并复现 **100/100 mounted、100/100 re-rendered**（与改动前临时 harness 实测到的数字一致）。同一 harness 里用 `process.hrtime.bigint()` 测 first mount → results flushed（15 次，先 3 次 warmup；同 fixture / 同 mock）：**before median 10.93 ms（min 10.52 / max 17.00）；after median 3.74 ms（min 3.51 / max 5.36）**。严格 caveat：Jest + react-test-renderer 只有 JS，无 native layout/paint；before replica 只渲染列表 section（数据在手），after 渲染整屏（含 header / tags / word cloud + mocked 异步查询）且重置词频缓存；单次 min/max 噪声大 —— 仅作 harness 内相对量级参考，不是真机帧时间，主信号仍是挂载数 / 重渲次数。
6. **加强弱矩阵测试**：每个滚动位置用 `mountedRowInstanceIds()`（`DiscoveryRow` 组件实例，**不去重**）断言无重复 id、`rowTitles()` 与挂载实例一一对应（实例数 = 唯一 id 数 = 标题数，标题无重复）；重写 return-from-detail 用例为「先滚到中段（6000）→ 窗口含 diary-50、不含 diary-99 → 点窗口内行 → refocus 挂起时窗口 id 列表不变、旧结果不清空、refreshing=true → 等价新对象刷新后窗口不变、已挂载行计数不变 → 再点窗口内另一行 → 继续滚到 diary-99」，覆盖滚动位置保留 + refocus 状态 + 行选择。E03.1 三个套件保持通过。
7. **INV-6 最终全绿**：E05.2 收尾后的共享树复跑：typecheck exit 0；`npm test -- --ci` 32 suites / 346 tests passed（lead 消息为 31/343；本次复跑时 e04s1 又新加了 `tests/startup-card-fonts.test.tsx`，故多 1 suite / 3 tests）；`npm run lint -- --max-warnings=0` exit 0；`npm run format:check` 全 clean。详见 Checks。

### Before → after（INV-5，同 harness 同口径）

测量方法：react-test-renderer 挂真实 `DiscoveryScreen` + 真实 `useDiscovery`（mock 数据库 / 导航 / 焦点 / 安全区），100 条日记结果，fake timers。Before = baseline revision `9274c03` 的 `ScrollView + diaries.map` 结构（归档 harness 的 `BaselineList` replica 可重跑复现：用「每篇 `diary.content` 的 getter 读取次数 = 行体渲染次数」+ 唯一标题数计数）；After = 本次 FlatList + memo row（唯一 `discovery-row-*` testID 数 + 对真实 `DiscoveryRow` 函数体的渲染计数——测试里包一层计数组件，但复用真实 memo 的 `.type` 与 `.compare`）。

| 指标（100 条结果） | Before：ScrollView + `diaries.map` | After：FlatList + memo row | 证据 |
| --- | --- | --- | --- |
| 首帧挂载行数（native layout 回调前） | **100 / 100** | **10 / 100**（`initialNumToRender=10`） | baseline harness（100/100）；`[E05.1 after] first screen` 日志 |
| 首屏布局收敛后的挂载行数 | 100 / 100（全挂） | **19 / 100**（pass 轨迹 10 → 20 → 19 → 19…；settle 过程最大 20，≤20） | `settleListLayout`：cell `onLayout` + contentSize/onLayout + 50ms timer 窗口更新，反复到稳定 |
| 等价新对象筛选变化时未变化行的重渲 | **100 / 100 行** | **0 行重渲**（行渲染总次数 10 → 10；data 已是新数组 / 新对象） | `[E05.1 baseline]`（归档 harness）；`等价新对象筛选变化…` 用例 |
| 某行值真的变化（title/content/createdAt/tag color） | 100 行全部重建 | 只有变化的那 4 行重渲（总数 10 → 14；其余 6 行仍 1 次） | `字段真的变化时只重渲对应行` |
| 滚动过程挂载行数 | 始终 100 行全挂 | 初始 19 → 28 → 37 → 41（稳定）→ 32 → 29；**过程最大 41**（scroll 事件 + timer 后瞬时 42）；结束时 29；并集 100/100；无重复 id | `[E05.1 after] scroll pass` 日志 |
| 数据集合 | 100 条 | 100 条；100 个唯一 key；`renderItem` 逐一遍历全部 100 条；无 `onEndReached`（无分页） | `数据集合完整...` / `滚到哪画到哪...` |
| first-render 计时（harness 相对，非真机） | median **10.93 ms**（10.52–17.00） | median **3.74 ms**（3.51–5.36） | `evidence/e05.1-baseline.log`；caveats 见 `e05.1-baseline.md` |

Before 原始日志（归档 harness，`evidence/e05.1-baseline.log`）：

```
[E05.1 baseline] ScrollView + diaries.map (100 results): rows mounted = 100/100 (content reads 100); equivalent-value filter change (fresh objects) re-rendered rows = 100/100 (content reads 100)
```

After 原始日志（`npx jest tests/discovery-virtualization.test.tsx --runInBand`）：

```
[E05.1 after] first screen: initial render (pre-layout) = 10 / 100; layout settle passes [10 → 20 → 19 → 19 → 19 → 19] => settled unique mounted = 19 / 100 (max during settle 20); baseline 100/100; initialNumToRender=10, windowSize=5, maxToRenderPerBatch=10, getItemLayout=unset, removeClippedSubviews=platform default
[E05.1 after] scroll pass: initial settled 19; scroll steps [1200:28, 2400:37, 3600:41, 4800:41, 6000:41, 7200:41, 8400:41, 9600:41, 10800:41, 12000:32, 12400:29]; seen 100/100 rows, final mounted 29, max mounted during scroll 41 (after scroll event 42); data stays 100 (no pagination)
[E05.1 after] equivalent-value filter change (fresh objects): unchanged row re-renders = 0 (baseline 100/100 rows re-created); mounted rows=10, row renders before=10, after=10
```

口径 / 注意事项：

- Jest 没有原生 layout：滚动 / 布局测试驱动的是列表自身渲染出的 props：cell `onLayout`（120px 行高 + 12px 间隔；`y = index * 132`，未计 header 高度）→ 列表 ScrollView 的 `onContentSizeChange(390, 13200)` + `onLayout(viewport 390×800)` → 等 50ms batch timer → 窗口重算；每个滚动位置都重复这个布局 pass 再读数字。`getItemLayout` 仍为 unset（真机行高由文案/标签决定，不假设 120px）。
- 这套「真实轨迹」是 RN 0.83 `VirtualizedList` 在 Jest 里跑出来的确定性序列（相同输入每次一致），不是真机逐帧采样；数字用于证明窗口在首屏和滚动过程中保持在 ~20–41 行量级、不是 100 行。
- 渲染计数是在测试里 mock `DiscoveryRow` 模块、包一层计数组件并复用真实导出的 inner 函数与真实 comparator 得到的（还额外断言真实导出的 `DiscoveryRow.compare === areDiscoveryRowPropsEqual`，并直接单测 comparator 的每个字段）。
- 没有做任何真机手工走查（CLI 环境）；本 story 的验证来自测试 + 代码检查 + 上述 harness。

### Checks（最终全绿，E05.2 收尾后复跑）

- `npx jest tests/discovery-virtualization.test.tsx --runInBand` → **23 passed / 23**
- `npx jest tests/discovery-cache.test.tsx tests/discovery-cache-integration.test.tsx tests/discovery-word-frequency.test.ts --runInBand` → **33 passed / 33**（E03.1 行为保持；与新增套件合计 4 suites / 56 tests）
- `npm run typecheck` → exit 0
- `npx eslint src/screens/DiscoveryScreen.tsx src/components/DiscoveryRow.tsx tests/discovery-virtualization.test.tsx --max-warnings=0` → exit 0
- `npx prettier --check src/screens/DiscoveryScreen.tsx src/components/DiscoveryRow.tsx tests/discovery-virtualization.test.tsx` → All matched files use Prettier code style!
- `npm test -- --ci` → **32 suites / 346 tests passed**（本次复审后复跑；lead 消息中的 E05.2 收尾树为 31 suites / 343 tests，随后 e04s1 新增 `tests/startup-card-fonts.test.tsx` 3 条，故本次为 32/346）
- `npm run lint -- --max-warnings=0`（全仓）→ exit 0（0 warnings）
- `npm run format:check`（全仓）→ All matched files use Prettier code style!
- 归档 baseline harness 重跑：`npx jest tests/_e05.1-baseline.measure.test.tsx --runInBand` → 3 passed / 3（跑完已从 `tests/` 删除；源文件在 `evidence/e05.1-baseline.measure.test.tsx.txt`）

### 测试与矩阵映射

- E05-REQ-01 → `首帧 10 行；真实布局收敛后 20→19 行（≤20；baseline 100/100）...`：首帧 10 个唯一 `discovery-row-*`；`settleListLayout` pass 轨迹 `[10 → 20 → 19 → 19 → 19 → 19]`；断言 settled ≤20、settle max ≤20、只挂载前 N 行、`日记标题-99` 未挂载；`initialNumToRender=10 / windowSize=5 / maxToRenderPerBatch=10 / removeClippedSubviews=undefined / getItemLayout=undefined / data.length=100`。
- E05-REQ-02 → `真实布局收敛后逐段滚到底...`（初始 settled 19；每步实际挂载数 `[1200:28, 2400:37, 3600:41, 4800:41, 6000:41, 7200:41, 8400:41, 9600:41, 10800:41, 12000:32, 12400:29]`；每个滚动位置断言 `mountedRowInstanceIds` 无重复、标题与实例一一对应；并集 100/100；结束时含 diary-99、29 行；max 41 ≤45 且 <100；无 `onEndReached`）；`数据集合完整...`（100 唯一 key、`renderItem` 覆盖全部 100 条、全部行同一 `onPress`）。
- E05-REQ-03 → `搜索栏在 FlatList 之外；列表 header 顺序...`（搜索输入不属于 FlatList 子树且树序在 FlatList 之前；FilterChips / TagChip / WordCloud 属于 FlatList 子树；文本顺序 全部 → 选择月份 → 标签筛选 → 旅行 → 近 30 天关键词 → 晨光 → 日记 → 日记标题-0；点时间筛选仍查询，active pill 在行前；点词云仍填入搜索框）。
- E05-REQ-04 → `等价新对象筛选变化...`（data 新数组 / 新对象 `not.toBe` + `toEqual`，已挂载行 0 重渲，总渲染 10 → 10）；`字段真的变化时只重渲对应行...`（4 行变化 → 14，其余仍 1 次）；比较器单测 13 条（真实 memo `.compare`、同值新对象 / 标签新数组相等、`updatedAt`/`media` 不击穿、回调身份、9 种行可见字段变化不相等、同一 diary 引用快路径）。**不再把打开搜索当作 memo 证据。**
- E05-REQ-05 → `无结果 → EmptyDiscovery general；有筛选无结果 → filter；header 始终在空态之前`。
- error/retry → `查询失败：错误卡与重试在行之前且行保留；重试成功后清除错误并更新结果`。
- return from detail → `滚到中段后点行进 Detail；重新聚焦不跳回顶部、旧窗口/结果不闪清，刷新完成后行仍可点且能继续滚到底`（滚动后窗口含 diary-50、不含 99；refocus pending 时窗口 id 列表不变 + refreshing=true；等价新对象刷新后窗口不变、行计数不变；可再点窗口内另一行；可继续滚到 diary-99）。
- RefreshControl → `RefreshControl 仍传给 FlatList：refreshing 跟随 isLoading，onRefresh 触发刷新`。

### 残余 / 风险

- 真实设备（iOS / Android）未手工走查；所有「布局 / 滚动」数字来自 Jest 里驱动 VirtualizedList 的真实回调路径（RN 0.83），不是真机逐帧采样。按该轨迹首屏首帧 10、收敛 19（瞬时 20，≤20）、滚动最大 41 行（+瞬时 42），不会全量挂载。
- `removeClippedSubviews` 未显式设置：沿用平台默认（Android 默认开 / iOS 默认关）；若 Android 真机出现裁切异常，需要另行真机验证（不是本 story 的验收项）。
- `windowSize=5` 下真机首次布局完成后窗口可能扩到 ~19–20 行（`maxToRenderPerBatch=10` 每批补）；首帧 10（Jest 实测）。若真机首屏观测略高于 20，可把 `windowSize` 降到 4 或 `maxToRenderPerBatch` 降到 8（本测试断言的是 `10/5/10` 这组配置 + settled ≤20）。
- `areDiscoveryRowPropsEqual` 只比较行渲染用到的字段（按 plan 口径）；如果未来行开始显示 `updatedAt` 或媒体缩略图，需要同步扩大比较字段（比较器注释已写明）。
- first-render 计时仅为 harness 内相对量级（见 evidence md caveats），不要当作真机帧时间引用。
- 全量 / lint / prettier 在本次复审后已复跑全绿（32 suites / 346 tests）；若 e04s1 等后续任务继续改动共享树，以 lead 的最终集成为准。


## Plan Change Log

- 2026-12-19：实施完成；未变更范围 / 验收 / 边界，仅补 Implementation Notes 与复测证据。
- 2026-12-19：按 quick review 修补（真实布局收敛 10→20→19 / 滚动实测轨迹 / 去掉 `removeClippedSubviews` 显式开启 / 去掉搜索打开的伪 memo 证据 / 归档 `e05.1-baseline.*` 可重跑 harness + 计时 / 加强滚动重复检测与滚后返回详情测试）；更新 Implementation Notes 与 INV-6 全绿证据（32 suites / 346 tests）。

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 6 valid (3 medium functional/test, 3 low evidence/docs), 0 false. Patched in the implementer session; no deferrals.
  - `medium / patch` — first-screen count was pre-layout only; real post-layout window settles at 19 (pass transient 20), not 10. Tests now drive VirtualizedList callbacks until stable and record first paint 10 → settle 19 (max 20); scroll trajectory re-measured (max 41, transient 42; final 29; union 100/100). Plan numbers corrected.
  - `medium / patch` — `removeClippedSubviews` enabled on iOS (unverified clipping with dynamic header). Removed explicit prop; use FlatList platform default (Android on / iOS off); test asserts prop undefined.
  - `medium / patch (test/evidence)` — INV-5 baseline was non-reproducible and timing missing. Archived reproducible before harness/log (`evidence/e05.1-baseline.*`): before 100/100 mounted, 100/100 re-renders, median 10.93 ms; after 10 first-pass / 19 settled, 0 unchanged-row re-renders (fresh object identity), median 3.74 ms; caveats state Jest/no native layout-paint, relative only.
  - `low / patch` — "打开搜索 → 0 行重渲" wasn't memo evidence (cell PureComponent). Removed from plan/tests; memo proof is fresh-object filter-change (0 re-renders), changed-row case (only 4 changed rows) + 13 comparator tests.
  - `low / patch (test)` — duplicate detection now uses un-deduped row instance ids at each scroll position; return-from-detail now scrolls to mid-list (diary-50 window), checks window state while pending, refocus refresh, unchanged render counts, another row press, and scroll to diary-99.
  - `low / patch (evidence)` — INV-6 updated to final green state (32 suites/346 tests, typecheck/lint/prettier all green after E04/E05.2 fixes); plan notes current.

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

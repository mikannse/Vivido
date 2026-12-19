---
tracker_id: ""
type: initiative
title: "Vivido 体验与性能改进：可信、连贯、轻快"
parent: ""
covers: []
okrs: [OKR-1, OKR-2, OKR-3, OKR-4, OKR-5, OKR-6, OKR-7]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
risk: medium
---

# Vivido 体验与性能改进：可信、连贯、轻快

## Description

把 2026-12-19 头脑风暴收敛、并经用户逐项确认的体验与性能改进落成一条可执行的工作线：写作时看得见草稿已存，回到首页不跳不闪，冷启动与回顾岛更快，视觉基础统一，主线之后再加一张「那年今日」的野卡。来源与已确认取舍见 References 与 Notes。

## Outcome

Vivido 用户在写作、回到首页与回顾旧日记时不再担心丢稿、被跳回顶部或等待，界面回到统一的视觉语言；每批以同口径的基线复测与场景走查证明。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Children |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | 草稿保存状态真实；AppState、键盘收起、离页三处兜底落盘 | 无状态行；仅 2 秒防抖；离页清定时器 | 三处兜底与状态行在手工场景全部通过 | 三处兜底有自动化测试覆盖 | — | Jest + 手工走查 | E01 |
| OKR-2 | 零闪烁连续性：回首页不重置、切布局不重载、详情不整屏闪 | 首页每次 focus 重拉第 0 页并抢滚动；切布局重载；详情整屏 loading | 三处场景走查全部通过 | 场景前后查询数/重渲染数有记录且不增加 | — | 手工走查 + 计数记录 | E02 |
| OKR-3 | 回顾岛响应：筛选变化不重算词频，同口径复测优于基线 | 未测，先量基线 | 无用 COUNT 移除、启动重检查移出、词频按数据版本缓存、标签不随筛选重拉 | 筛选→结果延迟与词频耗时有前后数值 | — | 同口径计时 + 查询计数 | E03 |
| OKR-4 | 冷启动先见界面：不再整屏等字体与数据库 | 全屏「加载中...」直到字体与 initDatabase 完成 | 先出导航壳/骨架，字体与数据并行就绪后填入 | 字体未就绪无可见跳动；失败有超时重试 | — | 手工冷启动走查 + 计时 | E04 |
| OKR-5 | 列表与封面：memo + 虚拟化；视频封面只生成一次并持久化 | 回顾岛 ScrollView 全量渲染；视频封面每次挂载重生成 | 回顾岛改按需渲染；视频封面复用持久化海报 | 滚动前后重复生成/重渲染次数较基线下降 | — | 计数 + 手工走查 | E05 |
| OKR-6 | 视觉 token 统一，首页字符图标清零 | 颜色/字号/间距硬编码；首页用 ▦ ☰ ◎ ⚙ | 新 token 落地；首页字符图标不再作为 UI 图标 | 本次涉及的页面全部改用 token | — | grep + 手工走查 | E06 |
| OKR-7 | 那年今日只用本地数据、只在有旧日记时出现 | 无此入口 | 有旧日记的日子出现且可点进；无则完全不出现 | 边界日期（闰日、跨年、无旧日记）走查通过 | — | Jest + 手工走查 | E07 |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
| --- | --- | --- | --- |
| CAP-1 | 写作信任：编辑器显示真实「草稿已存」状态，AppState / 键盘收起 / 离页三处兜底落盘 | E01 | OKR-1 |
| CAP-2 | 零闪烁的连续性：回首页保留列表与滚动位置、写后差量刷新；切布局不重载；详情保留上一帧 | E02 | OKR-2 |
| CAP-3 | 回顾岛结果先出：筛选变化不重算词频；词频按数据版本缓存，标签不随筛选重拉；去掉无用 COUNT，把启动重检查移出热路径 | E03 | OKR-3 |
| CAP-4 | 冷启动先见界面：先渲染导航壳与首页骨架，字体与数据库并行就绪后填入；失败有超时与重试 | E04 | OKR-4 |
| CAP-5 | 列表与封面流畅：回顾岛列表按需渲染，列表项 memo；视频封面只生成一次并持久化复用 | E05 | OKR-5 |
| CAP-6 | 统一视觉基础：颜色/字号/间距/圆角/阴影 token 化，首页字符图标换统一图标 | E06 | OKR-6 |
| CAP-7 | 那年今日：用本地 createdAt 匹配的安静纸条 | E07 | OKR-7 |

## Invariants

- **INV-1 — 旧数据可用:** The app SHALL keep existing diaries, media, drafts, and backup imports readable after every slice.
- **INV-2 — 状态诚实:** The editor SHALL show 「草稿已存」 only after the draft write succeeds.
- **INV-3 — 本地优先:** The app SHALL compute every 「那年今日」 result locally without a network request.
- **INV-4 — 词云口径:** The word cloud SHALL always aggregate the most recent 30 days, independent of active filters.
- **INV-5 — 先量基线:** Each performance batch SHALL measure a baseline before its change and re-measure with the same method after.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Done when

- E01 的写作信任走查通过：AppState 退后台、键盘收起、离页都能找回最近输入，「草稿已存」状态与真实写入一致（OKR-1, INV-2）。
- E02 的连续性走查通过：回首页位置与分页保留，切布局不重载，详情不整屏闪；只有数据被写过时才刷新（OKR-2, INV-1）。
- E03–E05 三批热路径各自完成「先量基线 → 改动 → 同口径复测」，复测优于基线且 `npm run typecheck` 与 `npm test` 通过（OKR-3/4/5, INV-5/6）。
- E06 的 token 与图标替换完成：首页不再用 ▦ ☰ ◎ ⚙ 当图标，本次涉及页面的颜色/字号/间距走 token（OKR-6）。
- E07 的「那年今日」只在有旧日记时出现、可点进对应日记，无旧日记不出现（OKR-7, INV-3）。

## Boundaries

- Non-goal: 无障碍改造（读屏标签、44pt 命中区、对比度、系统字号、减弱动态效果）——本轮先不做。
- Non-goal: 草稿恢复条（弹窗改顶部可收起提示条）——本轮先不做。
- Non-goal: 删除可撤销——本轮先不做。
- Non-goal: 视觉大改、首页布局合并，以及复杂新功能（全局迷你播放器、长图模板等）。
- Non-goal: 云端同步、网络请求与 AI 能力。
- Touch point: `src/services/database.ts` — 查询与启动检查的唯一入口；owner: E03。
- Touch point: `App.tsx` — 启动门禁与字体加载；owner: E04。
- Touch point: `src/theme/index.ts` — 视觉 token 的定义处；owner: E06。

## References

- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 收敛（Impact–Effort）与末尾的用户决策

## Notes

- Decision 2026-12-19: 写作信任采纳：编辑器顶部显示真实草稿保存状态（「草稿已存」，以真实落盘为准），并在 AppState 退后台、键盘收起、离开页面时补兜底落盘。
- Decision 2026-12-19: 连续性三件一起做：回首页保留列表与滚动位置、只在数据被写过时刷新；切布局不重新查库；详情页保留上一帧。
- Decision 2026-12-19: 热路径全部纳入，分三批做、每批先量基线：查询与缓存 → 启动体验 → 列表与封面；含修正词云标题不一致。
- Decision 2026-12-19: 「那年今日」要做，放在主线之后；本地 createdAt 匹配，只在有旧日记时出现，不推送、不打卡、不联网。
- Decision 2026-12-19: 统一视觉 token 与字符图标替换要做；无障碍本轮先不做（延后）。
- Decision 2026-12-19: 草稿恢复条本轮不做；删除可撤销本轮不做；方案归入暂缓的视觉大改、首页布局合并与复杂新功能本轮不做。
- Decision 2026-12-19: 构建顺序 E01→E07；共享代码处用 after 记下依赖：E04 after E03/E02，E05 after E03/E02，E06 after E01–E05，E07 after E02/E06。
- Source conflict 2026-12-19: 头脑风暴与讨论称首页有「三种布局」，但 `src/screens/HomeScreen.tsx` 的 `HomeLayout` 只有 `timeline` / `carousel` 两种；`DiaryCard` 存在但未被使用。
- Decision 2026-12-19: 以代码为准，本轮只说首页两种布局（时间线 / 卡片轮播）。

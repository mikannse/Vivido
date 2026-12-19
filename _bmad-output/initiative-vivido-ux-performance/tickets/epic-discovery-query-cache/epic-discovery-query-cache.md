---
tracker_id: ""
type: epic
title: "回顾岛查询与缓存"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-3"]
okrs: ["OKR-3"]
invariants: ["INV-4", "INV-5", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: false
risk: medium
---

# 回顾岛查询与缓存

## Description

回顾岛筛选变化时保留旧结果直到新结果就绪；词频按数据版本缓存，不随筛选重算；标签不随筛选重拉；去掉每页无用的 COUNT，把启动时的重检查移出热路径。这是热路径三批的第一批。来源：头脑风暴第 3 项。

## Outcome

用户在回顾岛改筛选或搜索词时不再等：旧结果先留着，词云保持准确且不再挡住每次筛选。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-3 | 回顾岛响应：筛选变化不重算词频，同口径复测优于基线 | 未测，先量基线 | 无用 COUNT 移除、启动重检查移出、词频按数据版本缓存、标签不随筛选重拉 | 筛选→结果延迟与词频耗时有前后数值 | — | 同口径计时 + 查询计数 | 待切片 |

## Invariants

- **INV-4 — 词云口径:** The word cloud SHALL always aggregate the most recent 30 days, independent of active filters.
- **INV-5 — 先量基线:** Each performance batch SHALL measure a baseline before its change and re-measure with the same method after.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Done when

- 改动前先用同口径量出基线：回顾岛筛选→结果延迟、词频耗时、每页查询计数（OKR-3, INV-5）。
- 修改筛选或搜索词时旧结果保留到新结果就绪；词频按数据版本缓存，不随筛选变化重算；标签集合不随每次筛选重拉（OKR-3）。
- 每页查询不再执行 Home 不用的 COUNT，媒体查询只取需要的行；启动时的完整性检查与孤儿清理移出热路径（OKR-3）。
- 词云只保留一个准确说法（词频固定为近 30 天、不受当前筛选影响），不再硬编码「本月关键词」或并存多个标题（OKR-3, INV-4）。
- 同口径复测优于基线，`npm run typecheck` 与 `npm test` 通过（OKR-3, INV-5, INV-6）。

## Boundaries

- Non-goal: 启动界面的骨架/加载门禁改造（E04）。
- Non-goal: 列表虚拟化与视频封面（E05）。
- Non-goal: 搜索功能或筛选交互的重新设计。
- Non-goal: 无障碍改造。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径

## Notes

- Decision 2026-12-19: 热路径全部纳入，按「查询与缓存 → 启动体验 → 列表与封面」三批做；本 epic 为第一批。

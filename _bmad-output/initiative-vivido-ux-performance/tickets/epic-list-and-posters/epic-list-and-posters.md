---
tracker_id: ""
type: epic
title: "列表与封面流畅"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-5"]
okrs: ["OKR-5"]
invariants: ["INV-1", "INV-5", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: false
risk: medium
---

# 列表与封面流畅

## Description

回顾岛列表按需渲染、列表项缓存，视频封面只生成一次并持久化复用——滚动更顺，回来不再重新解码。这是热路径三批的第三批。来源：头脑风暴第 3 项。

## Outcome

用户在很长的一串回顾结果里滚动、在下拉与返回之间来回时，界面保持顺滑，视频封面不重复生成。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-5 | 列表与封面：memo + 虚拟化；视频封面只生成一次并持久化 | 回顾岛 ScrollView 全量渲染；视频封面每次挂载重生成 | 回顾岛改按需渲染；视频封面复用持久化海报 | 滚动前后重复生成/重渲染次数较基线下降 | — | 计数 + 手工走查 | 待切片 |

## Invariants

- **INV-1 — 旧数据可用:** The app SHALL keep existing diaries, media, drafts, and backup imports readable after every slice.
- **INV-5 — 先量基线:** Each performance batch SHALL measure a baseline before its change and re-measure with the same method after.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Done when

- 改动前量出基线：回顾岛长列表的渲染情况与视频封面生成次数（INV-5）。
- 回顾岛不再用 ScrollView 一次性渲染全部结果，改为按需渲染；列表项使用 memo（OKR-5）。
- 视频封面在选片/首次生成后持久化；卡片与详情重新挂载时复用，不再每次挂载都 generateThumbnailsAsync（OKR-5）。
- 已有视频没有缩略图的日记仍能正常显示，不丢数据（INV-1）。
- 复测显示重复生成/重渲染次数低于基线，`npm run typecheck` 与 `npm test` 通过（OKR-5, INV-5, INV-6）。

## Boundaries

- Non-goal: 图片转缩略图/降分辨率。
- Non-goal: 三布局合并、视觉大改。
- Non-goal: 无障碍改造。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径

## Notes

- Decision 2026-12-19: 热路径第三批，用户确认纳入本轮范围。
- Decision 2026-12-19: after E03 与 E02：共享 useDiscovery 查询缓存与详情/卡片渲染。

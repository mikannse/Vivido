---
tracker_id: ""
type: epic
title: "那年今日"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-7"]
okrs: ["OKR-7"]
invariants: ["INV-3", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: false
risk: low
---

# 那年今日

## Description

首页在存在往年同月同日日记时，用本地 createdAt 显示一张安静的「那年今日」纸条；点了能看，不推送、不打卡、不联网。来源：头脑风暴第 4 项「野卡」。

## Outcome

用户在翻首页时偶尔遇见过去的今天，这份惊喜只来自本地数据，不打扰。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-7 | 那年今日只用本地数据、只在有旧日记时出现 | 无此入口 | 有旧日记的日子出现且可点进；无则完全不出现 | 边界日期（闰日、跨年、无旧日记）走查通过 | — | Jest + 手工走查 | 待切片 |

## Invariants

- **INV-3 — 本地优先:** The app SHALL compute every 「那年今日」 result locally without a network request.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Done when

- 当往年存在同月同日的日记时，首页显示「那年今日」纸条并可点进对应日记（OKR-7）。
- 当没有旧日记时，「那年今日」区域完全不出现（OKR-7）。
- 计算只用本地 createdAt，不发网络请求、不推送、不打卡（OKR-7, INV-3）。
- 闰日、跨年等边界日期走查通过（OKR-7）；`npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 推送通知、连续打卡、提醒。
- Non-goal: 随机翻一篇、从最早读起等其它回顾入口。
- Non-goal: 云端或 AI。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 4 项 野卡「那年今日」

## Notes

- Decision 2026-12-19: 用户确认要做；放在主线之后，用本地 createdAt 匹配，只在有旧日记时出现，不推送、不打卡、不联网。
- Decision 2026-12-19: after E02 与 E06：共享 HomeScreen 结构与 token／图标组件。

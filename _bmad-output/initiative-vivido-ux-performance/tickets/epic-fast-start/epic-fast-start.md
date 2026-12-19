---
tracker_id: ""
type: epic
title: "冷启动先见界面"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-4"]
okrs: ["OKR-4"]
invariants: ["INV-5", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: false
risk: medium
---

# 冷启动先见界面

## Description

冷启动先渲染导航壳与首页骨架，字体加载与数据库初始化并行，就绪后逐区填入；初始化失败时有超时与重试，不再把整屏「加载中...」挡在最前。这是热路径三批的第二批。来源：头脑风暴第 3 项。

## Outcome

用户冷启动后先看到 Vivido 的界面与骨架，而不是一块空白等待；字体与数据就绪后内容就地填入。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-4 | 冷启动先见界面：不再整屏等字体与数据库 | 全屏「加载中...」直到字体与 initDatabase 完成 | 先出导航壳/骨架，字体与数据并行就绪后填入 | 字体未就绪无可见跳动；失败有超时重试 | — | 手工冷启动走查 + 计时 | 待切片 |

## Invariants

- **INV-5 — 先量基线:** Each performance batch SHALL measure a baseline before its change and re-measure with the same method after.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Done when

- 冷启动先看到导航壳或首页骨架，不被整屏「加载中...」挡住（OKR-4）。
- 字体与数据库并行就绪后逐区填入；字体未就绪时无可见跳动（OKR-4）。
- 初始化失败时有超时与可重试的退路，不卡死在骨架（OKR-4）。
- 冷启动到可交互的时间有前后同口径数值（OKR-4, INV-5）；`npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 视觉大改或启动页品牌动画。
- Non-goal: 字体子集化/裁剪。
- Non-goal: 改动数据库结构。
- Non-goal: 无障碍改造。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径

## Notes

- Decision 2026-12-19: 热路径第二批，用户确认纳入本轮范围。
- Decision 2026-12-19: after E03（共享 database/启动路径）与 E02（首页列表结构），避免并行改同一段代码。

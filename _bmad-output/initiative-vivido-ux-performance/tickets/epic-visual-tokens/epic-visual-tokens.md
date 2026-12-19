---
tracker_id: ""
type: epic
title: "统一视觉基础"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-6"]
okrs: ["OKR-6"]
invariants: ["INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: false
risk: low
---

# 统一视觉基础

## Description

颜色、字号、间距、圆角、阴影统一为 token；首页用字符（▦ ☰ ◎ ⚙）当图标的地方换成统一图标，让界面回到一套一致的视觉语言。来源：头脑风暴第 5 项「底线」。

## Outcome

用户看到一致的界面语言：同一类文字、颜色、间距不再在每个页面各写一套；首页的图标一眼能认。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-6 | 视觉 token 统一，首页字符图标清零 | 颜色/字号/间距硬编码；首页用 ▦ ☰ ◎ ⚙ | 新 token 落地；首页字符图标不再作为 UI 图标 | 本次涉及的页面全部改用 token | — | grep + 手工走查 | 待切片 |

## Invariants

- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Done when

- 颜色、字号、间距、圆角、阴影在 `src/theme` 中有共享 token，且本次触及的页面改用 token（OKR-6）。
- 首页不再用 ▦ ☰ ◎ ⚙ 等字符充当图标，换成统一图标组件（OKR-6）。
- 每个切片 `npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 无障碍改造（读屏标签、44pt 命中区、对比度、系统字号、减弱动效）——本轮不做。
- Non-goal: 视觉大改（整体重绘、纸张质感改版等）。
- Non-goal: 三种首页布局合并。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 5 项 底线

## Notes

- Decision 2026-12-19: 用户确认「统一视觉 token + 字符图标换统一图标」要做；无障碍先不做。
- Assumption: 图标的具体实现方式未定（已有依赖或自绘组件均可），留给实现阶段决定。
- Decision 2026-12-19: after E01–E05：先等这些页面的最终结构落定，再统一套 token 与图标。

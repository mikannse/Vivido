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
refined: true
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
| OKR-6 | 全 App 视觉 token 统一，首页字符图标清零 | 颜色/字号/间距硬编码；首页用 ▦ ☰ ◎ ⚙ | src/theme 导出五类共享 token；首页字符图标换成统一图标组件 | 全 App 样式改用 token；grep 不再有硬编码 | — | grep + 手工走查 | S1, S2 |

## Invariants

- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Requirements

- **E06-REQ-01 (OKR-6) — 共享 token:** The app SHALL export shared color, typography, spacing, radius, and shadow tokens from src/theme.
- **E06-REQ-02 — 颜色走 token:** WHEN a screen or component sets a hardcoded style color, it SHALL use a shared color token.
- **E06-REQ-03 — 字体走 token:** WHEN a screen or component renders text, it SHALL use shared typography tokens for font family, size, and line height.
- **E06-REQ-04 — 间距走 token:** WHEN a screen or component sets margin, padding, or gap, it SHALL use a shared spacing token.
- **E06-REQ-05 — 圆角走 token:** WHEN a screen or component sets borderRadius, it SHALL use a shared radius token.
- **E06-REQ-06 — 阴影走 token:** WHEN a screen or component sets shadow or elevation, it SHALL use a shared shadow token.
- **E06-REQ-07 — 观感保持:** WHEN the tokens are applied, the app SHALL keep its current layout, copy, and interactions.
- **E06-REQ-08 — 首页图标:** WHEN the Home header renders the layout-switch, Discovery, and Settings actions, it SHALL use shared icons instead of character glyphs.
- **E06-REQ-09 — 图标一致:** The Home header icons SHALL share one icon component, visual size, and alignment.
- **E06-REQ-10 — 状态映射:** WHEN the Home layout changes, the layout-switch icon SHALL reflect the timeline or carousel state.
- **E06-REQ-11 — 行为不变:** WHEN the user presses a Home header icon, it SHALL perform its existing action.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | 全 App 视觉 token 落地：颜色、字体、间距、圆角、阴影共用 src/theme 一套值 | E06-REQ-01…E06-REQ-07 | INV-6 | OKR-6 |
| **S2** | 首页图标统一：三个入口放弃字符图标，改用同一套图标组件 | E06-REQ-08…E06-REQ-11 | INV-6 | OKR-6 |

## Done when

- 颜色、字号、间距、圆角、阴影在 `src/theme` 中有共享 token，且本次触及的页面改用 token（OKR-6）。
- 首页不再用 ▦ ☰ ◎ ⚙ 等字符充当图标，换成统一图标组件（OKR-6）。
- 每个切片 `npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 无障碍改造（读屏标签、44pt 命中区、对比度、系统字号、减弱动效）——本轮不做。
- Non-goal: 视觉大改（整体重绘、纸张质感改版等）。
- Non-goal: 首页布局合并。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 5 项 底线

## Notes

- Decision 2026-12-19: 用户确认「统一视觉 token + 字符图标换统一图标」要做；无障碍先不做。
- Decision 2026-12-19: 图标的具体实现方式未定（已有依赖或自绘组件均可），留给实现阶段决定。
- Decision 2026-12-19: after E01–E05：先等这些页面的最终结构落定，再统一套 token 与图标。
- Decision 2026-12-19: 切片为 2 个 story：S1 全 App 视觉 token 落地（E06-REQ-01…07），S2 首页图标统一（E06-REQ-08…11）。
- Decision 2026-12-19: S1 after E01–E05（等主页面结构落定）；S2 after S1（共享 HomeScreen 样式文件）。
- Decision 2026-12-19: 本 epic 不单独写 epic PRD：范围/边界已定，个人项目 hobby stakes。
- Decision 2026-12-19: 本轮只做 token 与首页图标，不新建统一 Button / EmptyState 等组件库（暂缓）。
- Note 2026-12-19: Handoff — E07 的「那年今日」区块样式使用 E06 的共享 token。

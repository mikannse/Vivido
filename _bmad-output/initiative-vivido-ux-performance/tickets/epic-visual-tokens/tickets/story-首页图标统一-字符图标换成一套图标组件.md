---
id: 2
type: story
title: "首页图标统一：字符图标换成一套图标组件"
parent: epic-visual-tokens
covers: [E06-REQ-08, E06-REQ-09, E06-REQ-10, E06-REQ-11]
okrs: [OKR-6]
invariants: [INV-6]
context: [src/screens/HomeScreen.tsx]
after: [1]
refined: true
hitl: false
risk: low
---

# 首页图标统一：字符图标换成一套图标组件

## Description

首页头部的布局切换、回顾岛、设置三个入口不再用 ▦ ☰ ◎ ⚙ 字符当图标，改用同一套图标组件；状态映射、图标大小与点击行为保持一致。

## Requirements

- **E06-REQ-08 — 首页图标:** WHEN the Home header renders the layout-switch, Discovery, and Settings actions, it SHALL use shared icons instead of character glyphs.
- **E06-REQ-09 — 图标一致:** The Home header icons SHALL share one icon component, visual size, and alignment.
- **E06-REQ-10 — 状态映射:** WHEN the Home layout changes, the layout-switch icon SHALL reflect the timeline or carousel state.
- **E06-REQ-11 — 行为不变:** WHEN the user presses a Home header icon, it SHALL perform its existing action.

## Invariants & Boundaries

- Binding invariants: `INV-6` (每片可验)
- Must not change: 首页头部三个按钮的顺序、位置、可点区域与现有操作；已有的 accessibilityLabel「切换浏览布局」保留。
- Must not change: 首页标题、布局样式、其余页面。
- Non-goal: 无障碍改造（本轮不加读屏标签、44pt 等要求）。
- Non-goal: 视觉大改或首页布局合并。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-08 | 查看首页头部三个入口 | 使用共享图标组件；不再渲染 ▦ ☰ ◎ ⚙ 字符 | 手工 + grep |
| E06-REQ-09 | 比较三个图标 | 同一组件、同样视觉大小与对齐 | 手工走查 |
| E06-REQ-10 | 切换首页布局 | timeline → 网格图标（原 ▦ 语义）；carousel → 叠层图标（原 ☰ 语义） | 手工走查 |
| E06-REQ-11 | 依次点三个图标 | 分别切换布局 / 进回顾岛 / 进设置 | 手工走查 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-6 | 改前后 grep | 首页字符图标清零 | grep |

Verify: 看首页头部：三个入口是图标组件而不是字符；布局切换后图标反映当前布局；点三个图标仍分别切换布局、进回顾岛、进设置；没有 ▦ ☰ ◎ ⚙ 作为 UI 图标。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-visual-tokens/epic-visual-tokens.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 5 项 底线
- context — `src/screens/HomeScreen.tsx`, header 内 ▦ / ☰ / ◎ / ⚙ 的四处字符

## Notes

- Decision 2026-12-19: 用户确认「统一视觉 token + 字符图标换统一图标」要做；无障碍先不做。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径。
- Decision 2026-12-19: 本 story after S1（共享 HomeScreen 样式文件）。
- Decision 2026-12-19: 图标实现方式留给实现：可用已有图标库或自绘组件，不强制新增依赖。
- Decision 2026-12-19: 保持现有状态映射：timeline 显示网格图标（原 ▦ 语义），carousel 显示叠层图标（原 ☰ 语义）。

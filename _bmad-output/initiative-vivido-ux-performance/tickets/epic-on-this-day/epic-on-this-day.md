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
refined: true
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
| OKR-7 | 那年今日只用本地数据、只在有旧日记时出现 | 无此入口 | 有旧日记的日子出现且可点进；无则完全不出现 | 边界日期（闰日、跨年、无旧日记）走查通过 | — | Jest + 手工走查 | S1 |

## Invariants

- **INV-3 — 本地优先:** The app SHALL compute every 「那年今日」 result locally without a network request.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Requirements

- **E07-REQ-01 (OKR-7) — 有旧日记才出现:** WHEN Home renders and an earlier-year diary matches today's local month and day, Home SHALL show the 「那年今日」 section.
- **E07-REQ-02 — 没有就不出现:** WHEN no earlier-year diary matches today's local month and day, Home SHALL not render the 「那年今日」 section.
- **E07-REQ-03 — 只算往年:** The 「那年今日」 match SHALL include only diaries whose local year is earlier than the current year.
- **E07-REQ-04 — 本地日期匹配:** The 「那年今日」 match SHALL compare the local month and day of each diary's createdAt with today's local month and day.
- **E07-REQ-05 — 纸条内容:** WHEN the section is shown, it SHALL display 「那年今日」, the matched year, and the diary title or 「无标题」.
- **E07-REQ-06 — 多条按年份列出:** WHEN several earlier-year diaries match, the section SHALL list all of them by year newest first, then by createdAt newest first.
- **E07-REQ-07 — 点开对应日记:** WHEN the user taps a listed diary, the app SHALL open that diary's Detail screen.
- **E07-REQ-08 — 数据变了要更新:** WHEN diary data changes, Home SHALL update the 「那年今日」 section on its next focus.
- **E07-REQ-09 — 不打扰:** The 「那年今日」 feature SHALL not send notifications, track streaks, or make network requests.
- **E07-REQ-10 — 闰日边界:** WHEN today is February 29, the section SHALL match only February 29 diaries from earlier leap years.
- **E07-REQ-11 — 日期更替重算:** WHEN Home regains focus after the local date changes, it SHALL recompute matches for the new date.
- **E07-REQ-12 — 无红点无目标:** The 「那年今日」 section SHALL not show red dots, streak counts, or goal prompts.
- **E07-REQ-13 — 位置:** WHEN the section is shown, it SHALL appear above the Home diary list.
- **E07-REQ-14 — 显示篇数:** WHEN the section is shown, it SHALL display the number of matching diaries.
- **E07-REQ-15 — 全量查找:** WHEN Home renders 「那年今日」, it SHALL match earlier-year diaries across the whole diary store, not only loaded pages.
- **E07-REQ-16 — 用共享 token:** WHEN the 「那年今日」 section is styled, it SHALL use the shared tokens from src/theme.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | 首页「那年今日」纸条：有往年今天的日记才出现，列出年份与标题，点开能看，无则不出现 | E07-REQ-01…E07-REQ-16 | INV-3, INV-6 | OKR-7 |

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
- Decision 2026-12-19: 切片为 1 个 story S1 覆盖全部 E07-REQ。
- Decision 2026-12-19: S1 after epic-zero-flicker-continuity 与 epic-visual-tokens（共享 HomeScreen 结构与 token／图标组件）。
- Decision 2026-12-19: 本 epic 不单独写 epic PRD：范围/边界已定，个人项目 hobby stakes。

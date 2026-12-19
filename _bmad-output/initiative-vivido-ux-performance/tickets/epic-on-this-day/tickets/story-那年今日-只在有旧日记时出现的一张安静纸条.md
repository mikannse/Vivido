---
id: 1
type: story
title: "那年今日：只在有旧日记时出现的一张安静纸条"
parent: epic-on-this-day
covers: [E07-REQ-01, E07-REQ-02, E07-REQ-03, E07-REQ-04, E07-REQ-05, E07-REQ-06, E07-REQ-07, E07-REQ-08, E07-REQ-09, E07-REQ-10, E07-REQ-11, E07-REQ-12, E07-REQ-13, E07-REQ-14, E07-REQ-15, E07-REQ-16]
okrs: [OKR-7]
invariants: [INV-3, INV-6]
context: [src/screens/HomeScreen.tsx, src/services/database.ts, src/utils/date.ts]
after: [epic-zero-flicker-continuity, epic-visual-tokens]
refined: true
hitl: false
risk: low
---


# 那年今日：只在有旧日记时出现的一张安静纸条

## Description

首页在存在往年同月同日日记时，用本地 createdAt 显示一张安静的「那年今日」纸条：按年份列出所有匹配的旧日记，点开就能看；没有就完全不出现；不推送、不打卡、不联网。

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

## Invariants & Boundaries

- Binding invariants: `INV-3` (本地优先), `INV-6` (每片可验)
- Must not change: 首页的排序、分页、滚动位置与现有布局；不新增数据库表或列。
- Must not change: 现有日期筛选 / 详情 / 编辑行为。
- Non-goal: 推送通知、连续打卡、提醒、目标任务；随机翻一篇、从最早读起等其它回顾入口；云端或 AI。
- Non-goal: 新增独立页面；设置页开关（本轮不做）。
- Non-goal: 无障碍改造。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E07-REQ-01 | 造一篇去年今天的日记，打开首页 | 显示「那年今日」区 | Jest + 手工走查 |
| E07-REQ-02 | 没有往年的今天日记，打开首页 | 不渲染「那年今日」区 | Jest + 手工走查 |
| E07-REQ-03 | 只有今年今天的日记 | 不算，不显示 | Jest（fake time） |
| E07-REQ-04 | 不同年份、本地同月同日、不同时间的日记 | 命中；差一天不命中 | Jest（fake time） |
| E07-REQ-05 | 有匹配的旧日记 | 显示「那年今日」+ 年份 + 标题 / 「无标题」 | 手工走查 |
| E07-REQ-06 | 2023、2024 多年多条都匹配 | 全部列出，2024 在前 | 手工走查 |
| E07-REQ-07 | 点其中一条 | 打开对应日记的 Detail | 手工走查 |
| E07-REQ-08 | 新建 / 编辑 / 删除 / 导入后改变匹配 | 下次首页 focus 时 section 更新 | 手工走查 |
| E07-REQ-09 | 检查代码与网络日志 | 无通知、无打卡、无网络请求 | 代码走查 + 网络日志 |
| E07-REQ-10 | 今天设为 2 月 29 日 | 只匹配往年闰年的 2 月 29 日；不崩 | Jest（fake time） |
| E07-REQ-11 | 跨午夜后 Home 重新聚焦 | 按新日期重新匹配 | Jest + 手工走查 |
| E07-REQ-12 | 看 section | 无红点、无连续天数、无目标提示 | 手工走查 |
| E07-REQ-13 | 有匹配时看首页 | section 在日记列表上方 | 手工走查 |
| E07-REQ-14 | 有 3 条匹配 | section 显示篇数 3 | 手工走查 |
| E07-REQ-15 | 20+ 条更新的日记 + 1 条去年的今天 | 匹配不被分页限制，仍列出那条旧日记 | Jest + 手工 |
| E07-REQ-16 | 检查 section 的样式 | 颜色 / 字号 / 间距等来自 src/theme 的共享 token | 代码走查 |
| INV-3 | 断网后操作 | 匹配仍可显示（全本地） | 手工 / 代码走查 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-7 | 逐场景走查 | 有旧日记才出现且可点进；无则不出现；边界日期通过 | Jest + 手工走查 |

Verify: 造一篇去年今天的日记 → 首页看到「那年今日」并列出年份与标题，点开进对应详情；把日期改成非今天 → 区域消失；改成今年今天 → 不算；2 月 29 日边界走查；全程不联网、无通知、无红点。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-on-this-day/epic-on-this-day.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 4 项 野卡「那年今日」
- context — `src/screens/HomeScreen.tsx`, 首页列表与头部结构
- context — `src/services/database.ts`, diary createdAt 与查询入口
- context — `src/utils/date.ts`, 本地日期工具

## Notes

- Decision 2026-12-19: 用户确认要做；放在主线之后，用本地 createdAt 匹配，只在有旧日记时出现，不推送、不打卡、不联网。
- Decision 2026-12-19: 本 story after epic-zero-flicker-continuity 与 epic-visual-tokens（共享 HomeScreen 结构与 token／图标组件）。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径。
- Decision 2026-12-19: 多条匹配全部列出（按年份从新到旧），section 显示匹配篇数，位置在首页日记列表上方。
- Decision 2026-12-19: 用户确认本轮不加设置页里的「那年今日」开关；该功能只随内容出现。
- Decision 2026-12-19: 匹配扫描全部日记（不受首页已加载页限制）；同一年内按 createdAt 从新到旧；显示格式为 `YYYY 年`、`N 篇`。
- Decision 2026-12-19: 「那年今日」区块的样式用 E06 的共享 token；轻量日期查询不算 E02 所禁的日记列表重查。

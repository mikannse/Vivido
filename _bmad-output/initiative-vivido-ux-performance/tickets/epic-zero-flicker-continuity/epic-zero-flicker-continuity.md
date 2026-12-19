---
tracker_id: ""
type: epic
title: "零闪烁的连续性"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-2"]
okrs: ["OKR-2"]
invariants: ["INV-1", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: true
risk: medium
---

# 零闪烁的连续性

## Description

回到首页时保留已加载的列表与滚动位置，只有数据被写过才刷新；切换首页布局不再重新加载；详情页加载时保留上一帧，不整屏闪「加载中…」。来源：头脑风暴第 2 项「零闪烁的连续性」。

## Outcome

用户从详情回到首页、切换布局或打开下一篇时，画面停在原地，只有内容更新，没有跳顶与闪烁。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-2 | 零闪烁连续性：回首页不重置、切布局不重载、详情不整屏闪 | 首页每次 focus 重拉第 0 页并抢滚动；切布局重载；详情整屏 loading | 三处场景走查全部通过 | 场景前后查询数/重渲染数有记录且不增加 | — | 手工走查 + 计数记录 | S1, S2 |

## Invariants

- **INV-1 — 旧数据可用:** The app SHALL keep existing diaries, media, drafts, and backup imports readable after every slice.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Requirements

- **E02-REQ-01 (OKR-2) — 回到首页保留列表与位置:** WHEN the user returns to Home after viewing a diary, Home SHALL keep its loaded pages and its scroll position.
- **E02-REQ-02 — 无变化不重查:** WHEN Home regains focus and diary data has not changed, Home SHALL not query the diary list again.
- **E02-REQ-03 — 数据变过就刷新:** WHEN a diary is created, edited, deleted, or restored from backup, Home SHALL show the change on its next focus.
- **E02-REQ-04 — 刷新不跳顶:** WHEN Home refreshes after a diary change, Home SHALL keep the current scroll position.
- **E02-REQ-05 — 下拉刷新:** WHEN the user pulls down to refresh, Home SHALL reload the first page and reset pagination.
- **E02-REQ-06 — 分页加载:** WHEN the user scrolls to the end of the loaded list, Home SHALL append the next page.
- **E02-REQ-07 — 切布局不重查:** WHEN the user switches the Home layout between timeline and carousel, Home SHALL not query the diary list again.
- **E02-REQ-08 — 切布局保留列表:** WHEN the user switches the Home layout, Home SHALL keep the loaded pages.
- **E02-REQ-09 — 详情保留上一帧:** WHEN Detail loads another diary while a previous diary is displayed, Detail SHALL keep the previous content visible until the new diary arrives.
- **E02-REQ-10 — 轻量进度:** WHEN Detail keeps previous content visible during loading, Detail SHALL show a non-blocking progress indicator.
- **E02-REQ-11 — 到达后替换:** WHEN the new diary arrives, Detail SHALL replace the previous content with the new diary.
- **E02-REQ-12 — 首次加载:** WHEN Detail opens with no previous content, Detail SHALL show its loading state.
- **E02-REQ-13 — 失败可重试:** IF loading a diary fails, THEN Detail SHALL show an error message with a retry action.
- **E02-REQ-14 — 编辑后返回更新:** WHEN the user returns to Detail after editing its diary, Detail SHALL show the updated content without a full-screen loading state.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | 回首页：列表与位置还在，只有数据变过才刷新；切换两种首页布局不重载 | E02-REQ-01…E02-REQ-08 | INV-1, INV-6 | OKR-2 |
| **S2** | 详情页：换一篇时保留上一帧 + 轻进度，数据到达后替换；失败可重试 | E02-REQ-09…E02-REQ-14 | INV-1, INV-6 | OKR-2 |

## Done when

- 首页翻到后续页后进详情再返回，列表与滚动位置仍在；只有新建、编辑、删除或导入过数据后，首页才刷新（OKR-2）。
- 切换首页两种布局（时间线 / 卡片轮播）不触发数据库重载（OKR-2）。
- 打开详情页时先显示上一帧并叠加轻量进度，不出现整屏「加载中…」（OKR-2）。
- `npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 首页布局的视觉重做或布局合并——本轮不做。
- Non-goal: 搜索与筛选状态持久化——本轮不单独做，只做点名的三件。
- Non-goal: 无障碍改造——本轮不做。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 2 项 零闪烁的连续性

## Notes

- Decision 2026-12-19: 用户确认三件一起做：回首页保留列表与位置；切布局不重载；详情保留上一帧。
- Decision 2026-12-19: 代码核对：首页只有两种布局（timeline / carousel），不是头脑风暴所说的三种；已更正。
- Decision 2026-12-19: 切片为 2 个 story：S1 首页连续性（E02-REQ-01…08），S2 详情保帧（E02-REQ-09…14）；两者改不同屏幕文件，无先后依赖。
- Decision 2026-12-19: 本 epic 不单独写 epic PRD：范围/边界已由已确认讨论定下，个人项目 hobby stakes。
- Decision 2026-12-19: 树校验补充：E02 与 E01 共享 `src/services/database.ts`，E02 依赖 E01 的写路径先定（after E01）。
- Note 2026-12-19: Handoff — E07「那年今日」会在首页列表上方落一个区块，沿用 E02 的首页列表结构与刷新机制，并允许一条不影响列表缓存的轻量日期查询。

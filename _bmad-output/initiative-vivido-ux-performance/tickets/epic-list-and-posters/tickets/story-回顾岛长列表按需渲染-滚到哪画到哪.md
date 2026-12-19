---
id: 1
type: story
title: "回顾岛长列表按需渲染：滚到哪画到哪"
parent: epic-list-and-posters
covers: [E05-REQ-01, E05-REQ-02, E05-REQ-03, E05-REQ-04, E05-REQ-05]
okrs: [OKR-5]
invariants: [INV-5, INV-6]
context: [src/screens/DiscoveryScreen.tsx, src/hooks/useDiscovery.ts, src/components/EmptyDiscovery.tsx]
after: [epic-discovery-query-cache]
refined: true
hitl: false
risk: medium
---

# 回顾岛长列表按需渲染：滚到哪画到哪

## Description

回顾岛不再一次性渲染全部结果，改为按视口附近的行按需渲染；未变化的行不重渲，滚动仍能看到全部结果，搜索、筛选、词云仍在列表前方。

## Requirements

- **E05-REQ-01 (OKR-5) — 按需渲染:** WHEN Discovery shows a large result list, it SHALL mount only the rows near the viewport.
- **E05-REQ-02 — 滚得到全部:** WHEN the user scrolls through Discovery results, every result SHALL become visible.
- **E05-REQ-03 — 顶部区域仍在:** WHEN Discovery renders its results, the search, filters, tags, and word cloud SHALL still appear before the rows.
- **E05-REQ-04 — 行级 memo:** WHEN a Discovery row keeps the same props, Discovery SHALL not re-render that row.
- **E05-REQ-05 — 空态不变:** WHEN Discovery has no results, Discovery SHALL still show the existing empty state.

## Invariants & Boundaries

- Binding invariants: `INV-5` (先量基线), `INV-6` (每片可验)
- Must not change: 搜索、时间筛选、标签筛选、月份选择、点词云筛选、清空筛选都仍可操作。
- Must not change: 无结果时仍显示原 EmptyDiscovery；出错时的「重试」入口保留。
- Must not change: 进入详情再返回，回顾岛的结果仍保留。
- Non-goal: 给回顾岛加分页 / 无限滚动；重做结果卡片的视觉。
- Non-goal: 首页日记列表的虚拟化；无障碍改造。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-01 | 100+ 条结果进入回顾岛，看已挂载行数 | 首屏挂载行数 ≤ 20（改前 100+ 全挂） | React DevTools 渲染计数 / 手工 |
| E05-REQ-02 | 从头滚到底 | 最后一条可见，条数一致、无缺行 | 手工走查 |
| E05-REQ-03 | 进入回顾岛 | 搜索、筛选、标签、词云在结果之前，仍可操作 | 手工走查 |
| E05-REQ-04 | 改一个筛选或其他无关状态（每次 fetch 返回新对象，memo 需按值比较） | 未变化行的渲染计数不增加 | 渲染计数 |
| E05-REQ-05 | 搜索无结果 | 仍是原 EmptyDiscovery | 手工走查 |
| INV-5 | 改动前基线 | 记录一次挂载的行数 / 首屏渲染耗时 | 计数 / 计时 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-5 | 改前后同口径复测 | 已挂载行数 / 渲染计数下降，全部结果滚得到 | 渲染计数 |

Verify: 在回顾岛滚动 100+ 条结果：一次只挂载视口附近的行；一直滚到底能看到最后一条；改筛选时未变化的行不重渲；顶部筛选、词云、空态还在。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-list-and-posters/epic-list-and-posters.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径
- context — `src/screens/DiscoveryScreen.tsx`, 当前 ScrollView + `diaries.map` 全量渲染
- context — `src/hooks/useDiscovery.ts`, diaries 状态与筛选加载
- context — `src/components/EmptyDiscovery.tsx`, 空态组件

## Notes

- Decision 2026-12-19: 用户确认热路径第三批「列表滚动按需渲染（memo + 虚拟化）」。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径。
- Decision 2026-12-20: 搜索栏仍在顶部固定；筛选、标签、词云作为列表前置区域随列表滚动（与现在结构一致）。
- Decision 2026-12-20: 本轮不加分页 / 无限滚动，只按需挂载已有全部结果。
- Decision 2026-12-20: 树校验修正：本 story after 仅 epic-discovery-query-cache（共享 DiscoveryScreen / useDiscovery）。
- Note 2026-12-20: 实现提示：筛选后 `searchDiaries` 返回全新对象；行 memo 要用按值比较或稳定字段，否则等于没 memo。

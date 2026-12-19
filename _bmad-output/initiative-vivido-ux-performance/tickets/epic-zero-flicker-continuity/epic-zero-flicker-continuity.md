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
refined: false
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
| OKR-2 | 零闪烁连续性：回首页不重置、切布局不重载、详情不整屏闪 | 首页每次 focus 重拉第 0 页并抢滚动；切布局重载；详情整屏 loading | 三处场景走查全部通过 | 场景前后查询数/重渲染数有记录且不增加 | — | 手工走查 + 计数记录 | 待切片 |

## Invariants

- **INV-1 — 旧数据可用:** The app SHALL keep existing diaries, media, drafts, and backup imports readable after every slice.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Done when

- 首页翻到后续页后进详情再返回，列表与滚动位置仍在；只有新建、编辑、删除、导入、标签等写操作发生后，首页才刷新（OKR-2）。
- 切换三种首页布局不触发数据库重载（OKR-2）。
- 打开详情页时先显示上一帧并叠加轻量进度，不出现整屏「加载中…」（OKR-2）。
- `npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 首页布局的视觉重做或三布局合并——本轮不做。
- Non-goal: 搜索与筛选状态持久化——本轮不单独做，只做点名的三件。
- Non-goal: 无障碍改造——本轮不做。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 2 项 零闪烁的连续性

## Notes

- Decision 2026-12-19: 用户确认三件一起做：回首页保留列表与位置；切布局不重载；详情保留上一帧。

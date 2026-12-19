---
id: 1
type: story
title: "回到首页不跳顶：列表和位置还在，只有变了才刷新"
parent: epic-zero-flicker-continuity
covers: [E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, E02-REQ-05, E02-REQ-06, E02-REQ-07, E02-REQ-08]
okrs: [OKR-2]
invariants: [INV-1, INV-6]
context: [src/screens/HomeScreen.tsx, src/services/database.ts]
after: [epic-writing-trust]
refined: true
hitl: false
risk: medium
---

# 回到首页不跳顶：列表和位置还在，只有变了才刷新

## Description

回到首页时保留已加载的分页和滚动位置；只有新建、编辑、删除或导入过数据才刷新，切换首页两种布局不再重新查询列表。

## Requirements

- **E02-REQ-01 (OKR-2) — 回到首页保留列表与位置:** WHEN the user returns to Home after viewing a diary, Home SHALL keep its loaded pages and its scroll position.
- **E02-REQ-02 — 无变化不重查:** WHEN Home regains focus and diary data has not changed, Home SHALL not query the diary list again.
- **E02-REQ-03 — 数据变过就刷新:** WHEN a diary is created, edited, deleted, or restored from backup, Home SHALL show the change on its next focus.
- **E02-REQ-04 — 刷新不跳顶:** WHEN Home refreshes after a diary change, Home SHALL keep the current scroll position.
- **E02-REQ-05 — 下拉刷新:** WHEN the user pulls down to refresh, Home SHALL reload the first page and reset pagination.
- **E02-REQ-06 — 分页加载:** WHEN the user scrolls to the end of the loaded list, Home SHALL append the next page.
- **E02-REQ-07 — 切布局不重查:** WHEN the user switches the Home layout between timeline and carousel, Home SHALL not query the diary list again.
- **E02-REQ-08 — 切布局保留列表:** WHEN the user switches the Home layout, Home SHALL keep the loaded pages.

## Invariants & Boundaries

- Binding invariants: `INV-1` (旧数据可用), `INV-6` (每片可验)
- Must not change: 下拉刷新仍可强制重载；滚动到列表底部仍能加载下一页。
- Must not change: 首页两种布局的现有视觉（本轮不做视觉重做或布局合并）。
- Must not change: 草稿写入不算日记列表数据变化，不得因此刷新首页。
- Boundary: 本轮不要求切布局后把精确滚动位置从一种布局映射到另一种布局；只要求已加载的数据与页数不丢。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-01 | 首页加载 ≥2 页并滚到中段 → 进详情 → 返回 | 已加载条数不变，滚动位置保持 | 手工走查 + 记录 `getDiariesPaginated` 调用次数 |
| E02-REQ-02 | 首页 → 进详情 → 返回，期间无写入 | 不新增 `getDiariesPaginated` 调用 | 记录查询次数 |
| E02-REQ-02 · 草稿写入 | 在编辑器输入触发草稿自动保存后放弃并回首页 | 不新增 `getDiariesPaginated` 调用 | 记录查询次数 |
| E02-REQ-03 | 新建 / 编辑 / 删除一篇或导入备份后回首页 | 对应条目出现 / 更新 / 移除 | 手工走查 |
| E02-REQ-04 | 首页滚到中段，进详情编辑并返回 | 滚动位置不回顶，列表显示更新后的内容 | 手工走查 |
| E02-REQ-05 | 下拉刷新 | 从第 0 页重载，分页重置为第一页 | 手工走查 + 查询计数 |
| E02-REQ-06 | 滚动到底 | 追加下一页（多 20 条），不丢已有条目 | 手工走查 |
| E02-REQ-07 | 点击布局切换（时间线 ↔ 卡片轮播） | 不调用 `getDiariesPaginated` | 记录查询次数 |
| E02-REQ-08 | 加载 2 页后切布局 | 列表仍保有 40 条，不回到 20 条 | 手工走查 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| INV-1 | 升级前已有的日记、媒体、草稿、备份导入数据 | 改动后仍可正常打开；备份导入仍可用 | 既有 Jest + 手工打开旧数据 / 备份导入 |
| OKR-2 | 修复前后各跑一次上述场景 | 记录每场景的首页查询数（改前每次 focus 重查；改后无变化为 0）与重渲染次数，改后不增加 | 同口径计数记录 |

Verify: 首页翻到第 2 页并滚到中间 → 进详情 → 返回：列表与位置不变且不重新查询；编辑或删除一篇后再回来能看到新内容；切换时间线与卡片轮播布局不触发重新查询。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-zero-flicker-continuity/epic-zero-flicker-continuity.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 2 项 零闪烁的连续性
- context — `src/screens/HomeScreen.tsx`, 当前 useFocusEffect 强制 `loadDiariesPage(0, true)` 并用 rAF 抢回滚动
- context — `src/services/database.ts`, `getDiariesPaginated` 与日记写路径

## Notes

- Decision 2026-12-19: 首页只有两种布局 timeline / carousel（代码为准；脑暴中「三种」已更正）。
- Decision 2026-12-19: 用户确认「回首页保留列表与位置、切布局不重载」；只有新建、编辑、删除或导入过数据才刷新。
- Decision 2026-12-19: 草稿写入不属于日记列表数据变化，不触发首页刷新。
- Decision 2026-12-19: 用户手动下拉刷新属于显式刷新，始终重载（不受「无变化不重查」限制）。
- Decision 2026-12-19: 详情看完返回属于「无数据变化」，首页不得重查。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径执行。
- Decision 2026-12-20: 树校验补充：本 story 依赖 E01 先落定共享的 `database.ts` 写路径（after epic-writing-trust）。

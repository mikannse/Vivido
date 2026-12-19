---
id: 2
type: story
title: "首页翻页查询瘦身：不再统计总数，媒体只取前十条"
parent: epic-discovery-query-cache
covers: [E03-REQ-09, E03-REQ-10, E03-REQ-11]
okrs: [OKR-3]
invariants: [INV-5, INV-6]
context: [src/services/database.ts, src/screens/HomeScreen.tsx]
after: [1]
refined: true
hitl: false
risk: medium
---

# 首页翻页查询瘦身：不再统计总数，媒体只取前十条

## Description

加载日记分页时不再执行无用的 COUNT(*)，媒体只从数据库取每篇前 10 条；返回的日记、标签与媒体顺序保持不变。

## Requirements

- **E03-REQ-09 — 去 COUNT:** WHEN Home loads a page of diaries, the database SHALL not run a COUNT(*) over all diaries.
- **E03-REQ-10 — 媒体只取所需:** WHEN Home loads a page of diaries, the database SHALL return at most 10 media rows per diary.
- **E03-REQ-11 — 页面数据完整:** WHEN Home loads a page of diaries, each diary SHALL still include its tags and its ordered media.

## Invariants & Boundaries

- Binding invariants: `INV-5` (先量基线), `INV-6` (每片可验)
- Must not change: `HomeScreen` 的 PAGE_SIZE 20、`hasMore = 本页是否满 20 条` 的分页语义、下拉刷新与加载更多。
- Must not change: 每篇日记仍带回其标签与按 position 排序的媒体（最多 10 条）。
- Must not change: `getDiariesPaginated` 只有 HomeScreen 调用；调用方的数据形状与显示不变。
- Non-goal: 重写搜索 / 筛选查询；列表虚拟化（E05）。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-09 | 在首页加载一页日记并记录 SQL | 不出现 COUNT(*) 查询 | SQL 日志 / 计数 |
| E03-REQ-10 | 加载一页，其中某篇有 >10 条媒体 | 数据库只返回每篇前 10 条 media | SQL 日志 / 单测 |
| E03-REQ-11 | 加载一页 | 日记的 tags 与按 position 排序的 media 与改前一致 | 单测 + 手工走查 |
| INV-5 | 改动前量基线 | 记录首页分页的查询次数与每页耗时 | 计时 / 计数记录 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-3 | 改前后同口径复测 | 每页查询次数与耗时下降，返回数据不变 | 计时 / 计数 |

Verify: 打开首页并记录 SQL：没有 COUNT(*) 查询；每篇日记的媒体最多返回 10 条；列表显示、标签与媒体顺序与改动前一致。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-discovery-query-cache/epic-discovery-query-cache.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径
- context — `src/services/database.ts`, `getDiariesPaginated` 的 COUNT 与 ROW_NUMBER 全量取媒体
- context — `src/screens/HomeScreen.tsx`, 唯一调用方：`const { diaries: newDiaries } = await getDiariesPaginated(...)`

## Notes

- Decision 2026-12-19: 用户确认去掉 Home 不用的 COUNT、媒体在 SQL 里只取所需行。
- Decision 2026-12-19: `getDiariesPaginated` 的返回值 `total` 没有调用方使用，允许随 COUNT 一起移除。
- Decision 2026-12-19: 本 story after 3.1，因共享 `src/services/database.ts`，按顺序改同一文件的查询层。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径执行。

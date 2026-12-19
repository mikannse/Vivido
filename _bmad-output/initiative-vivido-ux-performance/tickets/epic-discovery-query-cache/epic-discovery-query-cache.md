---
tracker_id: ""
type: epic
title: "回顾岛查询与缓存"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-3"]
okrs: ["OKR-3"]
invariants: ["INV-4", "INV-5", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: true
risk: medium
---

# 回顾岛查询与缓存

## Description

回顾岛筛选变化时保留旧结果直到新结果就绪；词频按数据版本缓存，不随筛选重算；标签不随筛选重拉；去掉每页无用的 COUNT，把启动时的重检查移出热路径。这是热路径三批的第一批。来源：头脑风暴第 3 项。

## Outcome

用户在回顾岛改筛选或搜索词时不再等：旧结果先留着，词云保持准确且不再挡住每次筛选。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-3 | 回顾岛响应：筛选变化不重算词频，同口径复测优于基线 | 未测，先量基线 | 无用 COUNT 移除、启动重检查移出、词频按数据版本缓存、标签不随筛选重拉 | 筛选→结果延迟与词频耗时有前后数值 | — | 同口径计时 + 查询计数 | S1, S2, S3 |

## Invariants

- **INV-4 — 词云口径:** The word cloud SHALL always aggregate the most recent 30 days, independent of active filters.
- **INV-5 — 先量基线:** Each performance batch SHALL measure a baseline before its change and re-measure with the same method after.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Requirements

- **E03-REQ-01 (OKR-3) — 旧结果保留:** WHEN the user changes a Discovery filter or search term, Discovery SHALL keep the current result list visible until the new results arrive.
- **E03-REQ-02 — 新结果替换:** WHEN the new results arrive, Discovery SHALL replace the shown list with the new results.
- **E03-REQ-03 — 筛选不重拉标签:** WHEN a Discovery filter or search term changes, Discovery SHALL not fetch the tag list again.
- **E03-REQ-04 — 聚焦刷新标签:** WHEN Discovery regains focus, Discovery SHALL fetch the tag list again.
- **E03-REQ-05 — 筛选不重算词频:** WHEN a Discovery filter or search term changes, Discovery SHALL reuse the cached word frequency instead of recomputing it.
- **E03-REQ-06 — 内容变后词频更新:** WHEN diary content changes, the next word-frequency request SHALL reflect the changed diaries.
- **E03-REQ-07 — 词云标题:** WHEN the word cloud is shown, Discovery SHALL show exactly one title, 「近 30 天关键词」.
- **E03-REQ-08 — 词云口径:** WHEN the word cloud is computed, Discovery SHALL include only diaries created in the last 30 days regardless of active filters.
- **E03-REQ-09 — 去 COUNT:** WHEN Home loads a page of diaries, the database SHALL not run a COUNT(*) over all diaries.
- **E03-REQ-10 — 媒体只取所需:** WHEN Home loads a page of diaries, the database SHALL return at most 10 media rows per diary.
- **E03-REQ-11 — 页面数据完整:** WHEN Home loads a page of diaries, each diary SHALL still include its tags and its ordered media.
- **E03-REQ-12 — 启动不跑完整性检查:** WHEN the app cold-starts, its startup path SHALL not run PRAGMA integrity_check.
- **E03-REQ-13 — 启动不跑孤儿清理:** WHEN the app cold-starts, its startup path SHALL not run the four orphan cleanup deletes in runIntegrityCheck.
- **E03-REQ-14 — 空闲维护:** WHEN the database is ready and the app becomes idle after a render, it SHALL run integrity and orphan maintenance without blocking interaction.
- **E03-REQ-15 — 孤儿清理有效:** WHEN orphan draft, media, or tag-link rows exist, idle maintenance SHALL delete them.
- **E03-REQ-16 — 完整性检查仍执行:** WHEN idle maintenance runs, it SHALL still run PRAGMA integrity_check and log a non-ok result.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | 回顾岛改筛选：旧结果先留，词频按数据版本缓存、标签不重拉，词云标题说真话 | E03-REQ-01…E03-REQ-08 | INV-4, INV-5, INV-6 | OKR-3 |
| **S2** | 首页分页查询瘦身：去掉无用 COUNT，媒体在 SQL 里只取每篇前 10 条 | E03-REQ-09…E03-REQ-11 | INV-5, INV-6 | OKR-3 |
| **S3** | 启动不干重活：完整性与孤儿清理挪到数据库就绪后的空闲维护 | E03-REQ-12…E03-REQ-16 | INV-5, INV-6 | OKR-3 |

## Done when

- 改动前先用同口径量出基线：回顾岛筛选→结果延迟、词频耗时、每页查询计数（OKR-3, INV-5）。
- 修改筛选或搜索词时旧结果保留到新结果就绪；词频按数据版本缓存，不随筛选变化重算；标签集合不随每次筛选重拉（OKR-3）。
- 每页查询不再执行 Home 不用的 COUNT，媒体查询只取需要的行；启动时的完整性检查与孤儿清理移出热路径（OKR-3）。
- 词云只保留一个准确说法（词频固定为近 30 天、不受当前筛选影响），不再硬编码「本月关键词」或并存多个标题（OKR-3, INV-4）。
- 同口径复测优于基线，`npm run typecheck` 与 `npm test` 通过（OKR-3, INV-5, INV-6）。

## Boundaries

- Non-goal: 启动界面的骨架/加载门禁改造（E04）。
- Non-goal: 列表虚拟化与视频封面（E05）。
- Non-goal: 搜索功能或筛选交互的重新设计。
- Non-goal: 无障碍改造。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径

## Notes

- Decision 2026-12-19: 热路径全部纳入，按「查询与缓存 → 启动体验 → 列表与封面」三批做；本 epic 为第一批。
- Decision 2026-12-19: 切片为 3 个 story：S1 回顾岛查询与词频缓存（E03-REQ-01…08）、S2 分页查询瘦身（E03-REQ-09…11）、S3 启动维护移出热路径（E03-REQ-12…16）。
- Decision 2026-12-19: 三个 story 都碰 `src/services/database.ts`，按 S1 → S2 → S3 串行（S2 after 1，S3 after 2）。
- Decision 2026-12-19: 本 epic 不单独写 epic PRD：范围/边界已定，个人项目 hobby stakes。
- Decision 2026-12-19: 树校验更正：REQ-13 只约束 `runIntegrityCheck` 的四条孤儿 DELETE；`ensureDraftTable` 为旧库一次性 FK 迁移时的 DELETE 属于必要迁移，豁免。
- Decision 2026-12-19: 树校验补充：因共享 `database.ts`，E03 after E02（E02 已 after E01）。
- Note 2026-12-19: 「旧结果先留」在现状里已成立（diaries 不提前清空），本轮作为回归守护；OKR-3 的前后差值只记词频重算次数与筛选→结果延迟等新增变化。
- Note 2026-12-19: 实现提示：`DiscoveryScreen.useFocusEffect(refresh)` 的 refresh 依赖全部筛选条件，直接把标签加载放这里会在筛选时重拉；需把「聚焦时刷新标签」与「筛选时取数」拆开。
- Decision 2026-12-19: 用户确认（E04 细化时）：E03-REQ-14 的时机由「首帧后」改为「数据库就绪并完成一次渲染后」，配合先出壳的启动流程；E03 其余不变。

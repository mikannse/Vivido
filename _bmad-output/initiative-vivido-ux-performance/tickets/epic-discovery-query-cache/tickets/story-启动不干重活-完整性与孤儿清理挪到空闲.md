---
id: 3
type: story
title: "启动不干重活：完整性与孤儿清理挪到空闲"
parent: epic-discovery-query-cache
covers: [E03-REQ-12, E03-REQ-13, E03-REQ-14, E03-REQ-15, E03-REQ-16]
okrs: [OKR-3]
invariants: [INV-5, INV-6]
context: [src/services/database.ts, App.tsx]
after: [2]
refined: true
hitl: false
risk: medium
---

# 启动不干重活：完整性与孤儿清理挪到空闲

## Description

冷启动路径不再跑 PRAGMA integrity_check 与 runIntegrityCheck 的四条孤儿清理；数据库就绪、渲染完成后的空闲再做这两件维护的事，效果照旧。

## Requirements

- **E03-REQ-12 — 启动不跑完整性检查:** WHEN the app cold-starts, its startup path SHALL not run PRAGMA integrity_check.
- **E03-REQ-13 — 启动不跑孤儿清理:** WHEN the app cold-starts, its startup path SHALL not run the four orphan cleanup deletes in runIntegrityCheck.
- **E03-REQ-14 — 空闲维护:** WHEN the database is ready and the app becomes idle after a render, it SHALL run integrity and orphan maintenance without blocking interaction.
- **E03-REQ-15 — 孤儿清理有效:** WHEN orphan draft, media, or tag-link rows exist, idle maintenance SHALL delete them.
- **E03-REQ-16 — 完整性检查仍执行:** WHEN idle maintenance runs, it SHALL still run PRAGMA integrity_check and log a non-ok result.

## Invariants & Boundaries

- Binding invariants: `INV-5` (先量基线), `INV-6` (每片可验)
- Must not change: 启动时仍创建 / 迁移表结构、检查 schema 版本（ensure* 仍执行）；`ensureDraftTable` 在旧库缺 FK 时的一次性迁移可保留其孤儿 DELETE。
- Must not change: 完整性与孤儿清理的语义（同一组 SQL、检测坏库并记录）。
- Must not change: 数据库初始化失败时仍走现有错误提示与「重新尝试」。
- Non-goal: 启动界面骨架 / 字体与数据库并行（E04）。
- Non-goal: 数据库 schema 改变或新增表。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-12 | 冷启动并记录 SQL | 启动路径没有 `PRAGMA integrity_check` | SQL 日志 |
| E03-REQ-13 | 冷启动并记录 SQL | 启动路径没有 `runIntegrityCheck` 的四条孤儿 DELETE（`ensureDraftTable` 的旧库一次性 FK 迁移 DELETE 除外） | SQL 日志 |
| E03-REQ-14 | 数据库就绪后等待空闲 | 空闲后执行完整性与孤儿维护 | 日志 / 观测 |
| E03-REQ-15 | 人为插入孤儿 draft / media / diary_tags 后等空闲 | 三类孤儿被删 | 单测 / 查库 |
| E03-REQ-16 | 模拟 integrity_check 返回非 ok | 空闲维护做检查并记录非 ok 结果 | 单测 / 日志 |
| INV-5 | 改动前量基线 | 记录冷启动到可交互时间与启动 SQL 条数 | 计时 / 计数记录 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-3 | 同口径复测 | 启动到可交互较基线下降，无功能回归 | 计时 / 手工走查 |

Verify: 冷启动的 SQL 记录里没有 PRAGMA integrity_check 与 runIntegrityCheck 的四条孤儿 DELETE（ensureDraftTable 旧库一次性 FK 迁移除外）；应用空闲后出现这两项维护，孤儿记录被清掉；启动到可交互时间对比基线。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-discovery-query-cache/epic-discovery-query-cache.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径
- context — `src/services/database.ts`, `initDatabase` 末尾调用 `runIntegrityCheck`（PRAGMA integrity_check + 4 条孤儿 DELETE）
- context — `App.tsx`, initDatabase 成功后才 `setIsReady(true)`

## Notes

- Decision 2026-12-19: 用户确认「把启动时的完整性和清理检查挪到按需、空闲或写入时；启动不干重活」。
- Decision 2026-12-19: 空闲维护在「数据库就绪并完成一次渲染后」的空闲触发，不阻碍用户交互；完整性与孤儿清理仍会执行。
- Decision 2026-12-19: 「数据库就绪后的空闲」用 React Native 的 `InteractionManager.runAfterInteractions`（或等价的空闲调度）判定。
- Decision 2026-12-19: 空闲维护仍只跑一次（每次冷启动一次），不引入新的定时任务。
- Decision 2026-12-19: 本 story after 3.2，因共享 `src/services/database.ts`，同一文件按顺序改。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径执行。
- Decision 2026-12-19: E03-REQ-13 只约束 `runIntegrityCheck` 的四条孤儿 DELETE，`ensureDraftTable` 的旧库 FK 迁移 DELETE 豁免。
- Decision 2026-12-19: 用户确认（E04 细化时）：E03-REQ-14 的时机由「首帧后」改为「数据库就绪并完成一次渲染后」，配合先出壳的启动流程；E03 其余不变。

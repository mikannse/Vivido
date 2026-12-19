---
id: 2
type: story
title: "打开另一篇也不闪：详情先留上一帧"
parent: epic-zero-flicker-continuity
covers: [E02-REQ-09, E02-REQ-10, E02-REQ-11, E02-REQ-12, E02-REQ-13, E02-REQ-14]
okrs: [OKR-2]
invariants: [INV-1, INV-6]
context: [src/screens/DetailScreen.tsx, src/services/database.ts]
after: []
refined: true
hitl: false
risk: medium
---

# 打开另一篇也不闪：详情先留上一帧

## Description

详情页加载另一篇日记时保留上一屏内容并叠加轻量进度，数据到达后就地替换；从编辑返回直接看到新内容，加载失败可重试。

## Requirements

- **E02-REQ-09 — 详情保留上一帧:** WHEN Detail loads another diary while a previous diary is displayed, Detail SHALL keep the previous content visible until the new diary arrives.
- **E02-REQ-10 — 轻量进度:** WHEN Detail keeps previous content visible during loading, Detail SHALL show a non-blocking progress indicator.
- **E02-REQ-11 — 到达后替换:** WHEN the new diary arrives, Detail SHALL replace the previous content with the new diary.
- **E02-REQ-12 — 首次加载:** WHEN Detail opens with no previous content, Detail SHALL show its loading state.
- **E02-REQ-13 — 失败可重试:** IF loading a diary fails, THEN Detail SHALL show an error message with a retry action.
- **E02-REQ-14 — 编辑后返回更新:** WHEN the user returns to Detail after editing its diary, Detail SHALL show the updated content without a full-screen loading state.

## Invariants & Boundaries

- Binding invariants: `INV-1` (旧数据可用), `INV-6` (每片可验)
- Must not change: 首次进入详情仍然显示加载态；删除、编辑、分享、精致 / 随手记模式切换等已有功能保持不变。
- Must not change: 详情页每次获得焦点都会重新读日记（以便从编辑返回看到更新），只是不再整屏换成「加载中...」。
- Must not change: 删除成功后返回首页、删除失败时提示「删除失败」。
- Boundary: 本轮不加入「上一篇 / 下一篇」的日期标题预览，也不做阅读位置持久化。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-09 | 在详情页点「下一篇」或「上一篇」 | 旧日记内容仍显示到新数据到达 | 手工走查（人为延迟查询） |
| E02-REQ-10 | 同上，处于加载中 | 显示轻量进度指示，界面仍可操作 | 手工观察 |
| E02-REQ-11 | 新数据返回 | 内容换成新日记（标题 / 正文 / 媒体对应） | 手工走查 |
| E02-REQ-12 | 从首页首次打开详情 | 首次仍显示加载态 | 手工走查 |
| E02-REQ-13 | 模拟 `getDiaryById` 抛错 | 显示错误信息与「重试」动作；点重试重新加载 | 单测 / 手工走查 |
| E02-REQ-14 | 编辑保存后返回详情 | 先保留旧帧，新内容到达后就地替换，不整屏 loading | 手工走查 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| INV-1 | 升级前已有的日记、媒体、草稿、备份导入数据 | 改动后仍可正常打开；备份导入仍可用 | 既有 Jest + 手工打开旧数据 / 备份导入 |
| OKR-2 | 场景前后 | 详情加载的重渲染次数与 API 调用按同口径记录，不增加 | 计数记录 |

Verify: 在详情页点「下一篇」：旧的画面先留着，出现细进度条，不出现整屏「加载中...」；加载完换成新日记。编辑后返回直接是新内容；模拟加载失败可重试。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-zero-flicker-continuity/epic-zero-flicker-continuity.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 2 项 零闪烁的连续性
- context — `src/screens/DetailScreen.tsx`, 当前 loading 整屏分支、loadDiary、useFocusEffect
- context — `src/services/database.ts`, getDiaryById / getAdjacentDiaryIds

## Notes

- Decision 2026-12-19: 用户确认详情页保留上一帧，不整屏闪「加载中…」。
- Decision 2026-12-19: 「轻量进度」用详情页顶部的细进度条呈现，不阻挡交互。
- Decision 2026-12-19: 用户确认加载失败时显示错误信息和「重试」动作。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径执行。

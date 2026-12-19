---
id: 1
type: story
title: "写作时看得见草稿已存，切走不丢输入"
parent: epic-writing-trust
covers: [E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-05, E01-REQ-06, E01-REQ-07, E01-REQ-08, E01-REQ-09, E01-REQ-10, E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14]
okrs: [OKR-1]
invariants: [INV-2, INV-6]
context: [src/screens/EditorScreen.tsx, src/services/database.ts]
after: []
refined: true
hitl: false
risk: low
---


# 写作时看得见草稿已存，切走不丢输入

## Description

编辑器顶部按真实写入结果显示草稿状态，并在 AppState 退后台、键盘收起、离开页面时把最新内容兜底写入草稿。回来时，最后写的那句还在。

## Requirements

- **E01-REQ-01 (OKR-1) — 状态可见:** WHEN any draft field changes, the editor SHALL show 「正在写…」 at the top of the editor.
- **E01-REQ-02 — 写入中:** WHEN a draft write starts, the editor SHALL show 「保存中…」 until the write settles.
- **E01-REQ-03 — 写入成功:** WHEN a draft write succeeds, the editor SHALL show 「草稿已存」 with that write's local HH:mm time.
- **E01-REQ-04 — 写入失败:** IF a draft write fails, THEN the editor SHALL show 「草稿未存」.
- **E01-REQ-05 — 防抖自动保存:** WHEN editing stops for 2 seconds, the editor SHALL write the latest draft.
- **E01-REQ-06 — 退后台:** WHEN the app enters the background with unsaved draft changes, the editor SHALL write the latest draft immediately.
- **E01-REQ-07 — 收起键盘:** WHEN the keyboard hides with unsaved draft changes, the editor SHALL write the latest draft immediately.
- **E01-REQ-08 — 离页前:** WHEN an unsaved editor receives a leave request, the editor SHALL write the latest draft before showing the leave dialog.
- **E01-REQ-09 — 放弃:** WHEN the user chooses 「放弃」, the editor SHALL delete the draft and leave.
- **E01-REQ-10 — 保存日记后:** WHEN the diary saves successfully, the editor SHALL delete the draft and not recreate it on leave.
- **E01-REQ-11 — 空内容:** WHEN title, content, and media are all empty, the editor SHALL not write a draft.
- **E01-REQ-12 — 无变化不重写:** WHEN no draft field changed since the last successful write, the editor SHALL not write the draft again.
- **E01-REQ-13 — 恢复草稿的时间:** WHEN the user restores a draft, the editor SHALL show 「草稿已存」 with the draft's stored HH:mm time.
- **E01-REQ-14 — 存草稿退出:** WHEN the user chooses 「存草稿退出」, the editor SHALL leave with the latest draft kept.

## Invariants & Boundaries

- Binding invariants: `INV-2` (状态诚实), `INV-6` (每片可验)
- Must not change: 未保存弹窗原有的 取消 / 放弃（原「不保存」）/ 保存 三条去路的含义，以及「保存日记」本身的写入结果；新增「存草稿退出」按钮。
- Must not change: 草稿内容仍为 title/content/date/media/tags，存放在既有 drafts 表（id 仍为 diaryId 或 `new`）。
- Must not change: 恢复草稿仍走现有「发现草稿」弹窗，本轮不改提示条。
- Must not change: 用户明确选「放弃」后的草稿必须保持已删除，不能因兜底落盘而复活。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-01 | 在标题或正文输入一个字 | 编辑器顶部出现「正在写…」 | 手工走查 |
| E01-REQ-02 | 停手 2 秒触发一次草稿写入 | 写入期间顶部显示「保存中…」 | 手工走查 / 状态机单测 |
| E01-REQ-03 | 草稿写入成功 | 顶部显示「草稿已存 HH:mm」，时间与 drafts.updatedAt 一致 | 手工走查 + 查库 |
| E01-REQ-04 | 让 saveDraft 失败（mock） | 顶部显示「草稿未存」，不出现「草稿已存」 | 单测 / 手工走查 |
| E01-REQ-05 | 输入后停 2 秒 | drafts 表中是最新内容 | 手工走查 + 查库 |
| E01-REQ-06 | 输入后立刻把 App 切到后台 | 再回来时草稿为最新内容 | 手工走查 + 自动化（触发时机单测） |
| E01-REQ-07 | 输入后收起键盘 | drafts 表中是最新内容 | 手工走查 + 查库 + 自动化（触发时机单测） |
| E01-REQ-08 | 输入后按返回 | 未保存弹窗出现时 drafts 已是最新内容 | 手工走查 + 查库 + 自动化（触发时机单测） |
| E01-REQ-09 | 在未保存弹窗点「放弃」 | 草稿被删除并退出编辑器 | 手工走查 + 查库 |
| E01-REQ-10 | 点「保存」保存日记成功后返回 | 草稿已删，离页后没有被重新写回 | 手工走查 + 查库 |
| E01-REQ-11 | 标题、正文为空且无媒体时等到兜底时机 | drafts 中没有新行 | 单测 |
| E01-REQ-12 | 草稿写成后立即切后台或收键盘 | drafts.updatedAt 不变，没有重复写入 | 单测 / 查库 |
| E01-REQ-13 | 有旧草稿时重新进入编辑器并点恢复 | 顶部显示「草稿已存」+ 该草稿 updatedAt 的 HH:mm | 手工走查 |
| E01-REQ-14 | 未保存时按返回并选「存草稿退出」 | 离开编辑器，草稿保留；再进编辑器可恢复两行 | 手工走查 + 查库 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-1 | 三处兜底场景走查 | 最近一次输入仍在，状态只在真实写入成功后显示「草稿已存」 | 手工走查 + 触发时机自动化测试 |

Verify: 新建日记输入两行 → 按返回 → 选「存草稿退出」→ 再进编辑器恢复草稿，两行都在；顶部显示「草稿已存 HH:mm」。切后台、收键盘各做一次，回来恢复的草稿都是最新内容。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-writing-trust/epic-writing-trust.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 1 项 写作信任
- context — `src/screens/EditorScreen.tsx`, 当前 2 秒防抖、离页清定时器、beforeRemove 弹窗
- context — `src/services/database.ts`, Draft 的 saveDraft / getDraft / deleteDraft

## Notes

- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；状态行位置与文案按已确认的讨论执行（编辑器顶部；「草稿已存」而非「已保存」）。
- Decision 2026-12-19: 用户确认细化文案：「正在写…」「保存中…」「草稿未存」「草稿已存」。
- Decision 2026-12-19: 用户确认「草稿已存」的时间取该次成功写入的本地时间（HH:mm）。
- Decision 2026-12-19: 用户确认未保存弹窗新增「存草稿退出」；原「不保存」改名「放弃」，「保存」保留。

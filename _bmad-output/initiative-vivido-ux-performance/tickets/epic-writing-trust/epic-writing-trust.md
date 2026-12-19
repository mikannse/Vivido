---
tracker_id: ""
type: epic
title: "写作信任：草稿已存，切走不丢"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-1"]
okrs: ["OKR-1"]
invariants: ["INV-2", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: true
risk: low
---

# 写作信任：草稿已存，切走不丢

## Description

用户在编辑器顶部看到真实的草稿保存状态，并在 AppState 退后台、键盘收起、离开页面时兜底落盘——不必再担心最后一句没存下来。来源：头脑风暴第 1 项「写作信任」。

## Outcome

用户在写作的任一时刻都能知道草稿是否真的存下来了，切走再回来时最近的输入仍在。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | 草稿保存状态真实；AppState、键盘收起、离页三处兜底落盘 | 无状态行；仅 2 秒防抖；离页清定时器 | 三处兜底与状态行在手工场景全部通过 | 三处兜底有自动化测试覆盖 | — | Jest + 手工走查 | S1 |

## Invariants

- **INV-2 — 状态诚实:** The editor SHALL show 「草稿已存」 only after the draft write succeeds.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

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

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | 写日记时看到真实草稿状态；退后台、收键盘、按返回都能立即落盘，回来还在 | E01-REQ-01…E01-REQ-14 | INV-2, INV-6 | OKR-1 |

## Done when

- 在 AppState 退后台、键盘收起、离开页面后重新进入编辑器，最近一次输入仍在（OKR-1, INV-2）。
- 编辑器顶部的状态来自真实落盘结果：「草稿已存」只在写入成功后出现，失败时不显示已存（INV-2）。
- 「存草稿退出」在保留草稿的情况下离开，回来可恢复；「放弃」删除草稿；「保存」保存日记（OKR-1）。
- `npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 草稿恢复条（弹窗改顶部可收起提示条）——本轮不做。
- Non-goal: 删除可撤销、无障碍改造——本轮不做。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 1 项 写作信任

## Notes

- Decision 2026-12-19: 状态文案明确为「草稿已存」而非「已保存」，以真实落盘为准；用户确认要做这一项。
- Decision 2026-12-19: 本 epic 不单独写 epic PRD：范围与边界已由头脑风暴 + 用户逐项确认落定，个人项目按 hobby stakes 处理，UI 无既有 DESIGN/EXPERIENCE 文件。
- Decision 2026-12-19: 切片为 1 个 story S1，覆盖全部 E01-REQ；状态文案「草稿已存」「正在写…」「保存中…」「草稿未存」经用户确认。
- Decision 2026-12-19: 用户确认未保存弹窗新增「存草稿退出」；原「不保存」改名「放弃」，「保存」保留。

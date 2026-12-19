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
refined: false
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
| OKR-1 | 草稿保存状态真实；AppState、键盘收起、离页三处兜底落盘 | 无状态行；仅 2 秒防抖；离页清定时器 | 三处兜底与状态行在手工场景全部通过 | 三处兜底有自动化测试覆盖 | — | Jest + 手工走查 | 待切片 |

## Invariants

- **INV-2 — 状态诚实:** The editor SHALL show 「草稿已存」 only after the draft write succeeds.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Done when

- 在 AppState 退后台、键盘收起、离开页面后重新进入编辑器，最近一次输入仍在（OKR-1, INV-2）。
- 编辑器顶部的状态来自真实落盘结果：「草稿已存」只在写入成功后出现，失败时不显示已存（INV-2）。
- `npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 草稿恢复条（弹窗改顶部可收起提示条）——本轮不做。
- Non-goal: 删除可撤销、无障碍改造——本轮不做。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 1 项 写作信任

## Notes

- Decision 2026-12-19: 状态文案明确为「草稿已存」而非「已保存」，以真实落盘为准；用户确认要做这一项。

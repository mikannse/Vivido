---
tracker_id: ""
type: epic
title: "冷启动先见界面"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-4"]
okrs: ["OKR-4"]
invariants: ["INV-5", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: true
risk: medium
---

# 冷启动先见界面

## Description

冷启动先渲染导航壳与首页骨架，字体加载与数据库初始化并行，就绪后逐区填入；初始化失败时有超时与重试，不再把整屏「加载中...」挡在最前。这是热路径三批的第二批。来源：头脑风暴第 3 项。

## Outcome

用户冷启动后先看到 Vivido 的界面与骨架，而不是一块空白等待；字体与数据就绪后内容就地填入。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-4 | 冷启动先见界面：不再整屏等字体与数据库 | 全屏「加载中...」直到字体与 initDatabase 完成 | 先出导航壳/骨架，字体与数据并行就绪后填入 | 字体未就绪无可见跳动；失败有超时重试 | — | 手工冷启动走查 + 计时 | S1 |

## Invariants

- **INV-5 — 先量基线:** Each performance batch SHALL measure a baseline before its change and re-measure with the same method after.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Requirements

- **E04-REQ-01 (OKR-4) — 启动先见界面:** WHEN the native app cold-starts, it SHALL render the navigation shell before font loading and database initialization finish.
- **E04-REQ-02 — 首页骨架:** WHEN diary data is not yet ready during startup, Home SHALL show a skeleton in place of the diary list.
- **E04-REQ-03 — 无全屏门禁:** WHILE startup is in progress, the app SHALL not replace the shell with a full-screen 「加载中...」 view.
- **E04-REQ-04 — 并行启动:** WHEN the app cold-starts, the app SHALL start font loading and database initialization in parallel.
- **E04-REQ-05 — 就地填入:** WHEN font loading and database initialization complete, the app SHALL fill the shell with the real Home content in place.
- **E04-REQ-06 — 系统字体先行:** WHILE custom fonts are still loading, the startup shell SHALL use the system font for its text.
- **E04-REQ-07 — 就绪无跳动:** WHEN custom fonts finish loading, the app SHALL switch to custom typography without a full-screen reload or scroll-position jump.
- **E04-REQ-08 — 启动超时:** WHEN initialization is still incomplete after 8 seconds, the app SHALL show an error with a retry action.
- **E04-REQ-09 — 初始化失败:** IF database initialization fails, THEN the app SHALL show an error with a retry action.
- **E04-REQ-10 — 重试:** WHEN the user chooses retry, the app SHALL restart initialization.
- **E04-REQ-11 — 重试成功:** WHEN a retry succeeds, the app SHALL show Home content without an app restart.
- **E04-REQ-12 — 字体失败:** IF custom fonts fail to load, THEN the app SHALL show content with the fallback system font.
- **E04-REQ-13 — Web 不变:** WHEN the platform is web, the app SHALL keep showing the 「Web 版本暂不可用」 screen.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | 冷启动先见壳与首页骨架 → 字体、数据并行就绪后就地填入 → 超时 / 失败可重试 | E04-REQ-01…E04-REQ-13 | INV-5, INV-6 | OKR-4 |

## Done when

- 冷启动先看到导航壳或首页骨架，不被整屏「加载中...」挡住（OKR-4）。
- 字体与数据库并行就绪后逐区填入；字体未就绪时无可见跳动（OKR-4）。
- 初始化失败时有超时与可重试的退路，不卡死在骨架（OKR-4）。
- 冷启动到可交互的时间有前后同口径数值（OKR-4, INV-5）；`npm run typecheck` 与 `npm test` 通过（INV-6）。

## Boundaries

- Non-goal: 视觉大改或启动页品牌动画。
- Non-goal: 字体子集化/裁剪。
- Non-goal: 改动数据库结构。
- Non-goal: 无障碍改造。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径

## Notes

- Decision 2026-12-19: 热路径第二批，用户确认纳入本轮范围。
- Decision 2026-12-19: after E03（共享 database/启动路径）与 E02（首页列表结构），避免并行改同一段代码。
- Decision 2026-12-19: 切片为 1 个 story S1，覆盖全部 E04-REQ（启动壳与骨架 → 填入 → 超时/重试）。
- Decision 2026-12-19: S1 after epic-discovery-query-cache 与 epic-zero-flicker-continuity（共享 database.ts / HomeScreen；树校验要求的跨 epic 依赖）。
- Decision 2026-12-19: 本 epic 不单独写 epic PRD：范围/边界已定，个人项目 hobby stakes。
- Decision 2026-12-20: 超时阈值定为 8 秒。
- Decision 2026-12-20: 8 秒超时只针对数据库初始化；字体加载慢不算超时（用系统字体继续），字体加载失败也回退系统字体。
- Decision 2026-12-20: E03 的空闲维护时机改为「数据库就绪并完成一次渲染后的空闲」（已同步更新 E03）。
- Note 2026-12-20: Handoff — 启动骨架建在 E02 的首页列表结构与刷新/滚动保留之上；数据库初始化与 E03 的首帧后空闲维护相邻，E04 先出壳后仍须在 DB 就绪后的首帧空闲触发维护。

---
id: 1
type: story
title: "冷启动先见界面：骨架先出，字体数据后填，失败可重试"
parent: epic-fast-start
covers: [E04-REQ-01, E04-REQ-02, E04-REQ-03, E04-REQ-04, E04-REQ-05, E04-REQ-06, E04-REQ-07, E04-REQ-08, E04-REQ-09, E04-REQ-10, E04-REQ-11, E04-REQ-12, E04-REQ-13]
okrs: [OKR-4]
invariants: [INV-5, INV-6]
context: [App.tsx, src/screens/HomeScreen.tsx, src/theme/index.ts, src/services/database.ts]
after: [epic-discovery-query-cache, epic-zero-flicker-continuity]
refined: true
hitl: false
risk: medium
---


# 冷启动先见界面：骨架先出，字体数据后填，失败可重试

## Description

冷启动先渲染导航壳与首页骨架，字体和数据库并行就绪后就地填入真实内容；字体未就绪时先用系统字体，8 秒超时或初始化失败时可以重试。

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

## Invariants & Boundaries

- Binding invariants: `INV-5` (先量基线), `INV-6` (每片可验)
- Must not change: 启动时仍创建 / 迁移表结构、检查 schema 版本；E03 的空闲完整性 / 孤儿维护在 DB 就绪后的首帧空闲仍会执行。
- Must not change: 平台为 web 时仍显示「Web 版本暂不可用」；初始化失败仍显示「无法打开日记」+「重新尝试」。
- Must not change: 启动期间数据库初始化只跑一次；重试时再跑一次。
- Non-goal: 字体子集化 / 裁剪；视觉大改或启动页品牌动画；改动数据库结构；无障碍改造。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E04-REQ-01 | 冷启动（真机 / 开发 build） | 字体 / DB 未就绪时就能看到导航壳 | 手工走查 + 录屏 |
| E04-REQ-02 | 启动初期看首页 | 列表区显示骨架，不是空白 / 全屏加载 | 手工走查 |
| E04-REQ-03 | 冷启动全程 | 不出现整屏「加载中...」 | 手工走查 |
| E04-REQ-04 | 冷启动日志 | 字体加载与 initDatabase 同时开始，互不等待 | 日志 / 代码走查 |
| E04-REQ-05 | 字体与 DB 就绪 | 骨架换成真实首页内容，壳没有整屏重启 | 手工走查 |
| E04-REQ-06 | 字体未就绪时看壳文本 | 文本可用（系统字体，不缺字、不空白） | 手工走查 |
| E04-REQ-07 | 字体加载完成 | 换成自定义字体，无整屏重载、无滚动位置跳动 | 手工走查 + 录屏 |
| E04-REQ-08 | 让 DB 初始化挂起 >8 秒 | 8 秒后显示错误 + 重试按钮 | 手工走查（mock 延迟） |
| E04-REQ-09 | 让 initDatabase 抛错 | 显示错误 + 重试 | 单测 / 手工走查 |
| E04-REQ-10 | 点「重新尝试」 | 再次调用 initDatabase | 手工 / 调用计数 |
| E04-REQ-11 | 重试成功 | 显示首页内容，无需重启 App | 手工走查 |
| E04-REQ-12 | 让自定义字体加载失败 | 仍显示内容（系统字体回退） | 手工走查 |
| E04-REQ-13 | 平台为 web | 仍显示「Web 版本暂不可用」 | 手工 / 单测 |
| INV-5 | 改动前量基线 | 记录首帧 / 首屏可见 / 可交互时间与启动 SQL 条数 | 计时 / 计数记录 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-4 | 改前后同口径复测 | 首屏可见时间早于基线（先出壳），无功能回归 | 录屏计时 / 计数 |

Verify: 杀掉 App 后冷启动：先看到导航壳和首页骨架，不是整屏「加载中...」；字体 / 数据就绪后首页就地出现。把数据库初始化改成挂起 8 秒可看到超时错误 + 重试；恢复后点重试能回到首页。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-fast-start/epic-fast-start.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径
- context — `App.tsx`, 当前 `(!isReady && !initError) || !fontsLoaded` 时整屏「加载中...」
- context — `src/screens/HomeScreen.tsx`, 首页列表与 loading 状态
- context — `src/theme/index.ts`, typography 的三款自定义字体
- context — `src/services/database.ts`, initDatabase 的启动路径

## Notes

- Decision 2026-12-19: 用户确认热路径第二批「启动时先出界面，字体与数据库并行；超时/失败可重试」。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径。
- Decision 2026-12-19: 超时阈值定为 8 秒。
- Decision 2026-12-19: 8 秒超时只针对数据库初始化；字体加载慢不算超时（用系统字体继续），字体加载失败也回退系统字体。
- Decision 2026-12-19: E03 的空闲维护时机改为「数据库就绪并完成一次渲染后的空闲」（已同步更新 E03）。
- Note 2026-12-19: Handoff — 使用 E02 的首页列表结构与刷新/滚动保留来搭骨架；与 E03 的初始化 / 空闲维护相邻，先出壳后仍须在 DB 就绪后的首帧空闲执行维护。

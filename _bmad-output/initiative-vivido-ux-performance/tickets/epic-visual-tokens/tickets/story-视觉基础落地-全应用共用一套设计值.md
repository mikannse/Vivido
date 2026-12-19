---
id: 1
type: story
title: "视觉基础落地：全应用共用一套设计值"
parent: epic-visual-tokens
covers: [E06-REQ-01, E06-REQ-02, E06-REQ-03, E06-REQ-04, E06-REQ-05, E06-REQ-06, E06-REQ-07]
okrs: [OKR-6]
invariants: [INV-6]
context: [src/theme/index.ts, App.tsx, src/screens/HomeScreen.tsx, src/screens/DetailScreen.tsx, src/screens/DiscoveryScreen.tsx, src/screens/EditorScreen.tsx, src/screens/SettingsScreen.tsx, src/screens/SharePreviewScreen.tsx, src/components/AudioPlayer.tsx, src/components/AudioRecorder.tsx, src/components/Branding.tsx, src/components/CarouselCard.tsx, src/components/DatePickerModal.tsx, src/components/DiaryCard.tsx, src/components/DiaryContent.tsx, src/components/EmptyDiscovery.tsx, src/components/FilterChips.tsx, src/components/FullScreenGallery.tsx, src/components/MediaPicker.tsx, src/components/MediaViewer.tsx, src/components/StyledDialog.tsx, src/components/TagChip.tsx, src/components/TagEditor.tsx, src/components/TimelineCard.tsx, src/components/VideoPoster.tsx, src/components/WordCloud.tsx]
after: [epic-writing-trust, epic-zero-flicker-continuity, epic-discovery-query-cache, epic-fast-start, epic-list-and-posters]
refined: true
hitl: false
risk: low
---

# 视觉基础落地：全应用共用一套设计值

## Description

在 src/theme 建立颜色、字体、间距、圆角、阴影五类共享 token，并让全应用的页面与组件样式改用这套值；布局、文案与交互保持不变。

## Requirements

- **E06-REQ-01 (OKR-6) — 共享 token:** The app SHALL export shared color, typography, spacing, radius, and shadow tokens from src/theme.
- **E06-REQ-02 — 颜色走 token:** WHEN a screen or component sets a hardcoded style color, it SHALL use a shared color token.
- **E06-REQ-03 — 字体走 token:** WHEN a screen or component renders text, it SHALL use shared typography tokens for font family, size, and line height.
- **E06-REQ-04 — 间距走 token:** WHEN a screen or component sets margin, padding, or gap, it SHALL use a shared spacing token.
- **E06-REQ-05 — 圆角走 token:** WHEN a screen or component sets borderRadius, it SHALL use a shared radius token.
- **E06-REQ-06 — 阴影走 token:** WHEN a screen or component sets shadow or elevation, it SHALL use a shared shadow token.
- **E06-REQ-07 — 观感保持:** WHEN the tokens are applied, the app SHALL keep its current layout, copy, and interactions.

## Invariants & Boundaries

- Binding invariants: `INV-6` (每片可验)
- Must not change: 页面布局、文案、交互与功能；本轮只是把值的来源换成 token。
- Must not change: 已导出的 `colors` / `typography` / `alpha` 的调用方可继续使用。
- Non-goal: 无障碍改造（读屏标签、44pt 命中区、对比度、系统字号、减弱动效）。
- Non-goal: 视觉大改、首页布局合并；新增统一 Button / EmptyState 组件库。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E06-REQ-01 | 查看 `src/theme` 导出 | 有颜色、字体、间距、圆角、阴影五类共享 token | 代码走查 |
| E06-REQ-02 | grep `App.tsx` + `src/screens` + `src/components`（`src/theme` 除外）中的硬编码样式颜色 | 0 处硬编码颜色（hex / rgba）；数据驱动的 tag.color 与 DB 默认值不算 | grep + 手工走查 |
| E06-REQ-03 | grep 非主题文件的 fontFamily / fontSize / lineHeight 字面量 | 0 处硬编码 | grep |
| E06-REQ-04 | grep 非主题文件的 margin / padding / gap 数字 | 0 处硬编码（0 与尺寸除外） | grep + 手工走查 |
| E06-REQ-05 | grep 非主题文件的 borderRadius 数字 | 0 处硬编码 | grep |
| E06-REQ-06 | grep 非主题文件的 shadow / elevation 数字 | 0 处硬编码 | grep |
| E06-REQ-07 | 改前后逐一看各屏幕与共用组件（含弹窗、全屏画廊） | 布局、文案、交互一致；值来源变为 token | 截图对比 + 手工走查 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-6 | 改前后跑同一套 grep | 硬编码计数降到 0；五类 token 存在 | grep 计数 |

Verify: 查看 src/theme：五类 token 都有导出；App.tsx + src/screens + src/components 内非零硬编码的颜色 / 字号 / 间距 / 圆角 / 阴影字面量清零（src/theme 除外；数据驱动的 tag.color 与 DB 默认值除外）；各屏幕与共用组件截图对比，布局、文案、交互不变。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-visual-tokens/epic-visual-tokens.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 5 项 底线
- context — `src/theme/index.ts`, 现有 colors / typography / alpha
- context — `App.tsx` 与 `src/screens/*.tsx`、`src/components/*.tsx`, 当前硬编码的样式值

## Notes

- Decision 2026-12-19: 用户确认「统一视觉 token + 字符图标换统一图标」要做；无障碍先不做。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径。
- Decision 2026-12-19: token 值取自现有观感，不做视觉重设计；不新建统一 Button / EmptyState 等组件库。
- Decision 2026-12-19: 范围 = `App.tsx`、`src/screens/`、`src/components/` 内所有可见样式（`src/theme` 除外）；字面量清零不含 0、宽高尺寸、opacity、zIndex；数据驱动的 `tag.color` 与 DB 默认值不算硬编码样式颜色。
- Decision 2026-12-19: 本轮只是把值换成 token，不要求像素级完全一致；布局、文案、交互保持一致即可。

---
id: 2
type: story
title: "视频封面只生成一次：选片即存，卡片与详情复用"
parent: epic-list-and-posters
covers: [E05-REQ-06, E05-REQ-07, E05-REQ-08, E05-REQ-09, E05-REQ-10, E05-REQ-11, E05-REQ-12]
okrs: [OKR-5]
invariants: [INV-1, INV-5, INV-6]
context: [src/components/VideoPoster.tsx, src/components/TimelineCard.tsx, src/components/CarouselCard.tsx, src/screens/DetailScreen.tsx, src/screens/EditorScreen.tsx, src/services/storage.ts, src/services/database.ts]
after: [epic-discovery-query-cache, epic-zero-flicker-continuity]
refined: true
hitl: false
risk: medium
---

# 视频封面只生成一次：选片即存，卡片与详情复用

## Description

视频封面在选片或首次显示时生成一次并持久化；之后卡片与详情重新挂载都直接复用，不再每次调用 generateThumbnailsAsync。生成失败或旧视频没有封面时仍能正常显示。

## Requirements

- **E05-REQ-06 — 选片生成海报:** WHEN the user selects a video, the app SHALL generate one poster and persist it with that video.
- **E05-REQ-07 — 首见补海报:** WHEN a video without a stored poster is first shown, the app SHALL generate and persist its poster once.
- **E05-REQ-08 — 复用不重算:** WHEN a card or Detail shows a video with a stored poster, it SHALL reuse that poster without regenerating a thumbnail.
- **E05-REQ-09 — 失败回退:** IF poster generation fails, THEN the app SHALL keep the video usable and show the fallback poster.
- **E05-REQ-10 — 删除时删海报:** WHEN a diary or video is deleted, the app SHALL delete its persisted poster file.
- **E05-REQ-11 — 未保存的临时海报:** WHEN the user removes a selected video or discards the diary, the app SHALL delete its temporary poster file.
- **E05-REQ-12 — 并发生成去重:** WHEN several views request the same missing poster at once, the app SHALL generate that poster only once.

## Invariants & Boundaries

- Binding invariants: `INV-1` (旧数据可用), `INV-5` (先量基线), `INV-6` (每片可验)
- Must not change: 视频播放、删除、编辑、备份导入导出与媒体排序不变。
- Must not change: 备份中的 media.thumbnail 仍随导出 / 导入保留。
- Must not change: 图片与音频不新增海报 / 缩略图生成。
- Non-goal: 图片转缩略图 / 降分辨率；视频转码；布局合并；无障碍改造。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E05-REQ-06 | 在编辑器选一段视频并保存日记 | media.thumbnail 有值且指向持久化文件；重启后仍可用 | 手工走查 + 查库 / 查文件 |
| E05-REQ-07 | 旧视频无 thumbnail，首次显示 | 生成一次并写入 thumbnail；之后复用 | 手工走查 + 查库 |
| E05-REQ-08 | 已有海报的视频在卡片 / 详情间再次挂载 | 不调用 `generateThumbnailsAsync`，显示同一张海报 | 调用计数 / 手工 |
| E05-REQ-09 | 让海报生成失败（mock） | 仍显示 fallback（「视频 / 点击播放」），不崩，视频可打开 | 手工 / 单测 |
| E05-REQ-10 | 删除含视频的日记 | 海报文件随媒体一起删除 | 查文件系统 |
| E05-REQ-11 | 选片后移除该视频 / 弃写日记 | 临时海报文件被删除 | 查文件系统 |
| E05-REQ-12 | 让同一个无海报视频在卡片与详情同时首次显示 | generateThumbnailsAsync 只调用一次 | 调用计数 |
| INV-1 | 有旧视频无 thumbnail 的日记 | 仍能正常显示 / 打开，数据不丢 | 手工走查 + Jest |
| INV-5 | 改动前基线 | 记录卡片挂载后 `generateThumbnailsAsync` 的调用次数 | 调用计数 / 计时 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-5 | 改前后同口径复测 | 海报生成次数下降，无功能回归 | 调用计数 |

Verify: 选一段视频 → 保存日记；卡片与详情里看到同一张封面，返回再进不重新生成（记录 generateThumbnailsAsync 次数）；冷启动后再打开仍复用；让 generateThumbnailsAsync 抛错模拟失败不崩；删除日记后封面文件也被删。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-list-and-posters/epic-list-and-posters.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径
- context — `src/components/VideoPoster.tsx`, 挂载时 `player.generateThumbnailsAsync([0.1])`
- context — `src/components/TimelineCard.tsx`, 卡片用 VideoPoster 并开启 enableGeneratedThumbnail
- context — `src/components/CarouselCard.tsx`, 轮播封面同样开启生成
- context — `src/screens/DetailScreen.tsx`, 详情视频启用生成
- context — `src/screens/EditorScreen.tsx`, 选片时新 MediaItem 没有 thumbnail
- context — `src/services/storage.ts`, `deleteDiaryMedia` 已会删 thumbnail
- context — `src/services/database.ts`, media.thumbnail 字段读写

## Notes

- Decision 2026-12-19: 用户确认热路径第三批「视频封面只生成一次并持久化复用」。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径。
- Decision 2026-12-20: 持久化复用已有的 `media.thumbnail` 字段与存储路径，不新增数据库列。
- Decision 2026-12-20: 选片时生成的海报在日记保存时随 media 一起写入；删除日记时沿用 deleteDiaryMedia 清理。
- Decision 2026-12-20: 旧视频没有 thumbnail 时首次显示会生成一次并持久化；生成失败则显示现有 fallback，不阻塞使用。
- Decision 2026-12-20: 树校验修正：本 story after epic-discovery-query-cache 与 epic-zero-flicker-continuity（共享 DetailScreen / database.ts / 卡片）。
- Note 2026-12-20: 生成只在开启了 enableGeneratedThumbnail 的卡片 / 详情发生；MediaViewer 与 MediaPicker 只消费已存的 thumbnail。
- Decision 2026-12-20: 「首见生成」只发生在卡片与详情（原本开启 enableGeneratedThumbnail 的位置）；MediaViewer 与 MediaPicker 只消费已存封面。

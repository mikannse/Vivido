---
tracker_id: ""
type: epic
title: "列表与封面流畅"
parent: "initiative-vivido-ux-performance"
covers: ["CAP-5"]
okrs: ["OKR-5"]
invariants: ["INV-1", "INV-5", "INV-6"]
sources:
  - _bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md
companions: []
after: []
refined: true
risk: medium
---

# 列表与封面流畅

## Description

回顾岛列表按需渲染、列表项缓存，视频封面只生成一次并持久化复用——滚动更顺，回来不再重新解码。这是热路径三批的第三批。来源：头脑风暴第 3 项。

## Outcome

用户在很长的一串回顾结果里滚动、在下拉与返回之间来回时，界面保持顺滑，视频封面不重复生成。

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-5 | 列表与封面：memo + 虚拟化；视频封面只生成一次并持久化 | 回顾岛 ScrollView 全量渲染；视频封面每次挂载重生成 | 回顾岛改按需渲染；视频封面复用持久化海报 | 滚动前后重复生成/重渲染次数较基线下降 | — | 计数 + 手工走查 | S1, S2 |

## Invariants

- **INV-1 — 旧数据可用:** The app SHALL keep existing diaries, media, drafts, and backup imports readable after every slice.
- **INV-5 — 先量基线:** Each performance batch SHALL measure a baseline before its change and re-measure with the same method after.
- **INV-6 — 每片可验:** Every slice SHALL pass `npm run typecheck` and `npm test` before acceptance.

## Requirements

- **E05-REQ-01 (OKR-5) — 按需渲染:** WHEN Discovery shows a large result list, it SHALL mount only the rows near the viewport.
- **E05-REQ-02 — 滚得到全部:** WHEN the user scrolls through Discovery results, every result SHALL become visible.
- **E05-REQ-03 — 顶部区域仍在:** WHEN Discovery renders its results, the search, filters, tags, and word cloud SHALL still appear before the rows.
- **E05-REQ-04 — 行级 memo:** WHEN a Discovery row keeps the same props, Discovery SHALL not re-render that row.
- **E05-REQ-05 — 空态不变:** WHEN Discovery has no results, Discovery SHALL still show the existing empty state.
- **E05-REQ-06 — 选片生成海报:** WHEN the user selects a video, the app SHALL generate one poster and persist it with that video.
- **E05-REQ-07 — 首见补海报:** WHEN a video without a stored poster is first shown, the app SHALL generate and persist its poster once.
- **E05-REQ-08 — 复用不重算:** WHEN a card or Detail shows a video with a stored poster, it SHALL reuse that poster without regenerating a thumbnail.
- **E05-REQ-09 — 失败回退:** IF poster generation fails, THEN the app SHALL keep the video usable and show the fallback poster.
- **E05-REQ-10 — 删除时删海报:** WHEN a diary or video is deleted, the app SHALL delete its persisted poster file.
- **E05-REQ-11 — 未保存的临时海报:** WHEN the user removes a selected video or discards the diary, the app SHALL delete its temporary poster file.
- **E05-REQ-12 — 并发生成去重:** WHEN several views request the same missing poster at once, the app SHALL generate that poster only once.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | 回顾岛长列表改为按需渲染：行件 memo、滚动看到全部、顶部筛选与词云仍在 | E05-REQ-01…E05-REQ-05 | INV-5, INV-6 | OKR-5 |
| **S2** | 视频封面只生成一次：选片 / 首见持久化，卡片与详情复用，失败回退，删除清理 | E05-REQ-06…E05-REQ-12 | INV-1, INV-5, INV-6 | OKR-5 |

## Done when

- 改动前量出基线：回顾岛长列表的渲染情况与视频封面生成次数（INV-5）。
- 回顾岛不再用 ScrollView 一次性渲染全部结果，改为按需渲染；列表项使用 memo（OKR-5）。
- 视频封面在选片/首次生成后持久化；卡片与详情重新挂载时复用，不再每次挂载都 generateThumbnailsAsync（OKR-5）。
- 已有视频没有缩略图的日记仍能正常显示，不丢数据（INV-1）。
- 复测显示重复生成/重渲染次数低于基线，`npm run typecheck` 与 `npm test` 通过（OKR-5, INV-5, INV-6）。

## Boundaries

- Non-goal: 图片转缩略图/降分辨率。
- Non-goal: 布局合并、视觉大改。
- Non-goal: 无障碍改造。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/initiative-vivido-ux-performance.md`, Capabilities / OKRs
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径

## Notes

- Decision 2026-12-19: 热路径第三批，用户确认纳入本轮范围。
- Decision 2026-12-19: after E03 与 E02：共享 useDiscovery 查询缓存与详情/卡片渲染。
- Decision 2026-12-19: 切片为 2 个 story：S1 回顾岛长列表按需渲染（E05-REQ-01…05）、S2 视频封面持久化（E05-REQ-06…12，含 11/12 边界补充）。
- Decision 2026-12-19: 树校验修正依赖：S1 after epic-discovery-query-cache；S2 after epic-discovery-query-cache 与 epic-zero-flicker-continuity（共享 DetailScreen / database.ts）。S1 与 S2 改的文件不重叠，互不依赖。
- Decision 2026-12-19: 本 epic 不单独写 epic PRD：范围/边界已定，个人项目 hobby stakes。
- Decision 2026-12-19: 校验补充 E05-REQ-11（移除/弃写时删临时海报）与 E05-REQ-12（并发首次显示只生成一次），S2 覆盖扩至 06…12。
- Decision 2026-12-19: 「首见生成」只发生在卡片与详情（原本开启 enableGeneratedThumbnail 的位置）；MediaViewer 与 MediaPicker 只消费已存封面。

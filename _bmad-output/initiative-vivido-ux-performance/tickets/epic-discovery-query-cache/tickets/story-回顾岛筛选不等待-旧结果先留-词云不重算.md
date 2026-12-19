---
id: 1
type: story
title: "回顾岛筛选不等待：旧结果先留，词云不重算"
parent: epic-discovery-query-cache
covers: [E03-REQ-01, E03-REQ-02, E03-REQ-03, E03-REQ-04, E03-REQ-05, E03-REQ-06, E03-REQ-07, E03-REQ-08]
okrs: [OKR-3]
invariants: [INV-4, INV-5, INV-6]
context: [src/hooks/useDiscovery.ts, src/screens/DiscoveryScreen.tsx, src/services/database.ts, src/utils/wordcloud.ts]
after: [epic-zero-flicker-continuity]
refined: true
hitl: false
risk: medium
---

# 回顾岛筛选不等待：旧结果先留，词云不重算

## Description

改筛选或搜索词时，旧结果留在屏幕上直到新结果到达；词频按数据版本缓存、不随筛选重算，标签列表不随筛选重拉；词云只留一个准确的「近 30 天关键词」标题。

## Requirements

- **E03-REQ-01 (OKR-3) — 旧结果保留:** WHEN the user changes a Discovery filter or search term, Discovery SHALL keep the current result list visible until the new results arrive.
- **E03-REQ-02 — 新结果替换:** WHEN the new results arrive, Discovery SHALL replace the shown list with the new results.
- **E03-REQ-03 — 筛选不重拉标签:** WHEN a Discovery filter or search term changes, Discovery SHALL not fetch the tag list again.
- **E03-REQ-04 — 聚焦刷新标签:** WHEN Discovery regains focus, Discovery SHALL fetch the tag list again.
- **E03-REQ-05 — 筛选不重算词频:** WHEN a Discovery filter or search term changes, Discovery SHALL reuse the cached word frequency instead of recomputing it.
- **E03-REQ-06 — 内容变后词频更新:** WHEN diary content changes, the next word-frequency request SHALL reflect the changed diaries.
- **E03-REQ-07 — 词云标题:** WHEN the word cloud is shown, Discovery SHALL show exactly one title, 「近 30 天关键词」.
- **E03-REQ-08 — 词云口径:** WHEN the word cloud is computed, Discovery SHALL include only diaries created in the last 30 days regardless of active filters.

## Invariants & Boundaries

- Binding invariants: `INV-4` (词云口径), `INV-5` (先量基线), `INV-6` (每片可验)
- Must not change: 点击词云里的词仍把该词填入搜索并触发筛选；清空筛选、时间筛选、月份选择的现有行为不变。
- Must not change: 词云的分词、停用词与级别算法（`utils/wordcloud`）不变；仍只显示 Top 20。
- Must not change: 首次进入回顾岛仍加载数据；出错时的「重试」入口保留。
- Non-goal: 结果列表虚拟化 / 分页（E05）。

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-01 | 在回顾岛改一个标签 / 输入搜索词（人为延迟查询） | 旧列表仍显示，直到新结果到达 | 手工走查 |
| E03-REQ-02 | 新结果返回 | 列表替换为新结果 | 手工走查 |
| E03-REQ-03 | 连续改筛选 / 搜索词 | `getAllTags` 调用数不增加 | 记录调用次数 |
| E03-REQ-04 | 离开回顾岛（例如去编辑器新建标签）再回来 | 标签列表重新拉取，新标签可见 | 手工走查 |
| E03-REQ-05 | 连续改筛选 / 搜索词 | 不重新扫描正文算词频（缓存命中） | 计时 / 记录词频计算次数 |
| E03-REQ-06 | 新建 / 编辑 / 删除近 30 天的日记后回顾 | 词云含新词 / 去掉已删词 | 手工走查 |
| E03-REQ-07 | 看词云区 | 只有一个标题「近 30 天关键词」；没有「本月关键词」与隐藏文本 | 手工走查 + grep |
| E03-REQ-08 | 改时间筛选 / 标签 / 搜索词后看词云 | 词云内容不变（仍为近 30 天全量口径） | 手工走查 |
| INV-4 | 近 30 天之外有日记 | 词云不统计这部分的词 | 单测 + 手工走查 |
| INV-5 | 改动前量基线 | 记录筛选→结果延迟、词频耗时、标签查询数 | 计时 / 计数记录 |
| INV-6 | 实现完成 | `npm run typecheck` 与 `npm test` 都通过 | 运行这两条命令 |
| OKR-3 | 修复前后同口径复测 | 改筛选时词频重算次数为 0，筛选→结果延迟低于基线 | 计时 / 计数 |

Verify: 在回顾岛改一个标签筛选：旧结果先不动，新结果到了再替换；过程中 getAllTags 不再被重调；改筛选后词频不再重新扫描正文；词云顶部只出现一个「近 30 天关键词」。

## References

- parent — `_bmad-output/initiative-vivido-ux-performance/tickets/epic-discovery-query-cache/epic-discovery-query-cache.md`, Requirements
- source — `_bmad-output/brainstorming/brainstorm-vivido-ux-performance-2026-12-19/ideas.md`, 第 3 项 首页与回顾岛热路径
- context — `src/hooks/useDiscovery.ts`, fetchData 每次筛选并行重拉 search / tags / word frequency
- context — `src/screens/DiscoveryScreen.tsx`, 三个词云标题并存（「本月关键词」/ 隐藏文本 / 提示）
- context — `src/services/database.ts`, getWordFrequency / getAllTags / searchDiaries
- context — `src/utils/wordcloud.ts`, 词频启发式（不改）

## Notes

- Decision 2026-12-19: 用户确认「词频按数据版本缓存（筛选变了不重算词云，只重筛列表）」「标签不随筛选重拉」。
- Decision 2026-12-19: 词云固定为近 30 天、不受当前筛选影响（INV-4）；只保留一个准确标题「近 30 天关键词」。
- Decision 2026-12-19: 「数据版本」以日记内容 / 存在性变化为准（新建、编辑、删除、导入）；只阅读或改筛选不触发重算。
- Decision 2026-12-19: 近 30 天窗口跨过零点后，词云缓存要能反映新窗口（不能因为缓存而永远冻结在旧窗口）。
- Decision 2026-12-19: 个人项目 hobby stakes，未另开 UX 设计文档；界面细节按头脑风暴与讨论口径执行。
- Decision 2026-12-20: 树校验补充：本 story 依赖 E02 的首页刷新/共享 `database.ts` 改动先落定（after epic-zero-flicker-continuity）。

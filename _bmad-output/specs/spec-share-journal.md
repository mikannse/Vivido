---
title: Vivido 日记分享手账长图
type: feature
created: 2026-12-27
status: done
baseline_commit: 57445e7b24f68c79d5f3254d5ca6a71c1d1c6c6b
---
<frozen-after-approval reason="已确认的分享设计">

## 目标
以[《窗边的下午》](https://chatgpt.com/space/page_8f7b689f4d1481919c52ab621e37bb26)为视觉基准。让用户将图文日记完整导出为温暖、简约的手账，解决原有模板正文与图片截断问题。

## 边界
保留标题开关与标签隐私，保留原图顺序及画面。只读日记。沿用系统单图分享，不改变编辑器和存储格式。对外分享范围若有变化需另行确认。

## 场景
|输入|预期|异常|
|---|---|---|
|无图或无标题|淡横线正文，空标题不占位|无图不留相框|
|多图|首图在正文前，其余照片自适应排布|加载失败提示留在图外|
|超长内容|逐页保存，分享当前页|权限拒绝或部分失败时明确告知|

</frozen-after-approval>

## 代码与任务
- [x] src/utils/shareLayout.ts 按实际行高和图片比例安排分页，约束位图像素数。
- [x] src/components/SharePaper.tsx 使用米白纸纹、手写日期、短划线、宋体、相纸阴影、胶带和居中署名。
- [x] src/screens/SharePreviewScreen.tsx 移除截断，测量内容，使用 src/services/share.ts 逐页截图和清理。多页可定位当前页。
- [x] tests/share*.test.* 验证排序、分页、标题、失败提示与多页操作。

## 验收
- 给定 10 张横竖照片和超过 40 行正文，当生成预览时，所有有效照片和正文均按顺序出现一次，换页不切断行和照片。
- 给定多页预览，当保存全部时，逐页处理并报告未保存页。当分享时，仅发送当前页。

## 设计说明
正文沿实际横线排版。两张相邻竖图并排，横图单排。保留单页操作。

## 验证
运行 npx tsc --noEmit 和 npm test -- --runInBand。真机核对预览与保存图片及高像素设备内存。

## 验证记录

46 套测试共 497 项通过，TypeScript 检查通过。Android 模拟器使用示例数据验证了单页保存、10 张图片和长文分为 4 页、从第 2 页保存全部以及调起系统分享面板。未向外发送图片。模拟器验证后针对单张竖图、返回保护和文字完整性做了修正，并重新运行自动化测试。iOS 和实体设备内存表现仍需验证。

## Suggested Review Order

**排版与导出**

- 按屏幕像素预算安排文字行与照片。
  [shareLayout.ts:27](../../src/utils/shareLayout.ts#L27)
- 核对原生文字测量与纸张绘制。
  [SharePaper.tsx:15](../../src/components/SharePaper.tsx#L15)
- 核对逐页保存、失败提示和临时文件清理。
  [SharePreviewScreen.tsx:152](../../src/screens/SharePreviewScreen.tsx#L152)

**测试**

- 验证照片顺序与分页边界。
  [share-layout.test.ts:7](../../tests/share-layout.test.ts#L7)
- 验证标题、完整性和分享操作。
  [share-title.test.tsx:69](../../tests/share-title.test.tsx#L69)

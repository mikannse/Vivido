---
title: '视觉基础落地：全应用共用一套设计值'
type: feature
ticket: 1
created: '2026-12-19'
status: built
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - src/theme/index.ts
  - App.tsx
  - src/screens/HomeScreen.tsx
  - src/screens/DetailScreen.tsx
  - src/screens/DiscoveryScreen.tsx
  - src/screens/EditorScreen.tsx
  - src/screens/SettingsScreen.tsx
  - src/screens/SharePreviewScreen.tsx
  - src/components
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E06-REQ-01, E06-REQ-02, E06-REQ-03, E06-REQ-04, E06-REQ-05, E06-REQ-06, E06-REQ-07, INV-6, OKR-6

**Problem:** Colors, type sizes, margins/paddings/gaps, radii and shadows are repeated as literals across screens/components, so drift and inconsistent visuals can creep in and a redesign would require dozens of unrelated edits.

**Approach:** Finish `src/theme` as the single source: shared color tokens, typography/font-size/line-height tokens, spacing tokens, radius tokens and shadow tokens. Mechanically replace literal style values across `App.tsx`, `src/screens/` and `src/components/` with those tokens while preserving layout, copy, interactions and existing exported `colors` / `typography` / `alpha` APIs. This is a value-source change only, not a visual redesign.

## Boundaries & Constraints

**Always:** INV-6 — typecheck and tests green. Keep existing exported `colors`, `typography`, `alpha` usable; existing call sites must keep working. Keep layout, copy and interactions unchanged (minor pixel differences from a clean scale are allowed; structure/behavior must not change). Scope = `App.tsx`, `src/screens/*`, `src/components/*`, with `src/theme/index.ts` as the token definition. `src/theme` is excluded from hardcoded-literal counts. Excluded from "hardcoded" too: `0`/negative derived values, width/height/min/max/flex, opacity, zIndex, borderWidth/hairline widths, data-driven `tag.color`, and DB defaults. Measure the baseline immediately before this story with the same audit that will run after.

**Never:** No accessibility work (labels, hit areas, contrast, dynamic type, reduced motion), no visual redesign/layout merge, no new Button/EmptyState component library, no tone/palette redesign, no new dependencies. Do not touch behavior or copy. Do not delete old theme exports. Do not leave any non-zero hardcoded color, font family/size/lineHeight literal, numeric margin/padding/gap literal, numeric borderRadius literal, or numeric shadow/elevation literal in the UI scope.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E06-REQ-01 | shared tokens | inspect `src/theme` exports | shared `colors`, `typography` (+ font size/line-height tokens), `spacing`, `radius`, `shadows` exist; old exports intact | — |
| E06-REQ-02 | colors | audit `App.tsx` + screens + components | zero hex/rgba literals (exclusions only data-driven/DB); style colors reference shared tokens/`alpha` | — |
| E06-REQ-03 | typography | same audit | zero numeric `fontSize` / `lineHeight` / `fontFamily` string literals; tokens used for family, size, line height | — |
| E06-REQ-04 | spacing | same audit | zero numeric margin/padding/gap literals; spacing tokens used (0/dimensions exempt) | — |
| E06-REQ-05 | radius | same audit | zero numeric borderRadius literals (including corner-specific); radius tokens used | — |
| E06-REQ-06 | shadow/elevation | same audit | zero numeric shadow*/elevation literals; shadow token styles used | — |
| E06-REQ-07 | appearance | before/after review | layout, copy, interactions same; only value sources changed; behavior tests still pass | — |
| INV-6 | checks | done | typecheck + full tests + lint + Prettier pass | — |
| OKR-6 | outcome | before → after same audit | hardcoded violations drop to 0; record per-category before/after counts and token inventory | — |

</frozen-after-approval>

## Code Map

- `src/theme/index.ts` — current `typography` (only `title`/`body`/`appName` font families), `colors` (8 base colors), `alpha()`. Extend **without breaking** these exports. Add named color tokens covering the 52 existing UI colors (or semantic equivalents using `alpha` for opacity variants); typography/font-size/line-height tokens; `spacing`; `radius`/radii; `shadows` (prefer complete style objects for spread). Keep semantic names stable.
- UI sweep scope (all 26 files): `App.tsx`; `src/screens/{Home,Detail,Discovery,Editor,Settings,SharePreview}Screen.tsx`; `src/components/{AudioPlayer,AudioRecorder,Branding,CarouselCard,DatePickerModal,DiaryCard,DiaryContent,EmptyDiscovery,FilterChips,FullScreenGallery,MediaPicker,MediaViewer,StyledDialog,TagChip,TagEditor,TimelineCard,VideoPoster,WordCloud}.tsx` plus any new component added by E01/E02/E04/E05 (e.g. HomeSkeleton, DiscoveryRow, OnThisDaySection later uses tokens). Read the actual file list at implementation time.
- Some files define local color aliases (`const BRAND_GOLD = '#c47030'`), some set `placeholderTextColor`, `ActivityIndicator color`, `RefreshControl tintColor`, `barStyle`, shadow/elevation, StyleSheet arrays, or share-card colors. Replace those values with theme tokens too; `tag.color` / data-driven colors stay data-driven.
- Existing tests — mostly utils/services; new screen tests from earlier stories must keep passing. No test currently asserts theme internals.
- New audit/test — create a reproducible static audit script or Jest test (e.g. `tests/theme-tokens.test.ts` and/or a script under `_bmad-output/.../evidence/`) that scans the UI scope and reports counts per category. Record the baseline right before editing in `_bmad-output/initiative-vivido-ux-performance/evidence/token-audit.md` and the after result in the plan. Audit regex must match the story's rule: hex/rgba colors; numeric fontFamily? (fontFamily string literals), fontSize, lineHeight; margin*/padding*/gap numeric; borderRadius* numeric; shadow*/elevation numeric. Exclude `0`, dimensions/width/height, opacity, zIndex, data-driven tag.color, DB defaults, and `src/theme`.

## Tasks & Acceptance

**Execution:**
- [x] Measure + record baseline token-audit counts (before any E06.1 style edits) in `evidence/token-audit.md` with the same script that will be re-run; include token inventory plan.
- [x] `src/theme/index.ts` — define shared color tokens (base + semantic/alpha), typography tokens for family/size/lineHeight, `spacing`, `radius`, `shadows` (full shadow style objects), preserving the old `colors`/`typography`/`alpha` exports. Add a brief header comment explaining usage.
- [x] Sweep all UI files — replace every hardcoded color, font family/size/lineHeight, margin/padding/gap number, borderRadius number and shadow/elevation number with tokens. Local aliases become token-backed constants if kept. Do this mechanically; do not alter JSX structure, copy, event handlers, animation logic, z-index, dimensions, opacity or layout intent. Work file-by-file so errors are easy to isolate.
- [x] Add/keep audit test or script with clearly documented exemptions; make it assert zero violations after the sweep and report counts. Ideally test that required token groups are exported.
- [x] Run typecheck, full tests, lint, Prettier; fix formatting (run Prettier on touched files) without behavior edits. Record after counts and test evidence in Implementation Notes.
- [x] Self-review diff for accidental behavior/text changes and leftover literals/comments.

**Acceptance Criteria:**
- E06-REQ-01..06: required token groups exist and all audit categories are zero; old theme exports still work.
- E06-REQ-07: no copy/behavior/interaction changes; previous test suites all pass.
- OKR-6 / INV-6: before→after audit recorded (zero after), typecheck/tests/lint/Prettier pass.

## Implementation Notes

### E06.1 phase 1 — token module（2026-12-19，lead 已批准）

- `src/theme/index.ts`（55 → 319 行）导出：`colors`（原 7 键值不变 + 22 个新语义色键）、
  `typography`（原 `title`/`body`/`appName` 字体预设不变，新增 `sizes`/`lineHeights` 别名）、
  `fontFamilies`、`fontSizes`、`lineHeights`、`spacing`、`radius`、`shadows`、`alpha`（行为不变）。
  刻度与阴影采用 exact-pixel-keyed 方案（详见 Design Notes）。
- 新增 `tests/theme-tokens.test.ts`：6 个导出契约测试（旧导出、字体族/字号/行高、间距含负值、
  圆角含 pill、阴影形状与代表值、新颜色覆盖）。
- `evidence/token-audit.md` 记录 pre-sweep 漂移并重跑：`color 229, fontFamily 35, fontSize 155,
  lineHeight 22, spacing 325, radius 84, shadow 42`，27/27 文件。`fontFamily` 41→35 是因为
  E04 的卡片字体工作已在 E06.1 之前把 `TimelineCard` 的 6 个 fontFamily 字面量迁到 `typography.*`；
  其他类别与 baseline 完全一致。token 词表按 35 的树构建并覆盖两版。
- 替换约定：rgba → `alpha(colors.{primary|text|white|black|borderWarm|surface|galleryBackdrop}, n)`；
  fontFamily → `fontFamilies.{body|appName|title}`；fontSize/lineHeight/spacing/radius → 对应刻度的
  像素键（负值为 `-spacing[25]` / `-spacing[2]`；999 → `radius.pill`）；9 个阴影块整体替换为
  `...shadows.{glow|cardSubtle|cardElevated|dialog|fab|media|mediaSubtle|mediaTile|mediaTileSmall|play|playSmall|playPoster}`；
  BrandGlow 仍保留行内 `shadowOpacity: intensity` 覆盖（`shadows.glow` 含默认 0.15）。
- 局部颜色别名保留为 token-backed 常量（`const BRAND_GOLD = colors.primary` 等）；
  `MediaViewer.tsx` 的 `BRAND_GOLD` 在阴影换成 spread 后不再被引用，已删除。
- 验证：`npx tsc --noEmit`、`npx jest tests/theme-tokens.test.ts --runInBand`、eslint/prettier（两文件）通过。

### E06.1 phase 2 — 22 文件 sweep（2026-12-19；5 个文件已由 phase 3 收尾）

- 已 sweep（22 文件）：`App.tsx` + `src/screens/{Home,Discovery,Settings,SharePreview}Screen.tsx` +
  17 个 components（AudioPlayer、AudioRecorder、Branding、DatePickerModal、DiaryCard、DiaryContent、
  DiscoveryRow、EmptyDiscovery、FilterChips、FullScreenGallery、HomeSkeleton、MediaPicker、
  MediaViewer、StyledDialog、TagChip、TagEditor、WordCloud）。
- 暂缓（E05.2 仍在 patch，未改动）：`src/screens/{Detail,Editor}Screen.tsx`、
  `src/components/{CarouselCard,TimelineCard,VideoPoster}.tsx`。
- **22 文件 before → after**：color 178→0、fontFamily 16→0、fontSize 103→0、lineHeight 10→0、
  spacing 213→0、radius 66→0、shadow 27→0（7 类全部归零）。
- **全 UI 范围 after phase 2**：`color 51, fontFamily 19, fontSize 52, lineHeight 12, spacing 112,
  radius 18, shadow 15`，5/27 文件有违规，且恰好只剩上面 5 个暂缓文件
  （CarouselCard 32、TimelineCard 47、VideoPoster 16、DetailScreen 128、EditorScreen 56）。
- `tests/theme-tokens.test.ts` 现为 8 个测试：原 6 个导出测试 + 2 个 audit 测试（与
  `token-audit.mjs` 同一套 regex/注释剥离；扫描 22 个已 sweep 文件断言 0 违规）。
  5 个暂缓文件曾在 `PENDING_SWEEP_FILES` 中临时排除，phase 3 已移除该集合。
- 验证（phase 2 后）：`npx tsc --noEmit` exit 0；`npx jest tests/theme-tokens.test.ts --runInBand`
  8/8；`npx jest --runInBand --ci` 33 suites / 380 tests 全通过；`npm run lint -- --max-warnings=0`
  exit 0；`npm run format:check` exit 0。`node evidence/token-audit.mjs` 输出见上方 after phase 2。
- Diff 自检：与 `/tmp/e06-pre-sweep` 快照逐文件做 round-trip 归一比较（token 反向还原为字面量后
  去空白比较，忽略 import 与已单独核对的阴影块）：22/22 完全一致，无文案/JSX/行为改动；
  仅删除了 MediaViewer 的 1 个死别名。9 个阴影块与 13 个预设逐一精确匹配（此前程序化核对 14/14）。
- 备注：phase 2 中途全量测试曾出现 6 个 video-poster/storage suite 失败，来自 E05.2 的 in-flight
  编辑（非 theme）；E05.2 收尾后最终全量运行 33/33 通过。

### E06.1 phase 3 — 收尾 5 文件 + 全量零违规（2026-12-19，E05.2 / E04 已稳定）

- E05.2 与 E04 的 patch 确认完成后 sweep 剩余 5 个文件：`src/screens/{Editor,Detail}Screen.tsx`、
  `src/components/{VideoPoster,TimelineCard,CarouselCard}.tsx`。E05.2 新增到 VideoPoster / Editor /
  Detail 的样式与颜色、再加上 E04 的 `customFontsReady && typography.*` 条件字体逻辑均原样保留，
  仅替换值来源。
- **5 文件 before → after**：color 51→0、fontFamily 19→0、fontSize 52→0、lineHeight 12→0、
  spacing 112→0、radius 18→0、shadow 15→0。5 个阴影块 → `...shadows.play`（Detail goldPlayButton）、
  `...shadows.playPoster`（VideoPoster）、`...shadows.card` + `...shadows.playSmall`（TimelineCard）、
  `...shadows.cardElevated`（CarouselCard）。
- Editor 中与 `styles.contentInput` 保持同步的两个常量也改用 token：
  `CONTENT_INPUT_VERTICAL_PADDING = spacing[8]`、`CONTENT_LINE_HEIGHT = lineHeights[30]`。
  E05.2/E04 的新值全部落在既有词表内，**没有新增 token**（`colors` 29 键、`spacing` 24 键、
  `fontSizes` 19 键、`lineHeights` 11 键、`radius` 20 键、`shadows` 13 个、`fontFamilies` 3 键未变）。
- 移除 `tests/theme-tokens.test.ts` 的 `PENDING_SWEEP_FILES` 临时排除：audit 测试改为扫描全部
  27 个 UI 文件并断言零违规（仍为 8 个测试：6 导出 + 2 audit）。
- **最终 after（同一脚本）**：`{"color":0,"fontFamily":0,"fontSize":0,"lineHeight":0,"spacing":0,
  "radius":0,"shadow":0}`，**0/27 文件**。`evidence/token-audit.md` 已补 final 表。
- 验证（最终）：`npx tsc --noEmit` exit 0；`npx jest tests/theme-tokens.test.ts --runInBand` 8/8；
  `npx jest --runInBand --ci` 33 suites / 380 tests 全通过；`npm run lint -- --max-warnings=0`
  exit 0；`npm run format:check` exit 0；`node evidence/token-audit.mjs` → 0/27。
- Diff 自检：5 文件与 phase-3 前快照 round-trip 归一比较 5/5 一致（token 反向还原后去空白完全相同，
  忽略 import 与已单独核对的 5 个阴影块）；E04 的 `customFontsReady` 条件未被改动；
  E05.2 新增样式无文案/行为改动。

## Plan Change Log

- 2026-12-19（phase 1，lead approved）：新增 token 模块与 `tests/theme-tokens.test.ts`；
  按 lead 决策把 Design Notes 改为 exact-pixel-keyed scales + 13 个精确 shadow 预设（不做语义
  t-shirt 命名）；`evidence/token-audit.md` 增记 pre-sweep 漂移（fontFamily 41→35，其余类别一致；
  pre-sweep totals 229/35/155/22/325/84/42）。
- 2026-12-19（phase 2）：sweep 22 个 UI 文件（App.tsx + 4 screens + 17 components）；
  Detail/Editor/CarouselCard/TimelineCard/VideoPoster 5 个文件因 E05.2 仍在 patch 而暂缓。
  audit 断言临时排除这 5 个文件。22 文件 before→after 全类归零；全 UI 余 51/19/52/12/112/18/15
  （5/27 文件）。typecheck / 33 suites(380 tests) / lint / format 全绿。
  未改冻结范围 / 验收 / 边界，未动 Review Triage Log。
- 2026-12-19（phase 3，final）：E05.2/E04 稳定后 sweep 剩余 5 个文件（Editor、Detail、VideoPoster、
  TimelineCard、CarouselCard），含 E05.2 新增样式/颜色与 Editor 的
  `CONTENT_INPUT_VERTICAL_PADDING` / `CONTENT_LINE_HEIGHT`（改为 `spacing[8]` / `lineHeights[30]`）；
  移除 audit 测试的 `PENDING_SWEEP_FILES` 临时排除，audit 覆盖 27/27 文件。
  最终 audit 全类 0、0/27 文件；typecheck / 33 suites(380 tests) / lint / format 全绿。
  未改冻结范围 / 验收 / 边界，未动 Review Triage Log。

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 3 valid code/audit findings + 1 valid review-package/process observation, 0 false. All patched; no deferrals.
  - `medium / patch` — `WordCloud.getFontSize()` still returned numeric sizes (12/15/18/22/28), missed by the direct-property regex. Replaced with `WORD_FONT_SIZES` built from `fontSizes[...]`; style now uses token lookup.
  - `medium / patch` — `MediaViewer.IMAGE_GAP = 8` bare spacing constant used as `gap`. Changed to `spacing[8]`; layout math stays token-backed.
  - `medium / patch (audit)` — audit only matched numeric literals immediately after a property, so helper values/constants were invisible. Expanded both audit script and test with `styleConstant` and `styleReturn` rules; fixed the two live cases; current scan 29 UI files (incl. AppIcon/OnThisDaySection) = all categories 0. Evidence records the expanded coverage and honest limits.
  - `low / patch (process)` — review package omitted `tests/theme-tokens.test.ts`/`token-audit.mjs` from the diff path. Both are committed in the tree and the test was read; no code change. (Future review diffs include the audit files.)

## Design Notes

- **Tokens shape (as implemented, 2026-12-19).** Exact-pixel-keyed scales were chosen over semantic/t-shirt naming — pixel parity over renaming (decision confirmed with the lead after phase 1). `spacing` (1,2,3,4,5,6,8,10,12,14,15,16,18,20,24,25,28,32,34,36,40,50,60,120), `fontSizes` (10,11,12,13,14,15,16,17,18,19,20,22,24,26,28,32,36,48,64), `lineHeights` (20,22,24,26,27,28,30,32,34,38,72) and `radius` (2,3,4,6,8,10,12,14,16,18,20,22,24,25,28,32,36,40,44 plus `pill: 999`) are keyed by their exact pixel value: `spacing[16]`, `fontSizes[16]`, `lineHeights[24]`, `radius[12]`, `radius.pill`; negative offsets are `-spacing[25]` / `-spacing[2]` (25 exists only for that offset). `fontFamilies` holds `{ title: 'SmileySans', body: 'LXGWWenKaiLite', appName: 'PlayfairDisplay' }`; existing `typography.title/body/appName` fontFamily presets are unchanged and `typography.sizes` / `typography.lineHeights` alias `fontSizes` / `lineHeights` (same object references). `colors` keeps the 7 existing keys and adds 22 semantic keys (`white`, `black`, `textWarm`, `textWarmDark`, `textMuted`, `textDisabled`, `paper`, `surfaceAlt`, `surfaceMuted`, `chipSurface`, `skeletonSurface`, `skeletonBar`, `skeletonBarSoft`, `mediaSurface`, `posterSurface`, `detailBackdrop`, `galleryBackdrop`, `danger`, `warning`, `errorText`, `errorSurface`, `borderWarm`); every rgba literal becomes `alpha(colors.*, opacity)` (bases: `primary`, `text`, `white`, `black`, `borderWarm`, `surface`, `galleryBackdrop`). `shadows` holds 13 complete style objects, one per distinct existing shadow profile (14 blocks; `media` covers single image + video): `glow`, `cardSubtle`, `card`, `cardElevated`, `dialog`, `fab`, `media`, `mediaSubtle`, `mediaTile`, `mediaTileSmall`, `play`, `playSmall`, `playPoster`, spread via `...shadows.*`; BrandGlow keeps its dynamic `shadowOpacity: intensity` override inline over `...shadows.glow`.
- **Audit precision.** Match values only after style properties: hex/rgba anywhere in UI files; `fontFamily\s*:\s*['"]`; `fontSize\s*:\s*\d`; `lineHeight\s*:\s*\d`; `(?:margin|padding)[A-Za-z]*\s*:\s*-?\d`; `(?:row|column)?gap\s*:\s*-?\d`; `(?:border\w*Radius)\s*:\s*\d`; `(?:shadow\w*|elevation)\s*:\s*-?\d`. A source scan can yield false positives inside comments/strings; manually confirm. Record counts before/after. Avoid cheating by wrapping literals in un-tokenized constants or hiding style values; use actual theme tokens. Computed dimensions/layout formulas using width/height are OK.
- **Sweep strategy.** Start with `src/theme`, then screens then components; run `tsc` frequently. Many colors use lowercase/uppercase spellings of the same hex; normalize to tokens. Use `placeholderTextColor`, `RefreshControl`, `ActivityIndicator` tokens too. Convert shadow blocks wholly (all 4–5 props + elevation) to a spread token; `shadowColor` can be token. Some numeric literals are not style values (e.g. `DatePickerModal` wheel math, animation durations, widths/heights) — leave those alone. `borderWidth`/`letterSpacing` are not in scope per the story's exemptions, but fonts/colors they use must be tokenized.
- **Preserve behavior.** Do not change text nodes, labels, press handlers, conditional rendering, list keys, testIDs, accessibilityLabel strings, or E01–E05 behavior. Any screenshots aren't available; rely on the audit plus passing tests and a close diff read.

## Verification

**Commands:**
- `npx jest tests/theme-tokens.test.ts --runInBand` — expected: pass (zero violations)
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0
- `npm run format:check` — expected: exit 0

**Manual checks (if no CLI):**
- Read the diff for text/behavior changes; verify all pre-E06 components still render via existing tests. Review final token audit report: per-category counts 0 in App/screens/components and shared token groups exported.

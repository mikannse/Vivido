---
title: '首页图标统一：字符图标换成一套图标组件'
type: feature
ticket: 2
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
  - src/screens/HomeScreen.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E06-REQ-08, E06-REQ-09, E06-REQ-10, E06-REQ-11, INV-6, OKR-6

**Problem:** The Home header's layout-switch, Discovery and Settings actions are text glyphs (▦ ☰ ◎ ⚙), which render differently across platforms/fonts, don't share a visual size/alignment, and can read as raw characters.

**Approach:** Add one small shared icon component (self-drawn or an already-available library; no new native dependency required) and render all three header actions with it at one size/alignment. Map the layout state to the existing semantics: timeline → grid icon (old ▦), carousel → stacked layers icon (old ☰). Keep the three buttons' order, hit areas, the existing `accessibilityLabel="切换浏览布局"`, and their actions unchanged.

## Boundaries & Constraints

**Always:** INV-6 — typecheck/tests green. Header actions order/positions/hit areas/behavior stay identical; the layout button keeps its existing accessibilityLabel. All three icons use one shared component with the same visual size and alignment. Layout icon must reflect current layout: timeline state shows grid; carousel state shows stacked/layers. The rest of the header, layout styles, and other pages stay unchanged. Use E06.1 theme tokens for color. Keep the existing E02.1 layout toggle behavior (no list query/pages kept) and E04 skeleton behavior.

**Never:** Do not add a new icon library/native dependency unless it is already installed and trivial; do not use text characters (including emoji or Unicode glyphs) as the new icons. Do not change button order, labels/copy, hit areas, actions, or visual design beyond replacing the glyphs with shared icons. No accessibility campaign (don't add unrelated labels/roles). Don't change the FAB or other pages.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E06-REQ-08 | header render | Home header | layout-switch, Discovery, Settings use shared icon components; no ▦ ☰ ◎ ⚙ characters in Home UI | — |
| E06-REQ-09 | consistency | compare all three | one icon component, same visual size and alignment (e.g. iconSize 20 within the same 40×40 button) | — |
| E06-REQ-10 | state mapping | timeline layout | layout icon is grid (old ▦ semantics) | — |
| E06-REQ-10 | state mapping | carousel layout | layout icon is stacked/layers (old ☰ semantics) | — |
| E06-REQ-11 | layout action | press layout button | toggles timeline ↔ carousel exactly as before (no query) | — |
| E06-REQ-11 | discovery action | press Discovery icon | navigates to Discovery | — |
| E06-REQ-11 | settings action | press Settings icon | navigates to Settings | — |
| INV-6 | checks | done | typecheck + full tests pass | — |
| OKR-6 | audit | grep Home | zero `▦ ☰ ◎ ⚙` as UI icons | — |

</frozen-after-approval>

## Code Map

- `src/screens/HomeScreen.tsx` — header (~after E06.1 tokenization): three `TouchableOpacity` buttons in `headerButtons`; layout button `onPress={toggleLayout}` + `accessibilityLabel="切换浏览布局"`; Discovery button navigates `'Discovery'`; Settings navigates `'Settings'`. Glyphs are rendered as `<Text style={styles.headerIcon}>` (or settingsIcon) — replace with icons. `toggleLayout` and both `navigation.navigate` calls stay. Keep styles/spacing tokens from E06.1; remove now-unneeded glyph text styles if unused (or leave harmless).
- New `src/components/AppIcon.tsx` (suggested name) — single icon component (e.g. `name: 'grid' | 'layers' | 'compass' | 'settings' | ...`), props `size` and `color` (defaults from theme), drawn with React Native `View`s (e.g. 2×2 squares for grid, stacked bars for layers, ring/dot for discovery, sliders/gear for settings) or existing installed libs. All icons share the same canvas/size/alignment. Should expose a stable `testID`/name for tests. Avoid text glyphs.
- Tests — new `tests/home-icons.test.tsx` (or extend existing Home test). Assert: no `▦ ☰ ◎ ⚙` in rendered Home; three icon instances exist; same size; layout icon name reflects state and toggling changes it; pressing each icons triggers toggle/navigate; `accessibilityLabel="切换浏览布局"` preserved; loaded pages not reset on toggle (existing E02.1 tests should still pass).

## Tasks & Acceptance

**Execution:**
- [x] `src/components/AppIcon.tsx` (new) — one shared icon primitive with consistent canvas/size and theme-token color; icons for grid, layers, discovery, settings (and optional other header uses). No character glyphs. Export icon name type/testIDs.
- [x] `src/screens/HomeScreen.tsx` — replace the three header glyph `Text` nodes with `<AppIcon ... />`; timeline → `grid`, carousel → `layers`; keep button order, onPress/accessibilityLabel, hit areas; use E06.1 tokens; remove unused glyph styles if applicable. Do not touch toggle/navigation logic.
- [x] `tests/home-icons.test.tsx` — cover all matrix rows; verify no glyph chars in Home; same component/size/alignment; state mapping + press behavior; keep E02.1 continuity tests green.
- [x] Run checks and record the grep before/after (`▦ ☰ ◎ ⚙` count in HomeScreen).

**Acceptance Criteria:**
- E06-REQ-08..11 pass via tests + inspection: shared icons, consistent size/alignment, correct layout state mapping, unchanged actions and label.
- OKR-6: no character glyph icons in Home; grep count 0 for the four glyphs in HomeScreen.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

### E06.2 — 首页图标统一（2026-12-19）

- 新增 `src/components/AppIcon.tsx`：单一共享图标原语。`name: 'grid' | 'layers' | 'compass' | 'settings'`，
  `size`（默认 `APP_ICON_SIZE = fontSizes[20] = 20`，即旧字符字号）、`color`（默认
  `colors.textSecondary`，与原字符同色）、`testID`（默认 `app-icon-${name}`，可覆盖）。
  全部用 RN `View` 自绘（无新依赖 / 无字体图标 / 无 Text）：`grid` 2×2 圆角方块、`layers`
  三条由窄到宽（0.6/0.8/1）的圆角横条、`compass` 圆环 + 圆心点、`settings` 三条带滑块的轨道。
  四个图标共享 20×20 画布，全部形状用绝对坐标直接挂在画布下，**实际墨迹外接框精确铺满
  20×20**（grid 4 块 8×8 + 4 gap；layers 3 条 4 高 + 2 条 4 gap；compass 圆环 = 20；
  settings 3 行 6 高 + 2 条 1 gap），内部几何按 `size` 等比缩放；根节点带
  `accessibilityElementsHidden` + `importantForAccessibility="no-hide-descendants"`（不影响按钮
  自身标签；未新增任何读屏标签或 role）。颜色/圆角/间距取自 E06.1 tokens。
- `src/components/index.ts` 增加 `AppIcon` / `APP_ICON_SIZE` 及 `AppIconName` / `AppIconProps` 导出。
- `src/screens/HomeScreen.tsx`：三处字符 `<Text>` 换成 `<AppIcon>`；布局图标由现有 `layout` 状态驱动
  （`timeline → grid`，`carousel → layers`），三个都传 `size={APP_ICON_SIZE}` /
  `color={colors.textSecondary}`。按钮顺序、`onPress`、`disabled`、`accessibilityLabel="切换浏览布局"`、
  testID 与 40×40 命中区全部未动；`toggleLayout` 与导航逻辑未动。删除不再使用的 `headerIcon`、
  `settingsIcon` 样式（原有未使用的 `settingsButton` 未动，避免无关清理）。FAB 与其余页面未动。
- 新增 `tests/home-icons.test.tsx`（7 tests）：三图标同组件 / 同 size / 同 40×40 按钮样式 /
  顺序 / label 保留、图标子树无 Text 且渲染文本无旧字符；**内层墨迹外接框铺满 20×20**
  （header 的 grid/compass/settings + 四个 name 单独渲染）；**size=32 时逐个内层形状的
  left/top/width/height/borderRadius/borderWidth 按 1.6 等比缩放**且墨迹=32×32；**color 覆盖
  落到每个内层形状**（填充 + 圆环描边）、testID 可覆盖；**App.tsx + src/ 全量 55 个源码文件**
  无旧字符；timeline→grid / carousel→layers 切换、0 查询、已加载 40 条保留；点三个图标分别
  切换布局 / 进 Discovery / 进 Settings。
- 新增 `tests/home-icons-rendered.test.tsx`（3 tests）：不 mock 卡片 / 骨架 / 空态，渲染真实
  HomeSkeleton（databaseReady=false）、空态（「还没有日记」）、真实 TimelineCard →
  真实 CarouselCard（含标签文案），断言整棵 Home 文本无旧字符且头部仍是 3 个 AppIcon
  （轮播时为 layers）。
- 未改冻结范围 / 验收 / 边界；未动 Review Triage Log、ticket md、tickets.toml、`_bmad` 配置；未提交 commit。
- **grep 记录**：HomeScreen 旧字符 `▦ ☰ ◎ ⚙` before = 4（3 行，每个 1 次）→ after = 0；
  `src` + `App.tsx` 范围 after = 0。测试源码中仅保留字符作为搜索字符串。
- **初次实现验证结果（历史快照，当时 E07 仍在并行）**（2026-12-19）：
  - `npx tsc --noEmit` → exit 0。
  - `npx jest tests/home-icons.test.tsx --runInBand` → 6/6 pass。
  - Home / continuity / render-count / startup-home / startup-app / startup-card-fonts /
    startup-database / theme-tokens 共 8 suites → 64/64 pass。
  - `npm test -- --ci --runInBand` → 36 suites / 418 tests 全通过（较早时点）；随后
    `npm test -- --ci` → 37 suites / 440 tests 全通过（含并行 E07 已落盘的 on-this-day suites）。
  - `npx eslint <本 story 4 个文件> --max-warnings=0` → exit 0（整仓 lint 在 E07 新文件落盘前也曾
    exit 0）。`npx prettier --check` 本 story 4 个文件 + 本 plan → pass；`git diff --check` → clean。
  - 备注：跑检查期间并行 E07 正在写未跟踪的 OnThisDay 文件。整仓 `npm run lint -- --max-warnings=0`
    在 E07 的 `tests/on-this-day.integration.test.tsx` 落盘后报 1 条 unused-var warning（`flush`）；
    整仓 `npm run format:check` 报 5 个 E07 文件（`OnThisDaySection.tsx`、`onThisDay.ts`、
    `on-this-day*.test.*`）。两者均与 E06.2 改动无关，未触碰这些文件。
    `theme-tokens.test.ts` 的 UI 扫描已包含新 `AppIcon.tsx` 并通过。
- 视觉自检：按同一几何用脚本渲染了 20px 实际尺寸与放大预览（review 后按新几何重跑：四个图标
  墨迹都铺满 20×20，在 40×40 圆按钮内居中）；**未做真机 / 模拟器走查**。

### E06.2 review remediation（2026-12-19，lead quick review）

针对 lead 指出的 3 个验证缺口：

1. **visual size 不再只证明 wrapper**：`AppIcon` 改成绝对坐标形状（每枚图标一个 `IconShape[]`；
   设计单位 20，按 `size / APP_ICON_SIZE` 换算）。实际墨迹外接框全部统一为 20×20：
   grid 2×2（8×8 tile + 4 gap）；layers 3 条 4 高横条 + 2 条 4 gap = 20（原 18 已修）；
   compass 圆环 = 20×20 + border 2 + 4px 圆心（原 18 已修）；settings 3 行 6 高 knob +
   2 行 1 gap = 20，轨道与 knob 均到 0..20 边缘。`tests/home-icons.test.tsx` 增加
   `iconInkShapes` / `inkExtents` / `expectInkFillsCanvas`：从渲染树中**内层绝对定位 View 的
   left/top/width/height 求并集**，断言四个 name 的墨迹都是 left=top=0、right=bottom=size、
   width=height=size，且每个形状都在画布内；header 初始的 grid/compass/settings 与切换后的
   layers/grid 也逐个断言。
2. **glyph 回归 guard 扩大**：静态扫描从「HomeScreen + AppIcon」扩为递归遍历 `App.tsx` +
   `src/` 全部 **55 个 TS/TSX 源码文件**（after=0）；并新增 `tests/home-icons-rendered.test.tsx`，
   不 mock 卡片 / 骨架 / 空态，渲染真实 HomeSkeleton、空态、真实 TimelineCard → 真实
   CarouselCard，断言骨架 / 空态 / 时间线 / 轮播下整棵 Home 文本都无旧字符。
3. **override 测试补齐**：对 4 个 name 的 `color={colors.primary}` 渲染逐形状断言
   `backgroundColor ?? borderColor === primary` 且不为 `textSecondary`（覆盖 compass 圆环的
   `borderColor`）；`size={32}` 与默认 20 的每个形状逐项比对 left/top/width/height/
   borderRadius/borderWidth 都 ×1.6（含 compass 的 borderWidth），且墨迹=32×32；自定义
   testID 同样验证。不再是只看 wrapper 尺寸。

**复跑结果（2026-12-19，E07 已落盘，整仓恢复全绿）**：

- `npm run typecheck` → exit 0。
- `npx jest tests/home-icons.test.tsx tests/home-icons-rendered.test.tsx --runInBand --ci` →
  2 suites / **10 tests** 全过（7 + 3）。
- icon + home/continuity/render-count/startup×4/theme-tokens/on-this-day-home 共 10 suites →
  **80/80** 全过。
- `npm test -- --ci` → **39 suites / 457 tests** 全过。
- `npm run lint -- --max-warnings=0` → exit 0；`npm run format:check` → exit 0；
  `git diff --check` → clean。
- `src` + `App.tsx` 旧字符 grep after = 0；HomeScreen 仍 0。
- 仍未做真机 / 模拟器走查（只做测试 + 脚本几何预览）；该证据缺口如实保留。

## Plan Change Log

- 2026-12-19（E06.2）：新增共享 `AppIcon`（4 个自绘 View 图标）并替换 Home 头部三处字符图标
  （timeline→grid / carousel→layers）；新增 `tests/home-icons.test.tsx` 6 个测试；记录 grep
  before=4 / after=0 与各检查结果。未改冻结范围 / 验收 / 边界、未动 Review Triage Log。
- 2026-12-19（E06.2 review remediation）：AppIcon 改为绝对坐标绘制，四个图标墨迹统一
  铺满 20×20（layers / compass 补齐）；新增内层墨迹并集断言、size=32 内层逐形状等比断言、
  color 逐形状覆盖断言；静态 glyph guard 扩到 App.tsx + src/ 55 文件；新增
  `tests/home-icons-rendered.test.tsx` 覆盖真实 skeleton / empty / TimelineCard / CarouselCard。
  home-icons 6→7 tests，总 icon 测试 10；full 39 suites / 457 tests，typecheck / lint /
  prettier 全绿。未动 Review Triage Log。

## Review Triage Log

- **2026-12-19 review pass (quick):** verdict counts — 3 valid test/verification gaps, 0 code-behavior bugs, 0 false. All patched; no deferrals.
  - `medium / patch` — visual-size proof was only the shared 20×20 canvas; actual ink extents were 20×20 / 20×18 / 18×18 / 20×18. AppIcon geometry rewritten with absolute shapes so all four icons fill the full 20×20 canvas; tests now union actual ink extents and assert they fill the canvas and scale with size.
  - `medium / patch (test)` — glyph guard only grepped HomeScreen/AppIcon and rendered mocked cards. Added a recursive static scan of App.tsx + all src (55 files) for ▦ ☰ ◎ ⚙ (0), and `home-icons-rendered.test.tsx` rendering real HomeSkeleton, empty state, TimelineCard and CarouselCard with no legacy glyphs and three shared icons.
  - `low / patch (test)` — override test didn't assert color propagation/scaled geometry. Now checks 4 icon names' painted color = override, every shape scaled ×1.6 for size=32, ink extents 32×32, custom testID.
  - Note: no device/emulator visual walkthrough; geometry preview script + component tests only; caveat recorded in plan.

## Design Notes

- Self-drawn icons via Views avoid adding a native dependency and font asset; `@expo/vector-icons`/`react-native-svg` are not installed, so do not rely on them unless already available. Use a fixed square canvas (e.g. 20×20) for every icon so they share visual size; center them in the existing 40×40 header buttons. Icons use `colors.textSecondary` (or the token E06.1 assigned to the old glyph color) and currentColor-like prop.
- Suggested glyph semantics: grid = 2×2 rounded squares (old ▦), layers = 3 stacked horizontal/offset bars (old ☰), discovery = ring with center dot (old ◎), settings = sliders (three tracks with knobs) or gear. Keep them simple/recognizable at 20px; add `accessibilityElementsHidden`/`importantForAccessibility="no-hide-descendants"` only if it doesn't conflict with the existing button label; do not add new a11y requirements beyond keeping the layout label.
- The icon `name` must be driven by the existing `layout` state so a toggle immediately swaps grid ↔ layers. Because Home re-renders on layout state, no extra state/effect is needed.
- Do not include `▦ ☰ ◎ ⚙` anywhere in the rendered Home tree (they may still appear in comments/tests as search strings; that's fine). Keep the `+` FAB untouched (outside this story's scope).

## Verification

**Commands:**
- `npx jest tests/home-icons.test.tsx --runInBand` — expected: all pass
- `npm run typecheck` — expected: exit 0
- `npm test -- --ci` — expected: all suites pass
- `npm run lint -- --max-warnings=0` — expected: exit 0 on touched files

**Manual checks (if no CLI):**
- Open Home: three header actions show consistent vector-ish icons; toggle timeline/carousel → grid/layers swaps; Discovery and Settings open; layout label still present. Grep HomeScreen for the four old glyphs → none.

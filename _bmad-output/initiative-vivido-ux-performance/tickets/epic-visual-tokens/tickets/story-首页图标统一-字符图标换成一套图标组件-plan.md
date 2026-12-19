---
title: '首页图标统一：字符图标换成一套图标组件'
type: feature
ticket: 2
created: '2026-12-19'
status: in-progress
baseline_revision: '9274c03315de30ddec950a181d73cb1c06d4c403'
route: full
route_source: auto
risk: low
review: ''
review_source: ''
lenses_ran: []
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
- [ ] `src/components/AppIcon.tsx` (new) — one shared icon primitive with consistent canvas/size and theme-token color; icons for grid, layers, discovery, settings (and optional other header uses). No character glyphs. Export icon name type/testIDs.
- [ ] `src/screens/HomeScreen.tsx` — replace the three header glyph `Text` nodes with `<AppIcon ... />`; timeline → `grid`, carousel → `layers`; keep button order, onPress/accessibilityLabel, hit areas; use E06.1 tokens; remove unused glyph styles if applicable. Do not touch toggle/navigation logic.
- [ ] `tests/home-icons.test.tsx` — cover all matrix rows; verify no glyph chars in Home; same component/size/alignment; state mapping + press behavior; keep E02.1 continuity tests green.
- [ ] Run checks and record the grep before/after (`▦ ☰ ◎ ⚙` count in HomeScreen).

**Acceptance Criteria:**
- E06-REQ-08..11 pass via tests + inspection: shared icons, consistent size/alignment, correct layout state mapping, unchanged actions and label.
- OKR-6: no character glyph icons in Home; grep count 0 for the four glyphs in HomeScreen.
- INV-6: `npm run typecheck`, full `npm test -- --ci`, lint and Prettier pass.

## Implementation Notes

## Plan Change Log

## Review Triage Log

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

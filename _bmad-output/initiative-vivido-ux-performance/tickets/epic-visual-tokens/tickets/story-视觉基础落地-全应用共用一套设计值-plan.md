---
title: '视觉基础落地：全应用共用一套设计值'
type: feature
ticket: 1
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
- [ ] Measure + record baseline token-audit counts (before any E06.1 style edits) in `evidence/token-audit.md` with the same script that will be re-run; include token inventory plan.
- [ ] `src/theme/index.ts` — define shared color tokens (base + semantic/alpha), typography tokens for family/size/lineHeight, `spacing`, `radius`, `shadows` (full shadow style objects), preserving the old `colors`/`typography`/`alpha` exports. Add a brief header comment explaining usage.
- [ ] Sweep all UI files — replace every hardcoded color, font family/size/lineHeight, margin/padding/gap number, borderRadius number and shadow/elevation number with tokens. Local aliases become token-backed constants if kept. Do this mechanically; do not alter JSX structure, copy, event handlers, animation logic, z-index, dimensions, opacity or layout intent. Work file-by-file so errors are easy to isolate.
- [ ] Add/keep audit test or script with clearly documented exemptions; make it assert zero violations after the sweep and report counts. Ideally test that required token groups are exported.
- [ ] Run typecheck, full tests, lint, Prettier; fix formatting (run Prettier on touched files) without behavior edits. Record after counts and test evidence in Implementation Notes.
- [ ] Self-review diff for accidental behavior/text changes and leftover literals/comments.

**Acceptance Criteria:**
- E06-REQ-01..06: required token groups exist and all audit categories are zero; old theme exports still work.
- E06-REQ-07: no copy/behavior/interaction changes; previous test suites all pass.
- OKR-6 / INV-6: before→after audit recorded (zero after), typecheck/tests/lint/Prettier pass.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

- **Tokens shape (suggested).** Keep `colors` familiar keys plus new semantic tokens (`white`, `ink`, `danger`, `overlay`, etc.); use `alpha(colors.*, n)` for transparent variants rather than defining dozens of rgba strings. Add `fontSizes`, `lineHeights` (or `typography.sizes`/`typography.lineHeights`) and keep existing `typography.title/body/appName` same. `spacing` should provide named non-zero tokens for all values used (2,3,4,5,6,8,10,12,14,16,18,20,24,28,32,40,44,50,56,60,64,120,…); use negative tokens/`-spacing.*` where needed. `radius` covers 2..44/999 (e.g. `xs`, `sm`, `md`, `lg`, `xl`, `xxl`, `pill`); `shadows` offers 3–5 reusable complete style objects used via `...shadows.card` etc.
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

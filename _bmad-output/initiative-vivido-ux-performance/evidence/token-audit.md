# E06 visual-token audit — baseline (before E06.1 edits)

- Date: 2026-12-19
- Baseline after E01–E05 implementations, before any E06.1 style edits.
- Command: `node _bmad-output/initiative-vivido-ux-performance/evidence/token-audit.mjs`
- Scope: `App.tsx`, `src/screens/*.tsx`, `src/components/*.tsx` (25 pre-E05 + E04/E05.1 new files = 27 files). `src/theme` excluded.
- Full per-occurrence details: `token-audit-baseline.txt`.

| Category | Baseline count |
| --- | --- |
| hardcoded color (hex/rgba) | 229 |
| hardcoded fontFamily | 41 |
| hardcoded fontSize | 155 |
| hardcoded lineHeight | 22 |
| hardcoded margin/padding/gap | 325 |
| hardcoded borderRadius | 84 |
| hardcoded shadow/elevation | 42 |
| **Files with violations** | **27 / 27** |

Exemptions per E06.1 story/plan: 0, width/height/min/max/flex, opacity, zIndex, borderWidth/hairline widths,
data-driven `tag.color`, DB defaults, `src/theme`. Computed dimensions/layout formulas are also not counted.
The audit strips JS/TS comments before matching and reports the original source line for each match.

## Pre-sweep drift (recorded 2026-12-19, immediately before the E06.1 sweep)

Re-running the same script directly before the sweep gives the counts below. `fontFamily` is **41 → 35**;
all other categories match the original baseline exactly.

| Category | Original baseline | Pre-sweep count |
| --- | --- | --- |
| hardcoded color (hex/rgba) | 229 | 229 |
| hardcoded fontFamily | 41 | **35** |
| hardcoded fontSize | 155 | 155 |
| hardcoded lineHeight | 22 | 22 |
| hardcoded margin/padding/gap | 325 | 325 |
| hardcoded borderRadius | 84 | 84 |
| hardcoded shadow/elevation | 42 | 42 |
| **Files with violations** | **27 / 27** | **27 / 27** |

Pre-sweep totals: `{"color":229,"fontFamily":35,"fontSize":155,"lineHeight":22,"spacing":325,"radius":84,"shadow":42}`.

Why the drift: E04's card-font work had already moved `TimelineCard.tsx`'s six `fontFamily` literals to
`typography.*` before E06.1 started; no other literal changed. The token vocabulary was built from this
35-count tree (all font families are covered by `fontFamilies`). Use the **pre-sweep** column as the
"before" for the E06.1 before→after comparison.

## After sweep — final (E06.1, 2026-12-19)

Command: same `node _bmad-output/initiative-vivido-ux-performance/evidence/token-audit.mjs` after all 27 UI files were swept.

Totals: `{"color":0,"fontFamily":0,"fontSize":0,"lineHeight":0,"spacing":0,"radius":0,"shadow":0}` — **Files with violations: 0 / 27**.

| Category | Original baseline | Pre-sweep | After sweep |
| --- | --- | --- | --- |
| hardcoded color (hex/rgba) | 229 | 229 | **0** |
| hardcoded fontFamily | 41 | 35 | **0** |
| hardcoded fontSize | 155 | 155 | **0** |
| hardcoded lineHeight | 22 | 22 | **0** |
| hardcoded margin/padding/gap | 325 | 325 | **0** |
| hardcoded borderRadius | 84 | 84 | **0** |
| hardcoded shadow/elevation | 42 | 42 | **0** |
| **Files with violations** | **27 / 27** | **27 / 27** | **0 / 27** |

The same rules are asserted by `tests/theme-tokens.test.ts` (it scans all 27 UI files, `src/theme` excluded):
`npx jest tests/theme-tokens.test.ts --runInBand` → 8/8 tests.

Sweep order: 22 files in phase 2 reached zero first; the 5 E05.2/E04-touched files
(`EditorScreen`, `DetailScreen`, `VideoPoster`, `TimelineCard`, `CarouselCard`) were swept in phase 3 after the
tree settled. The interim state between phases was
`{"color":51,"fontFamily":19,"fontSize":52,"lineHeight":12,"spacing":112,"radius":18,"shadow":15}` / 5-of-27 files.
E05.2/E04's new style values all fit the existing token vocabulary — no token additions were needed (Editor's
`CONTENT_INPUT_VERTICAL_PADDING` / `CONTENT_LINE_HEIGHT` constants were pointed at `spacing[8]` / `lineHeights[30]`).

The script can also be run as `node …/token-audit.mjs --details` for the (now empty) current occurrence list.
The final before→after summary and commands live in the E06.1 plan Implementation Notes.


## Review follow-up — expanded audit (2026-12-19)

The quick review found two live style values hidden from the original direct-property regex:
`WordCloud.getFontSize()` returned numeric sizes (12/15/18/22/28) and `MediaViewer.IMAGE_GAP = 8` was a
bare constant used as `gap`. Both were fixed: WordCloud uses `WORD_FONT_SIZES` built from
`fontSizes[...]`; `IMAGE_GAP = spacing[8]`. The audit rules were then expanded to catch these blind
spots generally:

- `styleConstant` — `const ...(GAP|MARGIN|PADDING|FONT_SIZE|LINE_HEIGHT|RADIUS)... = <non-zero literal>`
- `styleReturn` — a non-zero numeric literal returned from a style helper (e.g. `getFontSize`)

Current scan scope is **29** UI files (E06.2 `AppIcon.tsx` + E07.1 `OnThisDaySection.tsx` have since joined;
both are already token-only). Current result, same script:

`{"color":0,"fontFamily":0,"fontSize":0,"lineHeight":0,"spacing":0,"radius":0,"shadow":0,"styleConstant":0,"styleReturn":0}` — **0 / 29 files**.

`tests/theme-tokens.test.ts` carries the same two extra rules and scans every UI file (29); 8/8 pass.
The token scales still live only in `src/theme/index.ts`; no magic style values remain in the UI scope.

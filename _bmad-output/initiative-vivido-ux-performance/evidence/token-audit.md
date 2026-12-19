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

After-audit (same script) goes in the E06.1 plan Implementation Notes; the script can also be run as
`node …/token-audit.mjs --details` for the current occurrence list.

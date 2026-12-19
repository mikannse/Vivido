#!/usr/bin/env node
// Reproducible static audit for E06 visual-token scope.
// Scope: App.tsx + src/screens/*.tsx + src/components/*.tsx (src/theme is the token source).
// Counts non-zero style literals only; dimensions, opacity, zIndex, 0, data-driven values excluded.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const files = [
  'App.tsx',
  ...readdirSync(join(root, 'src/screens')).filter((f) => f.endsWith('.tsx')).map((f) => `src/screens/${f}`),
  ...readdirSync(join(root, 'src/components')).filter((f) => f.endsWith('.tsx')).map((f) => `src/components/${f}`),
].sort();

// Strip // and /* */ comments while keeping string contents (so URLs/strings are audited, comments aren't).
function stripComments(src) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; out += c; i += 1; continue; }
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') { out += ' '; i += 1; }
      continue;
    }
    if (c === '/' && n === '*') {
      out += '  '; i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i += 1; }
      out += '  '; i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const rules = [
  { id: 'color', label: 'hardcoded color', re: /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g },
  { id: 'fontFamily', label: 'hardcoded fontFamily', re: /fontFamily\s*:\s*[^,\n}]*['"`][^'"`]+['"`]/g },
  { id: 'fontSize', label: 'hardcoded fontSize', re: /fontSize\s*:\s*-?[1-9]\d*(?:\.\d+)?/g },
  { id: 'lineHeight', label: 'hardcoded lineHeight', re: /lineHeight\s*:\s*-?[1-9]\d*(?:\.\d+)?/g },
  { id: 'spacing', label: 'hardcoded margin/padding/gap', re: /(?:margin|padding)[A-Za-z]*\s*:\s*-?[1-9]\d*(?:\.\d+)?|(?:rowGap|columnGap|gap)\s*:\s*-?[1-9]\d*(?:\.\d+)?/g },
  { id: 'radius', label: 'hardcoded borderRadius', re: /border(?:TopLeft|TopRight|BottomLeft|BottomRight|TopStart|TopEnd|BottomStart|BottomEnd)?Radius\s*:\s*-?[1-9]\d*(?:\.\d+)?/g },
  { id: 'shadow', label: 'hardcoded shadow/elevation', re: /(?:shadowOffset\s*:\s*\{[^}]*[1-9]\d*|shadow(?:Opacity|Radius)\s*:\s*-?[1-9]\d*(?:\.\d+)?|elevation\s*:\s*-?[1-9]\d*)/g },
  // Review follow-up: live style values can hide behind local constants or tiny style helpers.
  // These rules catch un-tokenized scale constants (e.g. IMAGE_GAP = 8) and numeric returns
  // from value helpers (e.g. getFontSize() returning 12). Token-backed constants
  // (`spacing[8]`, `fontSizes[12]`) pass; the numeric scales themselves live only in theme.
  { id: 'styleConstant', label: 'hardcoded style scale constant', re: /const\s+[A-Z0-9_]*(?:GAP|MARGIN|PADDING|FONT_SIZE|LINE_HEIGHT|RADIUS)[A-Z0-9_]*\s*=\s*-?[1-9]\d*(?:\.\d+)?/g },
  { id: 'styleReturn', label: 'numeric literal returned from style helper', re: /\breturn\s+-?[1-9]\d*(?:\.\d+)?\s*;/g },
];

const counts = Object.fromEntries(rules.map((r) => [r.id, 0]));
const perFile = {};
const details = [];

for (const file of files) {
  const raw = readFileSync(join(root, file), 'utf8');
  const code = stripComments(raw);
  const lines = code.split('\n');
  const originalLines = raw.split('\n');
  let fileHas = false;
  for (const rule of rules) {
    for (let li = 0; li < lines.length; li += 1) {
      const line = lines[li];
      rule.re.lastIndex = 0;
      while (rule.re.exec(line) !== null) {
        fileHas = true;
        counts[rule.id] += 1;
        details.push({
          file, line: li + 1, category: rule.id,
          match: (originalLines[li] ?? '').trim().slice(0, 180),
        });
      }
    }
  }
  if (fileHas) perFile[file] = true;
}

console.log('Vivido E06 token audit — scope: App.tsx, src/screens/*.tsx, src/components/*.tsx');
console.log('Totals: ' + JSON.stringify(counts));
console.log('Files with violations: ' + Object.keys(perFile).length + '/' + files.length);
if (process.argv.includes('--details')) {
  for (const d of details) console.log(`${d.file}:${d.line}\t${d.category}\t${d.match}`);
}

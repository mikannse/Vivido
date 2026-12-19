import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  alpha,
  colors,
  fontFamilies,
  fontSizes,
  lineHeights,
  radius,
  shadows,
  spacing,
  typography,
} from '../src/theme';

// 这些刻度覆盖 E06.1 baseline audit 中 UI 范围用到的全部字面量（见
// _bmad-output/initiative-vivido-ux-performance/evidence/token-audit.md）。
const FONT_SIZES = [
  10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28, 32, 36, 48, 64,
] as const;
const LINE_HEIGHTS = [20, 22, 24, 26, 27, 28, 30, 32, 34, 38, 72] as const;
const SPACING = [
  1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 15, 16, 18, 20, 24, 25, 28, 32, 34, 36, 40, 50, 60, 120,
] as const;
const RADII = [2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 25, 28, 32, 36, 40, 44] as const;
const SHADOW_NAMES = [
  'glow',
  'cardSubtle',
  'card',
  'cardElevated',
  'dialog',
  'fab',
  'media',
  'mediaSubtle',
  'mediaTile',
  'mediaTileSmall',
  'play',
  'playSmall',
  'playPoster',
] as const;

const ROOT = join(__dirname, '..');
const UI_FILES = [
  'App.tsx',
  ...readdirSync(join(ROOT, 'src/screens'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `src/screens/${f}`),
  ...readdirSync(join(ROOT, 'src/components'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `src/components/${f}`),
].sort();

// 与 _bmad-output/.../evidence/token-audit.mjs 同一套规则；src/theme 与其他类别不在扫描范围。
const AUDIT_RULES: { id: string; re: RegExp }[] = [
  { id: 'color', re: /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g },
  { id: 'fontFamily', re: /fontFamily\s*:\s*[^,\n}]*['"`][^'"`]+['"`]/g },
  { id: 'fontSize', re: /fontSize\s*:\s*-?[1-9]\d*(?:\.\d+)?/g },
  { id: 'lineHeight', re: /lineHeight\s*:\s*-?[1-9]\d*(?:\.\d+)?/g },
  {
    id: 'spacing',
    re: /(?:margin|padding)[A-Za-z]*\s*:\s*-?[1-9]\d*(?:\.\d+)?|(?:rowGap|columnGap|gap)\s*:\s*-?[1-9]\d*(?:\.\d+)?/g,
  },
  {
    id: 'radius',
    re: /border(?:TopLeft|TopRight|BottomLeft|BottomRight|TopStart|TopEnd|BottomStart|BottomEnd)?Radius\s*:\s*-?[1-9]\d*(?:\.\d+)?/g,
  },
  {
    id: 'shadow',
    re: /(?:shadowOffset\s*:\s*\{[^}]*[1-9]\d*|shadow(?:Opacity|Radius)\s*:\s*-?[1-9]\d*(?:\.\d+)?|elevation\s*:\s*-?[1-9]\d*)/g,
  },
  // 样式值也可能藏在局部常量/小 helper 里：局部刻度常量与数值 return 同样必须走 theme。
  // token 化常量（如 spacing[8]）与常数本身在 theme 中定义时不会命中这两条规则。
  {
    id: 'styleConstant',
    re: /const\s+[A-Z0-9_]*(?:GAP|MARGIN|PADDING|FONT_SIZE|LINE_HEIGHT|RADIUS)[A-Z0-9_]*\s*=\s*-?[1-9]\d*(?:\.\d+)?/g,
  },
  { id: 'styleReturn', re: /\breturn\s+-?[1-9]\d*(?:\.\d+)?\s*;/g },
];

// 与 audit 脚本一致的注释剥离（保留字符串内容），避免注释里的示例值被误报。
function stripComments(src: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      out += c;
      i += 1;
      continue;
    }
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (c === '/' && n === '*') {
      out += '  ';
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      out += '  ';
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

function auditFiles(files: string[]): string[] {
  const violations: string[] = [];
  for (const file of files) {
    const code = stripComments(readFileSync(join(ROOT, file), 'utf8'));
    const lines = code.split('\n');
    for (const rule of AUDIT_RULES) {
      lines.forEach((line, index) => {
        if (line.match(rule.re))
          violations.push(`${file}:${index + 1} [${rule.id}] ${line.trim()}`);
      });
    }
  }
  return violations;
}

describe('src/theme — E06.1 shared visual tokens', () => {
  it('保留既有 colors / typography / alpha 导出与取值', () => {
    expect(colors).toMatchObject({
      background: '#f8f6f3',
      surface: '#fdfcfb',
      primary: '#c47030',
      text: '#3d2c1e',
      textSecondary: '#827066',
      textTertiary: '#a89080',
      border: '#e2ddd8',
    });
    expect(typography.title).toEqual({ fontFamily: 'SmileySans' });
    expect(typography.body).toEqual({ fontFamily: 'LXGWWenKaiLite' });
    expect(typography.appName).toEqual({ fontFamily: 'PlayfairDisplay' });
    expect(alpha('#c47030', 0.15)).toBe('rgba(196, 112, 48, 0.15)');
    expect(alpha('#fff', 0.5)).toBe('rgba(255, 255, 255, 0.5)');
    expect(alpha('not-a-hex', 0.5)).toBe('rgba(0, 0, 0, 0.5)');
  });

  it('导出字体族、字号与行高 token', () => {
    expect(fontFamilies).toEqual({
      title: 'SmileySans',
      body: 'LXGWWenKaiLite',
      appName: 'PlayfairDisplay',
    });
    for (const size of FONT_SIZES) expect(fontSizes[size]).toBe(size);
    for (const height of LINE_HEIGHTS) expect(lineHeights[height]).toBe(height);
    // typography.sizes / typography.lineHeights 是同一份刻度的别名，便于按 typography 查找。
    expect(typography.sizes).toBe(fontSizes);
    expect(typography.lineHeights).toBe(lineHeights);
  });

  it('导出间距 token（键为像素值）', () => {
    for (const step of SPACING) expect(spacing[step]).toBe(step);
    // 负间距直接用一元负号，不再写负数字面量。
    expect(-spacing[25]).toBe(-25);
    expect(-spacing[2]).toBe(-2);
  });

  it('导出圆角 token（含 pill）', () => {
    for (const step of RADII) expect(radius[step]).toBe(step);
    expect(radius.pill).toBe(999);
  });

  it('导出完整的阴影样式对象', () => {
    for (const name of SHADOW_NAMES) {
      const shadow = shadows[name];
      expect(shadow.shadowColor).toMatch(/^#[0-9a-f]{3,6}$/i);
      expect(shadow.shadowOffset).toEqual({ width: 0, height: expect.any(Number) });
      expect(shadow.shadowOffset.height).toBeGreaterThan(0);
      expect(shadow.shadowOpacity).toBeGreaterThan(0);
      expect(shadow.shadowOpacity).toBeLessThanOrEqual(1);
      expect(shadow.shadowRadius).toBeGreaterThan(0);
      expect(shadow.elevation).toBeGreaterThan(0);
    }

    // 锁定当前观感的两个代表值：TimelineCard 卡片与 BrandGlow。
    expect(shadows.card).toEqual({
      shadowColor: colors.text,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 12,
      elevation: 4,
    });
    expect(shadows.glow).toEqual({
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 20,
      elevation: 4,
    });
  });

  it('新增颜色 token 覆盖 audit 中全部 hex 基础色', () => {
    // 不透明 hex 字面量（含 rgba 的底色的全部取值）都能在 colors 中找到同值 token。
    expect(colors.white).toBe('#fff');
    expect(colors.black).toBe('#000');
    expect(colors.textWarm).toBe('#7a6250');
    expect(colors.textWarmDark).toBe('#6e5747');
    expect(colors.textMuted).toBe('#a48a74');
    expect(colors.textDisabled).toBe('#c4b8ae');
    expect(colors.paper).toBe('#f5f0e6');
    expect(colors.surfaceAlt).toBe('#ebe7e3');
    expect(colors.surfaceMuted).toBe('#f0ebe5');
    expect(colors.chipSurface).toBe('#efe6dd');
    expect(colors.skeletonSurface).toBe('#f1ede8');
    expect(colors.skeletonBar).toBe('#e4ded7');
    expect(colors.skeletonBarSoft).toBe('#e9e3dc');
    expect(colors.mediaSurface).toBe('#1a1a1a');
    expect(colors.posterSurface).toBe('#231b16');
    expect(colors.detailBackdrop).toBe('#2a2118');
    expect(colors.galleryBackdrop).toBe('#1a1714');
    expect(colors.borderWarm).toBe('#d2c3af');
    expect(colors.danger).toBe('#d32f2f');
    expect(colors.warning).toBe('#b45309');
    expect(colors.errorText).toBe('#8a4d22');
    expect(colors.errorSurface).toBe('#fff4ee');
  });
});

describe('E06.1 token audit — UI 范围无硬编码样式字面量', () => {
  it('扫描范围覆盖 App.tsx + src/screens + src/components 全部 27 个 UI 文件', () => {
    expect(UI_FILES).toContain('App.tsx');
    expect(UI_FILES).toContain('src/screens/DetailScreen.tsx');
    expect(UI_FILES).toContain('src/screens/EditorScreen.tsx');
    expect(UI_FILES).toContain('src/components/CarouselCard.tsx');
    expect(UI_FILES).toContain('src/components/TimelineCard.tsx');
    expect(UI_FILES).toContain('src/components/VideoPoster.tsx');
    expect(UI_FILES.length).toBeGreaterThanOrEqual(27);
  });

  it('App.tsx + src/screens + src/components 零违规（颜色/字体/字号/行高/间距/圆角/阴影）', () => {
    // 失败时直接给出 file:line [category] 原文，便于逐条定位。
    expect(auditFiles(UI_FILES)).toEqual([]);
  });
});

import { TextStyle, ViewStyle } from 'react-native';

/**
 * Vivido 视觉 token 单一来源（E06.1）。
 *
 * 原有调用方可以继续使用 `colors` / `typography.title|body|appName` / `alpha`，
 * 新增样式统一从这里取值：
 * - 颜色：`colors.*`；透明度变体用 `alpha(colors.*, opacity)`，不再写 rgba 字面量。
 * - 字体族：`fontFamilies.*`（也可以展开 `...typography.body` 等既有预设）。
 * - 字号 / 行高：`fontSizes[16]` / `lineHeights[24]`（`typography.sizes` /
 *   `typography.lineHeights` 指向同一份刻度）。
 * - 间距：`spacing[16]`；负值写成 `-spacing[25]`。
 * - 圆角：`radius[12]`；全圆角（999）用 `radius.pill`。
 * - 阴影：`shadows.*` 是完整的阴影样式对象，用 `...shadows.card` 展开；
 *   只有需要在运行时改透明度时才单独覆盖 `shadowOpacity`（如 BrandGlow）。
 *
 * `spacing` / `fontSizes` / `lineHeights` / `radius` 的键就是像素值：
 * 同一数值在全应用只有一个 token，机械替换后保持原有版式。
 */

export const fontFamilies = {
  // 标题字体 - SmileySans
  title: 'SmileySans',
  // 正文字体 - LXGWWenKai Lite
  body: 'LXGWWenKaiLite',
  // 应用名称字体 - PlayfairDisplay
  appName: 'PlayfairDisplay',
} as const;

/** 字号刻度（px）。键即像素值，例如 `fontSizes[14]`。 */
export const fontSizes = {
  10: 10,
  11: 11,
  12: 12,
  13: 13,
  14: 14,
  15: 15,
  16: 16,
  17: 17,
  18: 18,
  19: 19,
  20: 20,
  22: 22,
  24: 24,
  26: 26,
  28: 28,
  32: 32,
  36: 36,
  48: 48,
  64: 64,
} as const;

/** 行高刻度（px）。键即像素值，例如 `lineHeights[24]`。 */
export const lineHeights = {
  20: 20,
  22: 22,
  24: 24,
  26: 26,
  27: 27,
  28: 28,
  30: 30,
  32: 32,
  34: 34,
  38: 38,
  72: 72,
} as const;

export const typography = {
  // 标题字体 - SmileySans
  title: {
    fontFamily: fontFamilies.title,
  } as TextStyle,

  // 正文字体 - LXGWWenKai Lite
  body: {
    fontFamily: fontFamilies.body,
  } as TextStyle,

  // 应用名称字体 - PlayfairDisplay
  appName: {
    fontFamily: fontFamilies.appName,
  } as TextStyle,

  // 字号 / 行高刻度（与顶层 `fontSizes` / `lineHeights` 同一引用）
  sizes: fontSizes,
  lineHeights,
};

export const colors = {
  // —— 基础色（原有导出，键和值保持不变）——
  background: '#f8f6f3',
  surface: '#fdfcfb',
  primary: '#c47030',
  text: '#3d2c1e',
  textSecondary: '#827066',
  textTertiary: '#a89080',
  border: '#e2ddd8',

  // —— 中性色 ——
  white: '#fff',
  onPrimary: '#fff',
  shadow: '#3d2c1e',
  black: '#000',

  // —— 暖色文字层级 ——
  textWarm: '#7a6250',
  textWarmDark: '#6e5747',
  textMuted: '#a48a74',
  textDisabled: '#c4b8ae',

  // —— 表面 / 背景 ——
  paper: '#f5f0e6',
  surfaceAlt: '#ebe7e3',
  surfaceMuted: '#f0ebe5',
  chipSurface: '#efe6dd',
  skeletonSurface: '#f1ede8',
  skeletonBar: '#e4ded7',
  skeletonBarSoft: '#e9e3dc',

  // —— 深色媒体背景 ——
  mediaSurface: '#1a1a1a',
  posterSurface: '#231b16',
  detailBackdrop: '#2a2118',
  galleryBackdrop: '#1a1714',

  // —— 语义反馈色 ——
  danger: '#d32f2f',
  warning: '#b45309',
  errorText: '#8a4d22',
  errorSurface: '#fff4ee',

  // —— 暖色边框 ——
  borderWarm: '#d2c3af',
  sheet: '#fbf8f1',
  inkMuted: '#776a5c',
  accent: '#a74725',
};

type PaletteColors = typeof colors;

/** 间距刻度（px）。键即像素值，例如 `spacing[16]`；负值用 `-spacing[25]`。 */
export const spacing = {
  1: 1,
  2: 2,
  3: 3,
  4: 4,
  5: 5,
  6: 6,
  8: 8,
  10: 10,
  12: 12,
  14: 14,
  15: 15,
  16: 16,
  18: 18,
  20: 20,
  24: 24,
  // 25 只用于 `-spacing[25]`（全屏画廊上一张/下一张按钮的垂直居中偏移）
  25: 25,
  28: 28,
  32: 32,
  34: 34,
  36: 36,
  40: 40,
  50: 50,
  60: 60,
  120: 120,
} as const;

/** 圆角刻度（px）。键即像素值，例如 `radius[12]`；全圆角用 `radius.pill`。 */
export const radius = {
  2: 2,
  3: 3,
  4: 4,
  6: 6,
  8: 8,
  10: 10,
  12: 12,
  14: 14,
  16: 16,
  18: 18,
  20: 20,
  22: 22,
  24: 24,
  25: 25,
  28: 28,
  32: 32,
  36: 36,
  40: 40,
  44: 44,
  pill: 999,
} as const;

/**
 * 完整阴影样式对象（颜色 + offset + opacity + radius + elevation）。
 * 用 `...shadows.card` 展开；这些预设一一对应当前界面的阴影层级，保持观感不变。
 */
export const createShadows = (colors: PaletteColors) =>
  ({
    /** BrandGlow 品牌光晕（透明度由 `intensity` 动态覆盖，默认 0.15） */
    glow: {
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 20,
      elevation: 4,
    },
    /** DiaryCard 等轻量暖色卡片 */
    cardSubtle: {
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
      elevation: 2,
    },
    /** TimelineCard 暖色卡片 */
    card: {
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 12,
      elevation: 4,
    },
    /** CarouselCard 抬升的暖色卡片 */
    cardElevated: {
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.1,
      shadowRadius: 16,
      elevation: 5,
    },
    /** StyledDialog 弹窗 */
    dialog: {
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.2,
      shadowRadius: 16,
      elevation: 8,
    },
    /** HomeScreen 新建按钮 */
    fab: {
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 8,
      elevation: 6,
    },
    /** MediaViewer 单图 / 视频容器 */
    media: {
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.15,
      shadowRadius: 8,
      elevation: 3,
    },
    /** MediaViewer 双图容器 */
    mediaSubtle: {
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 6,
      elevation: 2,
    },
    /** MediaViewer 大格 */
    mediaTile: {
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.12,
      shadowRadius: 6,
      elevation: 2,
    },
    /** MediaViewer 小格 */
    mediaTileSmall: {
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 1,
    },
    /** DetailScreen 播放按钮 */
    play: {
      shadowColor: colors.black,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 6,
    },
    /** TimelineCard 播放按钮 */
    playSmall: {
      shadowColor: colors.black,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.25,
      shadowRadius: 6,
      elevation: 5,
    },
    /** VideoPoster 播放按钮 */
    playPoster: {
      shadowColor: colors.black,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.28,
      shadowRadius: 8,
      elevation: 6,
    },
  }) satisfies Record<string, ViewStyle>;

export const shadows = createShadows(colors);

/**
 * 将十六进制颜色转换为 rgba 字符串，用于需要 alpha 透明度的场景。
 * 同时支持 6 字符（#RRGGBB）和 3 字符（#RGB，自动扩展为 #RRGGBB）格式。
 * 用法示例：`backgroundColor: alpha(colors.primary, 0.08)`
 */
export const alpha = (hex: string, opacity: number): string => {
  // 支持 3 字符简写（#RGB → #RRGGBB）
  if (hex.length === 4) {
    hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }

  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  // 当 hex 格式无效时返回透明色
  if ([r, g, b].some(isNaN)) {
    return `rgba(0, 0, 0, ${opacity})`;
  }

  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
};

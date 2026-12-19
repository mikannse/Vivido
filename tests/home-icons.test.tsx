/**
 * E06.2 — 首页图标统一：头部三个入口用共享 AppIcon 替换字符图标。
 *
 * 覆盖 E06-REQ-08..11 与 OKR-6：
 * - 头部只渲染 AppIcon（View 自绘），不再渲染旧字符图标；
 * - 三个图标同一组件、同一画布尺寸、同一按钮对齐与可点区域；
 * - timeline → grid，carousel → layers；切换不查询、不清已加载页（E02.1 不回退）；
 * - 三个按钮仍分别切换布局 / 进入回顾岛 / 进入设置，布局 accessibilityLabel 保留。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act } from 'react';
import type { ReactElement } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry } from '../src/types';
import { HomeScreen } from '../src/screens/HomeScreen';
import { AppIcon, APP_ICON_SIZE } from '../src/components/AppIcon';
import type { AppIconName } from '../src/components/AppIcon';
import { colors, fontSizes } from '../src/theme';
import { getDiariesPaginated, getDiaryDataVersion } from '../src/services/database';
import { PREF_KEYS, setPreference } from '../src/services/preferences';

const LEGACY_GLYPHS = ['▦', '☰', '◎', '⚙'] as const;
const ICON_NAMES: AppIconName[] = ['grid', 'layers', 'compass', 'settings'];
const HEADER_BUTTON_TEST_IDS = [
  'home-layout-toggle',
  'home-discovery-button',
  'home-settings-button',
] as const;

const LEGACY_GLYPH_PATTERN = new RegExp(`[${LEGACY_GLYPHS.join('')}]`, 'g');

const ROOT = join(__dirname, '..');

/** 递归收集 App.tsx + src/ 下所有 TS/TSX 源码（静态字符图标回归扫描范围）。 */
const walkSourceFiles = (dir: string): string[] => {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(fullPath));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      files.push(fullPath);
    }
  }
  return files;
};

const SOURCE_FILES = [join(ROOT, 'App.tsx'), ...walkSourceFiles(join(ROOT, 'src'))].sort();

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};
const mockFocusState = { tick: 0 };
const mockPreferences = {
  homeLayout: 'timeline',
  homeScrollY: '0',
};

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useNavigation: () => mockNavigation,
    // 每次 tick +1 等价于 blur → focus：先 cleanup，再重新执行 callback。
    useFocusEffect: (callback: () => void | (() => void)) => {
      const tick = mockFocusState.tick;
      actualReact.useEffect(callback, [callback, tick]);
    },
  };
});

jest.mock('react-native-safe-area-context', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockSafeAreaView(props: Record<string, unknown>) {
    return actualReact.createElement(View, props);
  }
  return { SafeAreaView: MockSafeAreaView };
});

jest.mock('../src/components/TimelineCard', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text: NativeText } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockTimelineCard({ diary }: { diary: { id: string; title: string } }) {
    return actualReact.createElement(NativeText, null, diary.title);
  }
  return { TimelineCard: MockTimelineCard };
});

jest.mock('../src/components/CarouselCard', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text: NativeText } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockCarouselCard({ diary }: { diary: { id: string; title: string } }) {
    return actualReact.createElement(NativeText, null, diary.title);
  }
  return { CarouselCard: MockCarouselCard };
});

jest.mock('../src/services/database', () => ({
  getDiariesPaginated: jest.fn(),
  getDiaryDataVersion: jest.fn(),
  // E07.1：这些 E06.2 测试默认没有「那年今日」匹配（空候选 → 不渲染 section）。
  getOnThisDayCandidates: jest.fn(async () => []),
}));

jest.mock('../src/services/preferences', () => ({
  PREF_KEYS: {
    homeLayout: 'pref.home.layout',
    homeScrollY: 'pref.home.scrollY',
    detailMode: 'pref.detail.mode',
  },
  getPreferenceSync: (key: string, fallback: string) => {
    if (key === 'pref.home.layout') return mockPreferences.homeLayout;
    if (key === 'pref.home.scrollY') return mockPreferences.homeScrollY;
    return fallback;
  },
  setPreference: jest.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockedGetDiariesPaginated = jest.mocked(getDiariesPaginated);
const mockedGetDiaryDataVersion = jest.mocked(getDiaryDataVersion);
const mockedSetPreference = jest.mocked(setPreference);

// ---------------------------------------------------------------------------
// Fake database + render helpers
// ---------------------------------------------------------------------------

const BASE_TIME = 1_760_000_000_000;
let allDiaries: DiaryEntry[] = [];
let dataVersion = 0;

const makeDiary = (index: number, overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: `diary-${index}`,
  title: `日记 ${index}`,
  content: `日记 ${index} 的正文`,
  media: [],
  tags: [],
  createdAt: BASE_TIME - index * 60_000,
  updatedAt: BASE_TIME - index * 60_000,
  ...overrides,
});

const seedDiaries = (count: number): void => {
  allDiaries = Array.from({ length: count }, (_, index) => makeDiary(index));
};

const defaultGetDiariesPaginated = async (
  limit: number,
  offset: number,
): Promise<{ diaries: DiaryEntry[] }> => ({
  diaries: allDiaries.slice(offset, offset + limit),
});

const flushTicks = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks();
  });
};

let renderer: ReactTestRenderer | null = null;
let consoleErrorSpy: jest.SpyInstance;

const mountLoaded = async (): Promise<ReactTestRenderer> => {
  const holder: { current: ReactTestRenderer | null } = { current: null };
  await act(async () => {
    holder.current = create(<HomeScreen />);
  });
  if (!holder.current) throw new Error('HomeScreen was not rendered');
  renderer = holder.current;
  await flush();
  return holder.current;
};

const getFlatList = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll((node) => node.type === (FlatList as unknown));
  if (matches.length === 0) throw new Error('FlatList was not rendered');
  return matches[0];
};

const listIds = (r: ReactTestRenderer): string[] =>
  (getFlatList(r).props.data as DiaryEntry[]).map((diary) => diary.id);

const triggerEndReached = async (r: ReactTestRenderer): Promise<void> => {
  const flatList = getFlatList(r);
  await act(async () => {
    flatList.props.onEndReached();
    await flushTicks();
  });
  await flush();
};

/**
 * 只收集渲染树里的文本子节点。FlatList 的 ScrollView props 里带有 refreshControl
 * 元素（含 React fiber 引用），整棵 toJSON 直接 stringify 会循环引用。
 */
const collectText = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node && typeof node === 'object') {
    const children = (node as { children?: unknown }).children;
    if (children != null) return collectText(children);
  }
  return '';
};

const renderedText = (r: ReactTestRenderer): string => collectText(r.toJSON());

const hasTestID = (r: ReactTestRenderer, testID: string): boolean =>
  r.root.findAll((node) => node.props?.testID === testID).length > 0;

const pressable = (r: ReactTestRenderer, testID: string): ReactTestInstance => {
  const matches = r.root.findAll(
    (node) => node.props?.testID === testID && typeof node.props?.onPress === 'function',
  );
  if (matches.length === 0) throw new Error(`No pressable with testID "${testID}"`);
  return matches[0];
};

const iconsIn = (node: ReactTestInstance): ReactTestInstance[] =>
  node.findAll((child) => child.type === (AppIcon as unknown));

const iconNameIn = (r: ReactTestRenderer, buttonTestID: string): AppIconName => {
  const icons = iconsIn(pressable(r, buttonTestID));
  if (icons.length !== 1) {
    throw new Error(`Expected one AppIcon inside ${buttonTestID}, got ${icons.length}`);
  }
  return icons[0].props.name as AppIconName;
};

const flattenStyle = (node: ReactTestInstance): Record<string, unknown> =>
  (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

const iconHost = (r: ReactTestRenderer, name: AppIconName): ReactTestInstance => {
  // RN 的 View 包装层与宿主节点都会带 props.testID，只取真正的宿主 View。
  const matches = r.root.findAll(
    (node) => typeof node.type === 'string' && node.props?.testID === `app-icon-${name}`,
  );
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one app-icon-${name} host, got ${matches.length}`);
  }
  return matches[0];
};

type InkShape = { style: Record<string, unknown> };

/** 图标宿主内真正绘制墨迹的绝对定位形状 View（不含外层画布 wrapper）。 */
const absShapesIn = (host: ReactTestInstance): InkShape[] =>
  host
    .findAll((node) => typeof node.type === 'string' && flattenStyle(node).position === 'absolute')
    .map((node) => ({ style: flattenStyle(node) }));

const iconInkShapes = (r: ReactTestRenderer, name: AppIconName): InkShape[] => {
  const shapes = absShapesIn(iconHost(r, name));
  if (shapes.length < 2) throw new Error(`app-icon-${name} has no inner ink shapes`);
  return shapes;
};

/** 从实际渲染出的内层形状计算墨迹外接框（left/top + width/height 的并集）。 */
const inkExtents = (shapes: InkShape[]) => {
  const left = Math.min(...shapes.map(({ style }) => style.left as number));
  const top = Math.min(...shapes.map(({ style }) => style.top as number));
  const right = Math.max(
    ...shapes.map(({ style }) => (style.left as number) + (style.width as number)),
  );
  const bottom = Math.max(
    ...shapes.map(({ style }) => (style.top as number) + (style.height as number)),
  );
  return { left, top, right, bottom, width: right - left, height: bottom - top };
};

/**
 * 真实墨迹外接框必须精确铺满画布（不是只有外层 wrapper 是 size×size）；
 * 同时每个形状都必须落在画布内且有正尺寸。
 */
const expectInkFillsCanvas = (shapes: InkShape[], size: number): void => {
  const extents = inkExtents(shapes);
  expect(extents.left).toBeCloseTo(0, 6);
  expect(extents.top).toBeCloseTo(0, 6);
  expect(extents.right).toBeCloseTo(size, 6);
  expect(extents.bottom).toBeCloseTo(size, 6);
  expect(extents.width).toBeCloseTo(size, 6);
  expect(extents.height).toBeCloseTo(size, 6);
  for (const { style } of shapes) {
    const left = style.left as number;
    const top = style.top as number;
    const width = style.width as number;
    const height = style.height as number;
    expect(left).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(left + width).toBeLessThanOrEqual(size + 1e-6);
    expect(top + height).toBeLessThanOrEqual(size + 1e-6);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
  }
};

const renderAppIcon = (element: ReactElement): ReactTestRenderer => {
  const holder: { current: ReactTestRenderer | null } = { current: null };
  act(() => {
    holder.current = create(element);
  });
  if (!holder.current) throw new Error('AppIcon was not rendered');
  return holder.current;
};

const unmount = (r: ReactTestRenderer): void => {
  act(() => {
    r.unmount();
  });
};

const pressableAncestor = (node: ReactTestInstance): ReactTestInstance => {
  let current = node.parent;
  while (current) {
    if (typeof current.props?.onPress === 'function') return current;
    current = current.parent;
  }
  throw new Error('Icon is not inside a pressable');
};

/** 从图标本身向上找到它所在的按钮并触发 onPress（模拟点图标）。 */
const pressIcon = async (r: ReactTestRenderer, name: AppIconName): Promise<void> => {
  const target = pressableAncestor(iconHost(r, name));
  await act(async () => {
    target.props.onPress();
    await flushTicks();
  });
};

const expectNoLegacyGlyphs = (r: ReactTestRenderer): void => {
  const text = renderedText(r);
  for (const glyph of LEGACY_GLYPHS) {
    expect(text).not.toContain(glyph);
  }
};

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  allDiaries = [];
  dataVersion = 0;
  mockFocusState.tick = 0;
  mockPreferences.homeLayout = 'timeline';
  mockPreferences.homeScrollY = '0';

  mockedGetDiariesPaginated.mockReset();
  mockedGetDiariesPaginated.mockImplementation(defaultGetDiariesPaginated);
  mockedGetDiaryDataVersion.mockReset();
  mockedGetDiaryDataVersion.mockImplementation(() => dataVersion);
  mockedSetPreference.mockReset();
  mockedSetPreference.mockResolvedValue(undefined);
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  if (renderer) {
    const active = renderer;
    renderer = null;
    await act(async () => {
      active.unmount();
    });
  }
  consoleErrorSpy.mockRestore();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('E06.2 首页图标统一（E06-REQ-08 / 09）', () => {
  it('三个头部入口由同一个 AppIcon 组件绘制：无字符图标、同尺寸、同对齐，按钮顺序与可点区域不变', async () => {
    seedDiaries(3);
    const r = await mountLoaded();

    const icons = r.root.findAll((node) => node.type === (AppIcon as unknown));
    expect(icons).toHaveLength(3);
    expect(icons.map((icon) => icon.props.name)).toEqual(['grid', 'compass', 'settings']);
    expect(APP_ICON_SIZE).toBe(fontSizes[20]);

    for (const icon of icons) {
      expect(icon.props.size).toBe(APP_ICON_SIZE);
      expect(icon.props.color).toBe(colors.textSecondary);
      // View 自绘：图标子树里没有任何 Text 节点（不是字符 / emoji / 字体图标）。
      expect(icon.findAll((node) => node.type === (Text as unknown))).toHaveLength(0);
    }

    for (const name of ['grid', 'compass', 'settings'] as const) {
      const flat = flattenStyle(iconHost(r, name));
      expect(flat.width).toBe(APP_ICON_SIZE);
      expect(flat.height).toBe(APP_ICON_SIZE);
      expect(flat.position).toBe('relative');
      // 不只是外层画布：内层真正的绘制形状并集也必须铺满 20×20。
      expectInkFillsCanvas(iconInkShapes(r, name), APP_ICON_SIZE);
    }

    // 三个按钮仍是同一个 40×40 命中区、同一套居中样式。
    const buttonStyles = HEADER_BUTTON_TEST_IDS.map((testID) => {
      const flat = flattenStyle(pressable(r, testID));
      expect(flat.width).toBe(40);
      expect(flat.height).toBe(40);
      expect(flat.alignItems).toBe('center');
      expect(flat.justifyContent).toBe('center');
      return flat;
    });
    expect(buttonStyles[1]).toEqual(buttonStyles[0]);
    expect(buttonStyles[2]).toEqual(buttonStyles[0]);

    // 按钮顺序保持：布局切换 → 回顾岛 → 设置。
    const orderedIds = r.root
      .findAll(
        (node) =>
          typeof node.props?.testID === 'string' &&
          (HEADER_BUTTON_TEST_IDS as readonly string[]).includes(node.props.testID),
      )
      .map((node) => node.props.testID as string)
      .filter((id, index, ids) => ids.indexOf(id) === index);
    expect(orderedIds).toEqual([...HEADER_BUTTON_TEST_IDS]);

    // 布局按钮原有的 accessibilityLabel 保留。
    const toggleByLabel = r.root.findAll(
      (node) =>
        node.props?.accessibilityLabel === '切换浏览布局' &&
        typeof node.props?.onPress === 'function',
    );
    expect(toggleByLabel.length).toBeGreaterThan(0);
    expect(toggleByLabel[0].props.testID).toBe('home-layout-toggle');

    // OKR-6：渲染出的 Home 文本里没有任何旧字符图标。
    expectNoLegacyGlyphs(r);
    // 文本收集本身是有效的：正常文案仍在。
    expect(renderedText(r)).toContain('Vivido');
    expect(renderedText(r)).toContain('日记 0');
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

describe('E06.2 布局图标状态映射与切换行为（E06-REQ-10 / 11）', () => {
  it('timeline → grid、carousel → layers；切换不查询、保留已加载的 40 条与 accessibilityLabel', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    expect(listIds(r)).toHaveLength(40);
    mockedGetDiariesPaginated.mockClear();
    mockedSetPreference.mockClear();

    // 默认时间线：网格图标。
    expect(iconNameIn(r, 'home-layout-toggle')).toBe('grid');
    expect(hasTestID(r, 'app-icon-grid')).toBe(true);
    expect(hasTestID(r, 'app-icon-layers')).toBe(false);

    // 点网格图标 → 轮播 + 叠层图标。
    await pressIcon(r, 'grid');
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(iconNameIn(r, 'home-layout-toggle')).toBe('layers');
    expect(hasTestID(r, 'app-icon-layers')).toBe(true);
    expect(hasTestID(r, 'app-icon-grid')).toBe(false);
    expect(mockedSetPreference).toHaveBeenCalledWith(PREF_KEYS.homeLayout, 'carousel');
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(listIds(r)).toHaveLength(40);
    expect(listIds(r)[0]).toBe('diary-0');
    expect(r.root.findAll((node) => node.type === (AppIcon as unknown))).toHaveLength(3);
    expectInkFillsCanvas(iconInkShapes(r, 'layers'), APP_ICON_SIZE);
    expectNoLegacyGlyphs(r);

    // 布局按钮的 accessibilityLabel 在切换后仍然保留。
    const toggleByLabel = r.root.findAll(
      (node) =>
        node.props?.accessibilityLabel === '切换浏览布局' &&
        typeof node.props?.onPress === 'function',
    );
    expect(toggleByLabel.length).toBeGreaterThan(0);
    expect(toggleByLabel[0].props.testID).toBe('home-layout-toggle');

    // 点叠层图标 → 时间线 + 网格图标；仍 0 查询、40 条不变。
    await pressIcon(r, 'layers');
    expect(getFlatList(r).props.horizontal).toBeFalsy();
    expect(iconNameIn(r, 'home-layout-toggle')).toBe('grid');
    expect(hasTestID(r, 'app-icon-grid')).toBe(true);
    expect(hasTestID(r, 'app-icon-layers')).toBe(false);
    expect(mockedSetPreference).toHaveBeenLastCalledWith(PREF_KEYS.homeLayout, 'timeline');
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(listIds(r)).toHaveLength(40);
    expect(listIds(r)[0]).toBe('diary-0');
    expectInkFillsCanvas(iconInkShapes(r, 'grid'), APP_ICON_SIZE);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('点三个图标仍分别切换布局、进入回顾岛、进入设置', async () => {
    seedDiaries(2);
    const r = await mountLoaded();
    mockNavigation.navigate.mockClear();

    await pressIcon(r, 'grid');
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();

    await pressIcon(r, 'compass');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Discovery');

    await pressIcon(r, 'settings');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Settings');
    expect(mockNavigation.navigate.mock.calls).toEqual([['Discovery'], ['Settings']]);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

describe('AppIcon 契约与真实墨迹几何（E06-REQ-08 / 09）', () => {
  it('四个 name 都渲染无 Text 的自绘 View；默认画布 20、默认色 textSecondary、默认 testID 稳定，墨迹铺满 20×20', () => {
    for (const name of ICON_NAMES) {
      const r = renderAppIcon(<AppIcon name={name} />);

      const hosts = r.root.findAll(
        (node) => typeof node.type === 'string' && node.props?.testID === `app-icon-${name}`,
      );
      expect(hosts).toHaveLength(1);
      const flat = flattenStyle(hosts[0]);
      expect(flat.width).toBe(APP_ICON_SIZE);
      expect(flat.height).toBe(APP_ICON_SIZE);
      expect(flat.position).toBe('relative');

      expect(r.root.findAll((node) => node.type === (Text as unknown))).toHaveLength(0);

      // 真实墨迹：所有内层形状的并集精确等于 20×20（不是只有 wrapper 的 20×20）。
      const shapes = iconInkShapes(r, name);
      expectInkFillsCanvas(shapes, APP_ICON_SIZE);
      // 默认颜色落到每一个绘制形状（实心填充或圆环描边），不是只看某一个节点。
      for (const { style } of shapes) {
        expect(style.backgroundColor ?? style.borderColor).toBe(colors.textSecondary);
      }

      unmount(r);
    }
  });

  it('size 覆盖会等比缩放内层几何（不只是画布 wrapper），且墨迹仍铺满新画布', () => {
    const size = 32;
    const ratio = size / APP_ICON_SIZE;

    for (const name of ICON_NAMES) {
      const base = renderAppIcon(<AppIcon name={name} />);
      const baseShapes = iconInkShapes(base, name);
      unmount(base);

      const scaled = renderAppIcon(<AppIcon name={name} size={size} />);
      const flat = flattenStyle(iconHost(scaled, name));
      expect(flat.width).toBe(size);
      expect(flat.height).toBe(size);

      const scaledShapes = iconInkShapes(scaled, name);
      expect(scaledShapes).toHaveLength(baseShapes.length);
      expectInkFillsCanvas(scaledShapes, size);

      scaledShapes.forEach(({ style }, index) => {
        const baseStyle = baseShapes[index].style;
        for (const key of ['left', 'top', 'width', 'height', 'borderRadius', 'borderWidth']) {
          if (baseStyle[key] === undefined) {
            expect(style[key]).toBeUndefined();
          } else {
            expect(style[key]).toBeCloseTo((baseStyle[key] as number) * ratio, 6);
          }
        }
      });

      unmount(scaled);
    }
  });

  it('color 覆盖会传到每个内层形状（填充 + 圆环描边），testID 可覆盖', () => {
    for (const name of ICON_NAMES) {
      const r = renderAppIcon(<AppIcon name={name} color={colors.primary} />);
      for (const { style } of iconInkShapes(r, name)) {
        expect(style.backgroundColor ?? style.borderColor).toBe(colors.primary);
        expect(style.backgroundColor).not.toBe(colors.textSecondary);
        expect(style.borderColor).not.toBe(colors.textSecondary);
      }
      unmount(r);
    }

    const r = renderAppIcon(
      <AppIcon name="layers" size={32} color={colors.primary} testID="custom-icon" />,
    );
    const hosts = r.root.findAll(
      (node) => typeof node.type === 'string' && node.props?.testID === 'custom-icon',
    );
    expect(hosts).toHaveLength(1);
    expect(flattenStyle(hosts[0]).width).toBe(32);
    expect(r.root.findAll((node) => node.props?.testID === 'app-icon-layers')).toHaveLength(0);
    expect(r.root.findAll((node) => node.type === (Text as unknown))).toHaveLength(0);
    const customShapes = absShapesIn(hosts[0]);
    expectInkFillsCanvas(customShapes, 32);
    for (const { style } of customShapes) {
      expect(style.backgroundColor).toBe(colors.primary);
    }
    unmount(r);
  });
});

describe('OKR-6 — 首页与全源码字符图标清零', () => {
  it('App.tsx + src/ 全量源码里都没有 ▦ ☰ ◎ ⚙（旧字符图标不可回归）', () => {
    expect(SOURCE_FILES).toContain(join(ROOT, 'App.tsx'));
    expect(SOURCE_FILES).toContain(join(ROOT, 'src/screens/HomeScreen.tsx'));
    expect(SOURCE_FILES).toContain(join(ROOT, 'src/components/AppIcon.tsx'));
    expect(SOURCE_FILES.length).toBeGreaterThan(30);

    const offenders: string[] = [];
    for (const file of SOURCE_FILES) {
      const source = readFileSync(file, 'utf8');
      const hits = source.match(new RegExp(LEGACY_GLYPH_PATTERN.source, 'g'));
      if (hits) offenders.push(`${relative(ROOT, file)} (${hits.join('')})`);
    }
    expect(offenders).toEqual([]);
  });
});

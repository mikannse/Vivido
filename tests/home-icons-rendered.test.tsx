/**
 * E06.2 / OKR-6 — 真实 Home 渲染（不 mock 卡片 / 骨架 / 空态）的字符图标回归。
 *
 * tests/home-icons.test.tsx 用轻量卡片 mock 验证头部图标行为；这里改为渲染真实的
 * TimelineCard / CarouselCard / HomeSkeleton / 空态，确认整个 Home 树（含真实卡片）
 * 不含旧字符图标 ▦ ☰ ◎ ⚙，同时头部仍是三个共享 AppIcon（轮播时为 layers）。
 */
import { act } from 'react';
import { FlatList } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry } from '../src/types';
import { HomeScreen } from '../src/screens/HomeScreen';
import { AppStartupProvider, type AppStartupState } from '../src/contexts/AppStartupContext';
import { AppIcon } from '../src/components/AppIcon';
import { TimelineCard } from '../src/components/TimelineCard';
import { CarouselCard } from '../src/components/CarouselCard';
import { getDiariesPaginated, getDiaryDataVersion } from '../src/services/database';

const LEGACY_GLYPHS = ['▦', '☰', '◎', '⚙'] as const;

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockFocusState = { tick: 0 };
const mockPreferences = { homeLayout: 'timeline', homeScrollY: '0' };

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

// 真实卡片只渲染文字（media = []），但模块仍会 import 图片 / 视频占位组件；mock 掉原生重依赖。
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/components/VideoPoster', () => ({ VideoPoster: () => null }));

jest.mock('../src/services/database', () => ({
  getDiariesPaginated: jest.fn(),
  getDiaryDataVersion: jest.fn(),
  // 本文件只关心字符图标回归：默认没有「那年今日」匹配。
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
  setPreference: jest.fn(async () => undefined),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockedGetDiariesPaginated = jest.mocked(getDiariesPaginated);
const mockedGetDiaryDataVersion = jest.mocked(getDiaryDataVersion);

// ---------------------------------------------------------------------------
// Fake database — 带 tag 的真实卡片数据（覆盖 CarouselCard 的标题 / 正文 / 标签文案）
// ---------------------------------------------------------------------------

const BASE_TIME = 1_760_000_000_000;

const makeDiary = (index: number): DiaryEntry => ({
  id: `diary-${index}`,
  title: `真实卡片标题 ${index}`,
  content: `真实卡片正文 ${index}`,
  media: [],
  tags: [{ id: `tag-${index}`, name: `标签 ${index}`, color: '#c47030', createdAt: BASE_TIME }],
  createdAt: BASE_TIME - index * 60_000,
  updatedAt: BASE_TIME - index * 60_000,
});

let allDiaries: DiaryEntry[] = [];
let dataVersion = 0;

const seedDiaries = (count: number): void => {
  allDiaries = Array.from({ length: count }, (_, index) => makeDiary(index));
};

const defaultGetDiariesPaginated = async (
  limit: number,
  offset: number,
): Promise<{ diaries: DiaryEntry[] }> => ({
  diaries: allDiaries.slice(offset, offset + limit),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const flushTicks = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks();
  });
};

const makeStartup = (overrides: Partial<AppStartupState> = {}): AppStartupState => ({
  databaseReady: true,
  startupError: null,
  retryDatabase: jest.fn(),
  fontsLoaded: true,
  fontsFailed: false,
  ...overrides,
});

let renderer: ReactTestRenderer | null = null;
let consoleErrorSpy: jest.SpyInstance;

const track = async (r: ReactTestRenderer): Promise<ReactTestRenderer> => {
  renderer = r;
  return r;
};

const mountHome = async (startup: AppStartupState = makeStartup()): Promise<ReactTestRenderer> => {
  let r: ReactTestRenderer | null = null;
  await act(async () => {
    r = create(
      <AppStartupProvider value={startup}>
        <HomeScreen />
      </AppStartupProvider>,
    );
  });
  if (!r) throw new Error('HomeScreen was not rendered');
  await flush();
  return r;
};

const getFlatList = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll((node) => node.type === (FlatList as unknown));
  if (matches.length === 0) throw new Error('FlatList was not rendered');
  return matches[0];
};

/** 只收集渲染树里的文本子节点（FlatList props 里的 React fiber 引用不可 stringify）。 */
const collectText = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node && typeof node === 'object') {
    const children = (node as { children?: unknown }).children;
    if (children != null) return collectText(children);
  }
  return '';
};

const text = (r: ReactTestRenderer): string => collectText(r.toJSON());

const hasTestID = (r: ReactTestRenderer, testID: string): boolean =>
  r.root.findAll((node) => node.props?.testID === testID).length > 0;

const pressable = (r: ReactTestRenderer, testID: string): ReactTestInstance => {
  const matches = r.root.findAll(
    (node) => node.props?.testID === testID && typeof node.props?.onPress === 'function',
  );
  if (matches.length === 0) throw new Error(`No pressable with testID "${testID}"`);
  return matches[0];
};

const iconNames = (r: ReactTestRenderer): string[] =>
  r.root
    .findAll((node) => node.type === (AppIcon as unknown))
    .map((icon) => icon.props.name as string);

const toggleLayout = async (r: ReactTestRenderer): Promise<void> => {
  await act(async () => {
    pressable(r, 'home-layout-toggle').props.onPress();
    await flushTicks();
  });
};

const expectNoLegacyGlyphs = (r: ReactTestRenderer): void => {
  const rendered = text(r);
  for (const glyph of LEGACY_GLYPHS) {
    expect(rendered).not.toContain(glyph);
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

describe('E06.2 真实 Home 状态（不 mock 卡片 / 骨架 / 空态）', () => {
  it('骨架态：databaseReady=false 时渲染真实 HomeSkeleton，头部仍是 3 个 AppIcon 且无旧字符', async () => {
    seedDiaries(2);
    const r = await track(
      await mountHome(makeStartup({ databaseReady: false, fontsLoaded: false })),
    );

    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(iconNames(r)).toEqual(['grid', 'compass', 'settings']);
    expectNoLegacyGlyphs(r);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('空态：0 条日记时渲染「还没有日记」空态（无骨架 / 无卡片），无旧字符', async () => {
    seedDiaries(0);
    const r = await track(await mountHome());

    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(text(r)).toContain('还没有日记');
    expect(r.root.findAll((node) => node.type === (TimelineCard as unknown))).toHaveLength(0);
    expect(iconNames(r)).toEqual(['grid', 'compass', 'settings']);
    expectNoLegacyGlyphs(r);
  });

  it('真实时间线 → 轮播卡片：真实 TimelineCard / CarouselCard 文本渲染后整棵 Home 仍无旧字符', async () => {
    seedDiaries(2);
    const r = await track(await mountHome());

    // 时间线：真实 TimelineCard 渲染标题 / 正文。
    expect(
      r.root.findAll((node) => node.type === (TimelineCard as unknown)).length,
    ).toBeGreaterThan(0);
    expect(text(r)).toContain('真实卡片标题 0');
    expect(text(r)).toContain('真实卡片正文 0');
    expect(iconNames(r)).toEqual(['grid', 'compass', 'settings']);
    expectNoLegacyGlyphs(r);

    // 切轮播：真实 CarouselCard 渲染（含标签文案），布局图标变 layers。
    await toggleLayout(r);
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(r.root.findAll((node) => node.type === (TimelineCard as unknown))).toHaveLength(0);
    expect(
      r.root.findAll((node) => node.type === (CarouselCard as unknown)).length,
    ).toBeGreaterThan(0);
    expect(text(r)).toContain('真实卡片标题 0');
    expect(text(r)).toContain('真实卡片正文 0');
    expect(text(r)).toContain('标签 0');
    expect(iconNames(r)).toEqual(['layers', 'compass', 'settings']);
    expectNoLegacyGlyphs(r);
  });
});

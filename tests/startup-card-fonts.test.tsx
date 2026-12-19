/**
 * E04.1 — 真实卡片的字体回退（不是 mock 卡片）：
 * DB 已就绪但字体 pending / failed 时，真实 TimelineCard / CarouselCard 的可见文本
 * 显式不带自定义 fontFamily（系统字体）；字体 loaded 后同一 Home 实例就地切回自定义字体
 * （不重挂、不额外查询、不触发滚动恢复）。
 *
 * 与 startup-home.test.tsx 不同：这里不 mock 卡片组件，直接渲染真实卡片的文本样式。
 */
import { act } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry } from '../src/types';
import { HomeScreen } from '../src/screens/HomeScreen';
import { AppStartupProvider, type AppStartupState } from '../src/contexts/AppStartupContext';
import { getDiariesPaginated, getDiaryDataVersion } from '../src/services/database';
import { setPreference } from '../src/services/preferences';

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockFocusState = { tick: 0 };
const mockPreferences = { homeLayout: 'timeline', homeScrollY: '0' };

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useNavigation: () => mockNavigation,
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

// 真实卡片只渲染文字（diary.media = []），但模块仍会 import 图片 / 视频占位组件；mock 掉原生重依赖。
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/components/VideoPoster', () => ({ VideoPoster: () => null }));

jest.mock('../src/services/database', () => ({
  getDiariesPaginated: jest.fn(),
  getDiaryDataVersion: jest.fn(),
  // E07.1：默认空候选，卡片字体测试不出现「那年今日」。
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
const mockedSetPreference = jest.mocked(setPreference);

// ---------------------------------------------------------------------------
// Fake database — 2 条无媒体日记，带 tag（覆盖 CarouselCard 的 date / title / preview / tag 文本面）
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

const seedDiaries = (): void => {
  allDiaries = [makeDiary(0), makeDiary(1)];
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
  fontsLoaded: false,
  fontsFailed: false,
  ...overrides,
});

let currentStartup: AppStartupState = makeStartup();

const mountHome = async (startup: AppStartupState = makeStartup()): Promise<ReactTestRenderer> => {
  currentStartup = startup;
  let r: ReactTestRenderer | null = null;
  await act(async () => {
    r = create(
      <AppStartupProvider value={currentStartup}>
        <HomeScreen />
      </AppStartupProvider>,
    );
  });
  if (!r) throw new Error('HomeScreen was not rendered');
  return r;
};

const updateStartup = async (r: ReactTestRenderer, startup: AppStartupState): Promise<void> => {
  currentStartup = startup;
  await act(async () => {
    r.update(
      <AppStartupProvider value={currentStartup}>
        <HomeScreen />
      </AppStartupProvider>,
    );
    await flushTicks();
  });
};

let renderer: ReactTestRenderer | null = null;
let scrollSpy: jest.SpyInstance;
let consoleErrorSpy: jest.SpyInstance;

const track = async (r: ReactTestRenderer): Promise<ReactTestRenderer> => {
  renderer = r;
  return r;
};

const getFlatList = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll((node) => node.type === (FlatList as unknown));
  if (matches.length === 0) throw new Error('FlatList was not rendered');
  return matches[0];
};

const listIds = (r: ReactTestRenderer): string[] =>
  (getFlatList(r).props.data as DiaryEntry[]).map((diary) => diary.id);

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

/** 所有 Text 节点上实际生效的 fontFamily 集合（真实卡片的样式也在此列）。 */
const fontFamilies = (r: ReactTestRenderer): string[] => {
  const families = new Set<string>();
  for (const node of r.root.findAll((n) => n.type === (Text as unknown))) {
    const flat = StyleSheet.flatten(node.props.style as never) as
      { fontFamily?: string } | undefined;
    if (flat?.fontFamily) families.add(flat.fontFamily);
  }
  return [...families];
};

type FlatFontStyle = { fontFamily?: string } | undefined;

/** 文本包含 fragment 的 Text 节点（真实卡片文本）的扁平样式。 */
const stylesForText = (r: ReactTestRenderer, fragment: string): FlatFontStyle[] => {
  const matches: FlatFontStyle[] = [];
  for (const node of r.root.findAll((n) => n.type === (Text as unknown))) {
    if (collectText(node.props.children).includes(fragment)) {
      matches.push(StyleSheet.flatten(node.props.style as never) as { fontFamily?: string });
    }
  }
  return matches;
};

const toggleLayout = async (r: ReactTestRenderer): Promise<void> => {
  await act(async () => {
    pressable(r, 'home-layout-toggle').props.onPress();
    await flushTicks();
  });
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
  currentStartup = makeStartup();

  mockedGetDiariesPaginated.mockReset();
  mockedGetDiariesPaginated.mockImplementation(defaultGetDiariesPaginated);
  mockedGetDiaryDataVersion.mockReset();
  mockedGetDiaryDataVersion.mockImplementation(() => dataVersion);
  mockedSetPreference.mockReset();
  mockedSetPreference.mockResolvedValue(undefined);

  scrollSpy = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
  // console.error 被抑制输出，但每个 test 结尾都断言了期望次数（这里期望 0 次 / 精确次数）。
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
  scrollSpy.mockRestore();
  consoleErrorSpy.mockRestore();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('真实 TimelineCard / CarouselCard 的字体回退与就地切换（E04-REQ-06 / 07 / 12）', () => {
  it('DB 就绪 + 字体 pending：真实卡片文本无自定义 fontFamily；字体 loaded 后同一实例切回自定义字体（0 额外查询、不滚动）', async () => {
    seedDiaries();
    const r = await track(await mountHome(makeStartup({ fontsLoaded: false })));
    await flush();

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    // 真实卡片已渲染（不是 mock 的裸 Text）。
    expect(text(r)).toContain('真实卡片标题 0');
    expect(text(r)).toContain('真实卡片正文 0');
    // 字体 pending：整棵可见树（Home 头部 + 真实卡片文本）都没有自定义 fontFamily。
    expect(fontFamilies(r)).toEqual([]);
    const pendingTitleStyles = stylesForText(r, '真实卡片标题 0');
    expect(pendingTitleStyles.length).toBeGreaterThan(0);
    for (const style of pendingTitleStyles) expect(style?.fontFamily).toBeUndefined();
    const pendingBodyStyles = stylesForText(r, '真实卡片正文 0');
    expect(pendingBodyStyles.length).toBeGreaterThan(0);
    for (const style of pendingBodyStyles) expect(style?.fontFamily).toBeUndefined();

    // 字体仍 pending 时切到轮播：真实 CarouselCard 的 date / title / preview / tag 文本同样回退系统字体。
    await toggleLayout(r);
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(text(r)).toContain('真实卡片标题 0');
    expect(text(r)).toContain('真实卡片正文 0');
    expect(text(r)).toContain('标签 0');
    expect(fontFamilies(r)).toEqual([]);

    // 字体 loaded（同一个 Home 实例、同一个轮播布局）：就地切回自定义字体。
    const queryCountBefore = mockedGetDiariesPaginated.mock.calls.length;
    await updateStartup(r, makeStartup({ fontsLoaded: true }));

    expect(fontFamilies(r)).toEqual(
      expect.arrayContaining(['PlayfairDisplay', 'LXGWWenKaiLite', 'SmileySans']),
    );
    expect(stylesForText(r, '真实卡片标题 0').some((s) => s?.fontFamily === 'SmileySans')).toBe(
      true,
    );
    expect(stylesForText(r, '真实卡片正文 0').some((s) => s?.fontFamily === 'LXGWWenKaiLite')).toBe(
      true,
    );
    expect(stylesForText(r, '标签 0').some((s) => s?.fontFamily === 'LXGWWenKaiLite')).toBe(true);
    expect(mockedGetDiariesPaginated.mock.calls.length).toBe(queryCountBefore);
    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(scrollSpy).not.toHaveBeenCalled();

    // 切回时间线：真实 TimelineCard 的 title / preview 也已是自定义字体，查询数不变。
    await toggleLayout(r);
    expect(getFlatList(r).props.horizontal).toBeFalsy();
    expect(stylesForText(r, '真实卡片标题 0').some((s) => s?.fontFamily === 'SmileySans')).toBe(
      true,
    );
    expect(stylesForText(r, '真实卡片正文 0').some((s) => s?.fontFamily === 'LXGWWenKaiLite')).toBe(
      true,
    );
    expect(mockedGetDiariesPaginated.mock.calls.length).toBe(queryCountBefore);
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('fontsFailed=true（字体加载失败）：真实卡片内容仍显示、显式系统字体、不出启动错误层', async () => {
    seedDiaries();
    const r = await track(await mountHome(makeStartup({ fontsLoaded: false, fontsFailed: true })));
    await flush();

    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);
    expect(text(r)).toContain('真实卡片标题 0');
    expect(text(r)).toContain('真实卡片正文 0');
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(fontFamilies(r)).toEqual([]);
    for (const style of stylesForText(r, '真实卡片标题 0')) {
      expect(style?.fontFamily).toBeUndefined();
    }

    // 失败态切到轮播也是系统字体（CarouselCard 同样读 fontsFailed / fontsLoaded）。
    await toggleLayout(r);
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(text(r)).toContain('真实卡片标题 0');
    expect(text(r)).toContain('标签 0');
    expect(fontFamilies(r)).toEqual([]);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

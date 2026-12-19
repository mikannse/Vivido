/**
 * E07.1 「那年今日」Home 集成测试（Phase 2）。
 *
 * 渲染真实 HomeScreen（真实 useOnThisDayMatches / OnThisDaySection / usePreference /
 * FlatList / AppIcon），mock 导航、数据库与偏好存储；覆盖：
 * - 只有旧日记匹配时才出现，位于两套布局的列表之上（E07-REQ-01/02/03/13/14）；
 * - 内容（年份 / 标题 / 无标题 / 篇数）与顺序（E07-REQ-05/06）；
 * - 点按行 → navigation.navigate('Detail', { diaryId })（E07-REQ-07）；
 * - 全量：只加载第 0 页（20 条）时，第 0 页之外的去年今天仍列出（E07-REQ-15）；
 * - focus 后数据变化 / 本地日期更替会重算（E07-REQ-08/11）；
 * - DB 未就绪时跳过，就绪后加载（E04.1）；
 * - 有匹配时 E02.1 连续性仍在：无变化 focus 0 列表查询、滚动 / 分页 / 重载恢复不变；
 * - 候选查询失败静默，不影响列表、保留旧匹配（E07 计划失败策略）。
 */
import { act } from 'react';
import { AppState, FlatList, StyleSheet } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry } from '../src/types';
import { HomeScreen } from '../src/screens/HomeScreen';
import { ON_THIS_DAY_LIST_MAX_HEIGHT } from '../src/components/OnThisDaySection';
import { AppStartupProvider, type AppStartupState } from '../src/contexts/AppStartupContext';
import {
  getDiariesPaginated,
  getDiaryDataVersion,
  getOnThisDayCandidates,
} from '../src/services/database';
import { PREF_KEYS, setPreference } from '../src/services/preferences';
import type { OnThisDayCandidate } from '../src/utils/onThisDay';

// ---------------------------------------------------------------------------
// Mocks（与 home-continuity / home-icons / home-render-count 相同口径）
// ---------------------------------------------------------------------------

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockFocusState = { tick: 0 };
const mockPreferences = { homeLayout: 'timeline', homeScrollY: '0' };

/** AppState change 监听器注册表：测「同一屏过夜 / 回前台」时手动触发。 */
const appStateListeners: ((state: string) => void)[] = [];
let appStateSpy: jest.SpiedFunction<typeof AppState.addEventListener>;

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useNavigation: () => mockNavigation,
    // 每次 tick +1 等价于 blur → focus：先 cleanup，再重新执行 focus callback。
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
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockTimelineCard({ diary }: { diary: { id: string; title: string } }) {
    return actualReact.createElement(Text, { testID: `timeline-card-${diary.id}` }, diary.title);
  }
  return { TimelineCard: MockTimelineCard };
});

jest.mock('../src/components/CarouselCard', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockCarouselCard({ diary }: { diary: { id: string; title: string } }) {
    return actualReact.createElement(Text, { testID: `carousel-card-${diary.id}` }, diary.title);
  }
  return { CarouselCard: MockCarouselCard };
});

jest.mock('../src/services/database', () => ({
  getDiariesPaginated: jest.fn(),
  getDiaryDataVersion: jest.fn(),
  getOnThisDayCandidates: jest.fn(),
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
const mockedGetOnThisDayCandidates = jest.mocked(getOnThisDayCandidates);
const mockedSetPreference = jest.mocked(setPreference);

// ---------------------------------------------------------------------------
// 固定本地时间：2026-12-19 12:00（Asia/Shanghai 环境为本地 12:00）
// ---------------------------------------------------------------------------

const NOW = new Date(2026, 11, 19, 12, 0, 0);
const at = (year: number, month: number, day: number, hour = 12, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
const TODAY_BASE = at(2026, 12, 19, 10, 0);

const candidate = (id: string, createdAt: number, title = `旧日记 ${id}`): OnThisDayCandidate => ({
  id,
  createdAt,
  title,
});

const candidateOf = (diary: DiaryEntry): OnThisDayCandidate => ({
  id: diary.id,
  title: diary.title,
  createdAt: diary.createdAt,
});

let allDiaries: DiaryEntry[] = [];
let allCandidates: OnThisDayCandidate[] = [];
let dataVersion = 0;

const makeDiary = (index: number, overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: `diary-${index}`,
  title: `日记 ${index}`,
  content: `日记 ${index} 的正文`,
  media: [],
  tags: [],
  createdAt: TODAY_BASE - index * 60_000,
  updatedAt: TODAY_BASE - index * 60_000,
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

const createStartup = (overrides: Partial<AppStartupState> = {}): AppStartupState => ({
  databaseReady: true,
  startupError: null,
  retryDatabase: jest.fn(),
  fontsLoaded: true,
  fontsFailed: false,
  ...overrides,
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const flushTicks = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks();
  });
};

// Deterministic rAF queue（与 home-continuity 相同）：数据变更重载后的滚动恢复只排一帧。
type RafCallback = (time: number) => void;
type RafHost = { requestAnimationFrame?: (callback: RafCallback) => number };
const rafHost = globalThis as unknown as RafHost;
const rafQueue: RafCallback[] = [];
let originalRaf: ((callback: RafCallback) => number) | undefined;

const installRafQueue = (): void => {
  originalRaf = rafHost.requestAnimationFrame;
  rafHost.requestAnimationFrame = (callback: RafCallback) => {
    rafQueue.push(callback);
    return rafQueue.length;
  };
};

const restoreRaf = (): void => {
  rafHost.requestAnimationFrame = originalRaf;
};

const flushRaf = async (): Promise<void> => {
  await act(async () => {
    const callbacks = rafQueue.splice(0);
    for (const callback of callbacks) callback(0);
    await flushTicks();
  });
};

let renderer: ReactTestRenderer | null = null;
let scrollSpy: jest.SpyInstance;
let consoleErrorSpy: jest.SpyInstance;

const appTree = (startup?: AppStartupState) =>
  startup ? (
    <AppStartupProvider value={startup}>
      <HomeScreen />
    </AppStartupProvider>
  ) : (
    <HomeScreen />
  );

const mountHome = async (startup?: AppStartupState): Promise<ReactTestRenderer> => {
  await act(async () => {
    renderer = create(appTree(startup));
    await flushTicks();
  });
  await flush();
  return renderer!;
};

const rerenderHome = async (r: ReactTestRenderer, startup?: AppStartupState): Promise<void> => {
  await act(async () => {
    r.update(appTree(startup));
    await flushTicks();
  });
  await flush();
};

const refocus = async (r: ReactTestRenderer, startup?: AppStartupState): Promise<void> => {
  mockFocusState.tick += 1;
  await rerenderHome(r, startup);
};

/** 只收集渲染树里的文本子节点（FlatList 的 refreshControl 带 fiber 引用，不能整棵 stringify）。 */
const collectText = (node: unknown): string => {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node && typeof node === 'object') {
    const children = (node as { children?: unknown }).children;
    if (children != null) return collectText(children);
  }
  return '';
};

const text = (r: ReactTestRenderer): string => collectText(r.toJSON());

type JsonNode = { props?: Record<string, unknown>; children?: unknown };

const walkJson = (node: unknown, visit: (node: JsonNode) => void): void => {
  if (Array.isArray(node)) {
    node.forEach((child) => walkJson(child, visit));
    return;
  }
  if (node && typeof node === 'object') {
    const jsonNode = node as JsonNode;
    visit(jsonNode);
    if (jsonNode.children != null) walkJson(jsonNode.children, visit);
  }
};

const jsonNodesByTestId = (r: ReactTestRenderer, testID: string): JsonNode[] => {
  const found: JsonNode[] = [];
  walkJson(r.toJSON(), (node) => {
    if (node.props?.testID === testID) found.push(node);
  });
  return found;
};

const textAt = (r: ReactTestRenderer, testID: string): string => {
  const nodes = jsonNodesByTestId(r, testID);
  if (nodes.length === 0) throw new Error(`testID not found: ${testID}`);
  return collectText(nodes[0].children).trim();
};

const hasTestId = (r: ReactTestRenderer, testID: string): boolean =>
  r.root.findAll((node) => node.props?.testID === testID).length > 0;

const styleAt = (r: ReactTestRenderer, testID: string): Record<string, unknown> => {
  const nodes = jsonNodesByTestId(r, testID);
  if (nodes.length === 0) throw new Error(`testID not found: ${testID}`);
  return StyleSheet.flatten(nodes[0].props?.style as never) ?? {};
};

/** 「那年今日」行的 diaryId，按渲染顺序（去重）。 */
const candidateIds = (r: ReactTestRenderer): string[] => {
  const ids: string[] = [];
  walkJson(r.toJSON(), (node) => {
    const id = node.props?.testID;
    if (typeof id === 'string' && id.startsWith('on-this-day-row-') && !ids.includes(id)) {
      ids.push(id.slice('on-this-day-row-'.length));
    }
  });
  return ids;
};

/** 只收集 `on-this-day-list` ScrollView 子树内的行 id（证明行确实在滚动容器里）。 */
const rowIdsInsideList = (r: ReactTestRenderer): string[] => {
  const listNode = jsonNodesByTestId(r, 'on-this-day-list')[0];
  if (!listNode) throw new Error('on-this-day-list not found');
  const ids: string[] = [];
  walkJson(listNode.children, (node) => {
    const id = node.props?.testID;
    if (typeof id === 'string' && id.startsWith('on-this-day-row-') && !ids.includes(id)) {
      ids.push(id.slice('on-this-day-row-'.length));
    }
  });
  return ids;
};

const getFlatList = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll((node) => node.type === (FlatList as unknown));
  if (matches.length === 0) throw new Error('FlatList was not rendered');
  return matches[0];
};

const listData = (r: ReactTestRenderer): DiaryEntry[] => getFlatList(r).props.data as DiaryEntry[];
const listIds = (r: ReactTestRenderer): string[] => listData(r).map((diary) => diary.id);

/** section 必须在 `home-list` 之前出现（两套布局共用同一个兄弟节点，不是列表 header）。 */
const assertSectionAboveList = (r: ReactTestRenderer): void => {
  const located = r.root.findAll((node) => {
    const id = node.props?.testID;
    return id === 'on-this-day-section' || id === 'home-list';
  });
  const firstSection = located.findIndex((node) => node.props.testID === 'on-this-day-section');
  const firstList = located.findIndex((node) => node.props.testID === 'home-list');
  expect(firstSection).toBeGreaterThanOrEqual(0);
  expect(firstList).toBeGreaterThan(firstSection);
  // section 不是列表的 header / data：FlatList 的数据始终只是日记。
  expect(getFlatList(r).props.ListHeaderComponent).toBeUndefined();
};

const pressableRow = (r: ReactTestRenderer, diaryId: string): ReactTestInstance => {
  const matches = r.root.findAll(
    (node) =>
      node.props?.testID === `on-this-day-row-${diaryId}` &&
      typeof node.props?.onPress === 'function',
  );
  if (matches.length === 0) throw new Error(`No pressable on-this-day row for ${diaryId}`);
  return matches[0];
};

const pressableByLabel = (r: ReactTestRenderer, label: string): ReactTestInstance => {
  const matches = r.root.findAll(
    (node) => node.props?.accessibilityLabel === label && typeof node.props?.onPress === 'function',
  );
  const composite = matches.find((node) => typeof node.type !== 'string');
  if (!composite) throw new Error(`No pressable node with accessibilityLabel "${label}"`);
  return composite;
};

const toggleLayout = async (r: ReactTestRenderer): Promise<void> => {
  const node = pressableByLabel(r, '切换浏览布局');
  await act(async () => {
    node.props.onPress();
    await flushTicks();
  });
  await flush();
};

const triggerEndReached = async (r: ReactTestRenderer): Promise<void> => {
  const flatList = getFlatList(r);
  await act(async () => {
    flatList.props.onEndReached();
    await flushTicks();
  });
  await flush();
};

const scrollTo = async (r: ReactTestRenderer, y: number): Promise<void> => {
  const flatList = getFlatList(r);
  await act(async () => {
    flatList.props.onScroll({ nativeEvent: { contentOffset: { y } } });
  });
};

const setMeasurements = async (
  r: ReactTestRenderer,
  contentHeight: number,
  viewportHeight: number,
): Promise<void> => {
  const flatList = getFlatList(r);
  await act(async () => {
    flatList.props.onContentSizeChange(0, contentHeight);
    flatList.props.onLayout({
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: viewportHeight } },
    });
  });
};

/** 触发 AppState change 监听器（background / inactive / active）。 */
const triggerAppState = async (state: string): Promise<void> => {
  await act(async () => {
    for (const listener of [...appStateListeners]) listener(state);
    await flushTicks();
  });
};

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ doNotFake: ['hrtime'] });
  jest.setSystemTime(NOW);
  mockFocusState.tick = 0;
  mockNavigation.navigate.mockReset();
  mockPreferences.homeLayout = 'timeline';
  mockPreferences.homeScrollY = '0';
  allDiaries = [];
  allCandidates = [];
  dataVersion = 0;
  rafQueue.length = 0;
  renderer = null;
  installRafQueue();

  mockedGetDiariesPaginated.mockReset();
  mockedGetDiariesPaginated.mockImplementation(defaultGetDiariesPaginated);
  mockedGetDiaryDataVersion.mockReset();
  mockedGetDiaryDataVersion.mockImplementation(() => dataVersion);
  mockedGetOnThisDayCandidates.mockReset();
  mockedGetOnThisDayCandidates.mockImplementation(async () => allCandidates);
  mockedSetPreference.mockReset();
  mockedSetPreference.mockResolvedValue(undefined);

  scrollSpy = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  appStateListeners.length = 0;
  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    handler: (state: string) => void,
  ) => {
    appStateListeners.push(handler);
    return {
      remove: jest.fn(() => {
        const index = appStateListeners.indexOf(handler);
        if (index >= 0) appStateListeners.splice(index, 1);
      }),
    };
  }) as unknown as typeof AppState.addEventListener);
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
  appStateSpy.mockRestore();
  restoreRaf();
  jest.useRealTimers();
});

// ===========================================================================
// 可见性 / 位置 / 内容 / 点按
// ===========================================================================

describe('Home × 那年今日 — 可见性、位置、内容与点按', () => {
  it('时间线布局：有旧日记时 section 在列表上方，显示年份 / 标题 / 无标题 / 篇数（E07-REQ-01/05/06/13/14）', async () => {
    seedDiaries(3);
    allCandidates = [
      candidate('old-2024', at(2024, 12, 19, 20), '海边的下午'),
      candidate('old-2023', at(2023, 12, 19, 9), '   '),
      candidate('old-2025', at(2025, 12, 19, 8), '去年的今天'),
      candidate('this-year', at(2026, 12, 19, 9), '今年今天'),
      candidate('other-day', at(2025, 12, 18, 9), '昨天'),
    ];

    const r = await mountHome();

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    expect(hasTestId(r, 'on-this-day-section')).toBe(true);
    expect(textAt(r, 'on-this-day-heading')).toBe('那年今日');
    expect(textAt(r, 'on-this-day-count')).toBe('3 篇');
    expect(candidateIds(r)).toEqual(['old-2025', 'old-2024', 'old-2023']);
    expect(textAt(r, 'on-this-day-year-old-2025')).toBe('2025 年');
    expect(textAt(r, 'on-this-day-year-old-2024')).toBe('2024 年');
    expect(textAt(r, 'on-this-day-entry-title-old-2025')).toBe('去年的今天');
    expect(textAt(r, 'on-this-day-entry-title-old-2024')).toBe('海边的下午');
    expect(textAt(r, 'on-this-day-entry-title-old-2023')).toBe('无标题');

    // 今年今天 / 差一天都不出现。
    expect(text(r)).not.toContain('今年今天');
    expect(text(r)).not.toContain('昨天');

    // section 在列表之前，且列表自身数据没被 section 污染。
    assertSectionAboveList(r);
    expect(listIds(r)).toEqual(['diary-0', 'diary-1', 'diary-2']);
    expect(text(r)).toContain('日记 0');

    // E06.2 的图标与布局开关仍在（本次集成没有替换 header）。
    expect(hasTestId(r, 'app-icon-grid')).toBe(true);
    expect(hasTestId(r, 'home-layout-toggle')).toBe(true);
  });

  it('空候选：不渲染 section，列表照常加载（E07-REQ-02）', async () => {
    seedDiaries(2);
    allCandidates = [];

    const r = await mountHome();

    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(text(r)).not.toContain('那年今日');
    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
  });

  it('只有今年今天 / 差一天：不渲染 section（E07-REQ-03）', async () => {
    seedDiaries(2);
    allCandidates = [
      candidate('this-year', at(2026, 12, 19, 9), '今年今天'),
      candidate('yesterday', at(2025, 12, 18, 9), '昨天'),
      candidate('tomorrow', at(2025, 12, 20, 9), '明天'),
    ];

    const r = await mountHome();

    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(text(r)).not.toContain('那年今日');
    expect(text(r)).not.toContain('今年今天');
  });

  it('轮播布局与切换：section 始终在两种布局的列表上方；切换不重查列表、不丢匹配（E07-REQ-13）', async () => {
    seedDiaries(3);
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '旧日记')];

    const r = await mountHome();

    // 时间线：非横向；网格图标。
    expect(Boolean(getFlatList(r).props.horizontal)).toBe(false);
    expect(hasTestId(r, 'app-icon-grid')).toBe(true);
    assertSectionAboveList(r);
    expect(candidateIds(r)).toEqual(['old']);

    // 切到轮播（E06.2 的 AppIcon 换成语义层图标）。
    await toggleLayout(r);
    expect(Boolean(getFlatList(r).props.horizontal)).toBe(true);
    expect(hasTestId(r, 'app-icon-layers')).toBe(true);
    expect(candidateIds(r)).toEqual(['old']);
    assertSectionAboveList(r);
    expect(text(r)).toContain('旧日记');

    // 切回时间线：section 仍在、列表数据仍在。
    await toggleLayout(r);
    expect(Boolean(getFlatList(r).props.horizontal)).toBe(false);
    assertSectionAboveList(r);
    expect(candidateIds(r)).toEqual(['old']);
    expect(listIds(r)).toEqual(['diary-0', 'diary-1', 'diary-2']);

    // 布局切换不触发任何列表 / 候选重查（E02.1 连续性 + E06.2 不变）。
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
  });

  it('点按匹配行 → navigation.navigate("Detail", { diaryId })（E07-REQ-07）', async () => {
    seedDiaries(2);
    allCandidates = [
      candidate('old-2024', at(2024, 12, 19, 9), '甲'),
      candidate('old-2025', at(2025, 12, 19, 9), '乙'),
    ];

    const r = await mountHome();

    await act(async () => {
      pressableRow(r, 'old-2024').props.onPress();
    });
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Detail', { diaryId: 'old-2024' });

    await act(async () => {
      pressableRow(r, 'old-2025').props.onPress();
    });
    expect(mockNavigation.navigate).toHaveBeenNthCalledWith(2, 'Detail', { diaryId: 'old-2025' });
  });

  it('全量：首页只加载第 0 页（20 条）时，第 0 页之外的去年今天仍被列出（E07-REQ-15）', async () => {
    allDiaries = [
      ...Array.from({ length: 45 }, (_, index) => makeDiary(index)),
      makeDiary(999, {
        id: 'old-match',
        title: '去年的今天',
        createdAt: at(2025, 12, 19, 8),
        updatedAt: at(2025, 12, 19, 8),
      }),
    ];
    allCandidates = allDiaries.map(candidateOf);

    const r = await mountHome();

    // 列表只查了第 0 页（20 条），old-match 在页外。
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(listData(r)).toHaveLength(20);
    expect(listIds(r)).not.toContain('old-match');

    // 轻量全量候选里包含它 → section 显示。
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(candidateIds(r)).toEqual(['old-match']);
    expect(textAt(r, 'on-this-day-count')).toBe('1 篇');
    expect(textAt(r, 'on-this-day-year-old-match')).toBe('2025 年');
    expect(textAt(r, 'on-this-day-entry-title-old-match')).toBe('去年的今天');
  });

  it('30 条匹配：行全部在封顶 ScrollView 内、section 仍在列表上方、列表不被挤掉（E07-REQ-06/13）', async () => {
    seedDiaries(2);
    allCandidates = Array.from({ length: 30 }, (_, index) =>
      candidate(`many-${index}`, at(2025 - (index % 10), 12, 19, 0, index), `很多 ${index}`),
    );

    const r = await mountHome();

    expect(candidateIds(r)).toHaveLength(30);
    expect(textAt(r, 'on-this-day-count')).toBe('30 篇');
    assertSectionAboveList(r);

    // 行列表是封顶高度的 ScrollView；30 行都在它的子树里（全部可达，不截断）。
    expect(styleAt(r, 'on-this-day-list').maxHeight).toBe(ON_THIS_DAY_LIST_MAX_HEIGHT);
    expect(ON_THIS_DAY_LIST_MAX_HEIGHT).toBeLessThanOrEqual(240);
    expect(rowIdsInsideList(r)).toEqual(candidateIds(r));
    expect(rowIdsInsideList(r)).toHaveLength(30);

    // 首页列表仍正常加载并保留自己的两篇日记。
    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
  });
});

// ===========================================================================
// focus：数据变化 / 日期更替 / DB 就绪 / E02.1 连续性 / 失败静默
// ===========================================================================

describe('Home × 那年今日 — focus 重算与启动状态', () => {
  it('数据变化后 refocus：section 更新 / 消失，列表也照常刷新（E07-REQ-08）', async () => {
    seedDiaries(2);
    allCandidates = [candidate('old-a', at(2025, 12, 19, 9), '旧标题')];

    const r = await mountHome();
    expect(candidateIds(r)).toEqual(['old-a']);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    // 编辑 / 新建：数据版本 +1；匹配变成 2024 年的 old-b（旧标题不再匹配）。
    allDiaries = [makeDiary(100, { title: '新写的日记' }), ...allDiaries];
    allCandidates = [candidate('old-b', at(2024, 12, 19, 10), '新标题')];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();

    await refocus(r);

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(candidateIds(r)).toEqual(['old-b']);
    expect(text(r)).toContain('新标题');
    expect(text(r)).not.toContain('旧标题');
    expect(textAt(r, 'on-this-day-year-old-b')).toBe('2024 年');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(text(r)).toContain('新写的日记');

    // 删除 / 改期：无匹配 → section 消失；列表照常重载。
    allCandidates = [];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();

    await refocus(r);

    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(3);
    expect(listIds(r)[0]).toBe('diary-100');
  });

  it('日期更替后 refocus：按新本地日期重算；数据没变则列表不重查（E07-REQ-11 / E02.1）', async () => {
    seedDiaries(2);
    allCandidates = [
      candidate('dec19', at(2025, 12, 19, 9), '十九号'),
      candidate('dec20', at(2025, 12, 20, 9), '二十号'),
    ];

    const r = await mountHome();
    expect(candidateIds(r)).toEqual(['dec19']);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);

    // 数据版本没变，只把本地日期推进一天；下次 focus 重算。
    jest.setSystemTime(new Date(2026, 11, 20, 0, 1, 0));
    await refocus(r);

    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(candidateIds(r)).toEqual(['dec20']);
    expect(textAt(r, 'on-this-day-entry-title-dec20')).toBe('二十号');
    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);

    // 再推进一天：无对应旧日记 → section 隐藏；列表仍不重查。
    jest.setSystemTime(new Date(2026, 11, 21, 12, 0, 0));
    await refocus(r);

    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(3);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);
  });

  it('同一屏过夜：AppState background → active 后按新本地日期重算，列表不重查（E07-REQ-11）', async () => {
    seedDiaries(2);
    allCandidates = [
      candidate('dec19', at(2025, 12, 19, 9), '十九号'),
      candidate('dec20', at(2025, 12, 20, 9), '二十号'),
    ];

    const r = await mountHome();
    expect(candidateIds(r)).toEqual(['dec19']);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(appStateListeners).toHaveLength(1);

    // 同一天 background → active：重查候选、结果不变；列表不重查。
    await triggerAppState('background');
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(candidateIds(r)).toEqual(['dec19']);

    // 同一屏过夜：日期到 12-20，Home 一直 focused（没有 focus 事件）。
    await triggerAppState('background');
    jest.setSystemTime(new Date(2026, 11, 20, 7, 30, 0));
    await triggerAppState('active');
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(3);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(candidateIds(r)).toEqual(['dec20']);
    expect(textAt(r, 'on-this-day-entry-title-dec20')).toBe('二十号');
  });

  it('DB 未就绪时跳过列表与候选查询、不显示 section；就绪后加载；再次未就绪清空（E04.1）', async () => {
    seedDiaries(2);
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '旧日记')];
    const notReady = createStartup({ databaseReady: false });
    const ready = createStartup({ databaseReady: true });

    const r = await mountHome(notReady);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(mockedGetOnThisDayCandidates).not.toHaveBeenCalled();
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(listData(r)).toEqual([]);

    // 就绪：首载列表 + 候选，section 出现。
    await rerenderHome(r, ready);
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);
    expect(candidateIds(r)).toEqual(['old']);
    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);

    // 回到未就绪（启动重试）：清空列表与 section，不再发起任何查询。
    await rerenderHome(r, notReady);
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);
    expect(listData(r)).toEqual([]);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(1);

    // 再次就绪：重新加载并恢复 section。
    await rerenderHome(r, ready);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(2);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(candidateIds(r)).toEqual(['old']);
    expect(listIds(r)).toEqual(['diary-0', 'diary-1']);
  });

  it('有匹配时 E02.1 连续性不变：无变化 focus 不重查列表；数据变更重载 2 页并恢复滚动（E02-REQ-01..04）', async () => {
    seedDiaries(45);
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '稳定的旧日记')];

    const r = await mountHome();
    expect(listData(r)).toHaveLength(20);
    await triggerEndReached(r);
    await flush();
    expect(listData(r)).toHaveLength(40);
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);

    await scrollTo(r, 640);
    await setMeasurements(r, 4000, 800);
    expect(scrollSpy).not.toHaveBeenCalled();

    // 无变化 focus：候选照查（日期可能变），但列表 0 查询、不滚动、40 条与 section 都在。
    mockedGetDiariesPaginated.mockClear();
    await refocus(r);

    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);
    expect(listData(r)).toHaveLength(40);
    expect(candidateIds(r)).toEqual(['old']);
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(rafQueue).toHaveLength(0);
    // 离焦时仍把时间线滚动位置写回偏好。
    expect(mockedSetPreference).toHaveBeenCalledWith(PREF_KEYS.homeScrollY, '640');

    // 数据变化：重载已加载的 0..1 页；保留 40 条与滚动 640；section 保留。
    allDiaries = [makeDiary(100, { title: '新写的日记' }), ...allDiaries];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();

    await refocus(r);

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(listData(r)).toHaveLength(40);
    expect(listIds(r)[0]).toBe('diary-100');
    expect(text(r)).toContain('新写的日记');
    expect(candidateIds(r)).toEqual(['old']);
    expect(rafQueue).toHaveLength(1);
    expect(scrollSpy).not.toHaveBeenCalled();
    await flushRaf();
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 640, animated: false });

    // 页号保留：下一次触底取第 2 页（offset 40）。
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 40);
    expect(listData(r)).toHaveLength(46);
  });

  it('候选查询失败：记录日志、保留旧匹配、列表无感；下次 focus 恢复（E07 失败静默）', async () => {
    seedDiaries(2);
    allCandidates = [candidate('old', at(2025, 12, 19, 9), '已有匹配')];

    const r = await mountHome();
    expect(candidateIds(r)).toEqual(['old']);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);

    mockedGetOnThisDayCandidates.mockRejectedValueOnce(new Error('candidates down'));
    mockedGetDiariesPaginated.mockClear();

    await refocus(r);

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to load on-this-day diaries:',
      expect.any(Error),
    );
    // 列表不受影响、不重查；上一次的匹配保留。
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(listData(r)).toHaveLength(2);
    expect(candidateIds(r)).toEqual(['old']);

    // 下次 focus 成功：更新到新匹配。
    allCandidates = [candidate('old-b', at(2024, 12, 19, 9), '恢复后的匹配')];
    await refocus(r);

    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(3);
    expect(candidateIds(r)).toEqual(['old-b']);
    expect(text(r)).toContain('恢复后的匹配');
  });

  it('Home 级请求序号守卫：失焦后旧候选响应不覆盖新 focus 的结果', async () => {
    seedDiaries(2);
    let resolveFirst!: (value: OnThisDayCandidate[]) => void;
    let resolveSecond!: (value: OnThisDayCandidate[]) => void;
    const first = new Promise<OnThisDayCandidate[]>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<OnThisDayCandidate[]>((resolve) => {
      resolveSecond = resolve;
    });
    mockedGetOnThisDayCandidates
      .mockImplementationOnce(() => first)
      .mockImplementationOnce(() => second);

    const r = await mountHome();
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);

    // 首个候选请求还没回来就再次 focus（新请求接管）。
    await refocus(r);
    expect(mockedGetOnThisDayCandidates).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveFirst([candidate('stale', at(2025, 12, 19, 9), '旧响应')]);
      await flushTicks();
    });
    expect(hasTestId(r, 'on-this-day-section')).toBe(false);

    await act(async () => {
      resolveSecond([candidate('fresh', at(2025, 12, 19, 9), '新响应')]);
      await flushTicks();
    });
    expect(candidateIds(r)).toEqual(['fresh']);
    expect(text(r)).toContain('新响应');
    expect(text(r)).not.toContain('旧响应');
  });
});

/**
 * E04.1 — 首页启动状态集成：DB 未就绪不查询、骨架 → 内容、字体回退 / 就地切换、
 * 未就绪前禁用动作、databaseReady false→true（首次启动 / 重试成功）触发首载一次。
 *
 * 渲染真实 HomeScreen + 真实 AppStartupContext / Provider；mock 导航、数据库、偏好与重型卡片。
 * 这里的卡片是裸 Text mock（不体现真实卡片字体）；真实 TimelineCard / CarouselCard 的字体回退
 * 由 tests/startup-card-fonts.test.tsx 覆盖。
 *
 * console.error 在 beforeEach 被 spy 抑制输出，但每个 test 结尾都断言了期望的调用次数
 * （0 次或精确条数），因此意外的 console.error / React act 警告会让测试失败。
 */
import { act } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry } from '../src/types';
import { HomeScreen } from '../src/screens/HomeScreen';
import { AppStartupProvider, type AppStartupState } from '../src/contexts/AppStartupContext';
import { getDiariesPaginated, getDiaryDataVersion } from '../src/services/database';
import { PREF_KEYS, setPreference } from '../src/services/preferences';

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockFocusState = { tick: 0 };
const mockPreferences = { homeLayout: 'timeline', homeScrollY: '0' };
const mockCardMounts = { timeline: 0, carousel: 0 };

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useNavigation: () => mockNavigation,
    // tick +1 等价于 blur → focus：先 cleanup，再按当前 callback 重新执行。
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
    actualReact.useEffect(() => {
      mockCardMounts.timeline += 1;
    }, []);
    return actualReact.createElement(
      NativeText,
      { testID: `timeline-card-${diary.id}` },
      diary.title,
    );
  }
  return { TimelineCard: MockTimelineCard };
});

jest.mock('../src/components/CarouselCard', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text: NativeText } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockCarouselCard({ diary }: { diary: { id: string; title: string } }) {
    actualReact.useEffect(() => {
      mockCardMounts.carousel += 1;
    }, []);
    return actualReact.createElement(
      NativeText,
      { testID: `carousel-card-${diary.id}` },
      diary.title,
    );
  }
  return { CarouselCard: MockCarouselCard };
});

jest.mock('../src/services/database', () => ({
  getDiariesPaginated: jest.fn(),
  getDiaryDataVersion: jest.fn(),
  // E07.1：默认空候选，启动首页测试不出现「那年今日」。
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
// Fake database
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

// ---------------------------------------------------------------------------
// Deferred + flush helpers
// ---------------------------------------------------------------------------

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flushTicks = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks();
  });
};

// ---------------------------------------------------------------------------
// Startup provider helpers
// ---------------------------------------------------------------------------

const makeStartup = (overrides: Partial<AppStartupState> = {}): AppStartupState => ({
  databaseReady: true,
  startupError: null,
  retryDatabase: jest.fn(),
  fontsLoaded: true,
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

const refocus = async (r: ReactTestRenderer): Promise<void> => {
  mockFocusState.tick += 1;
  await act(async () => {
    r.update(
      <AppStartupProvider value={currentStartup}>
        <HomeScreen />
      </AppStartupProvider>,
    );
    await flushTicks();
  });
  await flush();
};

// ---------------------------------------------------------------------------
// Tree helpers
// ---------------------------------------------------------------------------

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

const fontFamilies = (r: ReactTestRenderer): string[] => {
  const families = new Set<string>();
  for (const node of r.root.findAll((n) => n.type === (Text as unknown))) {
    const flat = StyleSheet.flatten(node.props.style as never) as
      { fontFamily?: string } | undefined;
    if (flat?.fontFamily) families.add(flat.fontFamily);
  }
  return [...families];
};

const titleFontFamily = (r: ReactTestRenderer): string | undefined => {
  const nodes = r.root.findAll((node) => node.props?.testID === 'home-title');
  if (nodes.length === 0) throw new Error('No home-title node');
  const flat = StyleSheet.flatten(nodes[0].props.style as never) as
    { fontFamily?: string } | undefined;
  return flat?.fontFamily;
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
  mockCardMounts.timeline = 0;
  mockCardMounts.carousel = 0;
  currentStartup = makeStartup();

  mockedGetDiariesPaginated.mockReset();
  mockedGetDiariesPaginated.mockImplementation(defaultGetDiariesPaginated);
  mockedGetDiaryDataVersion.mockReset();
  mockedGetDiaryDataVersion.mockImplementation(() => dataVersion);
  mockedSetPreference.mockReset();
  mockedSetPreference.mockResolvedValue(undefined);

  scrollSpy = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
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

describe('HomeScreen 启动门控与骨架（E04-REQ-01 / 02 / 03 / 05 / 11）', () => {
  it('DB 未就绪：0 查询、显示骨架与头部（无「加载中...」）；focus 变化仍不查；就绪后恰触发一次首载并填列表', async () => {
    seedDiaries(25);
    const firstPage = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => firstPage.promise);

    const r = await track(
      await mountHome(makeStartup({ databaseReady: false, fontsLoaded: false })),
    );

    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(mockedGetDiaryDataVersion).not.toHaveBeenCalled();
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(hasTestID(r, 'home-title')).toBe(true);
    expect(text(r)).toContain('Vivido');
    expect(text(r)).not.toContain('加载中...');
    expect(text(r)).not.toContain('还没有日记');
    expect(listIds(r)).toHaveLength(0);
    expect(titleFontFamily(r)).toBeUndefined();

    // 未就绪时即使 focus 变化也不查询。
    await refocus(r);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(mockedGetDiaryDataVersion).not.toHaveBeenCalled();

    // databaseReady false → true：触发一次首载；请求挂起期间仍是骨架。
    await updateStartup(r, makeStartup({ databaseReady: true, fontsLoaded: false }));
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(listIds(r)).toHaveLength(0);

    await act(async () => {
      firstPage.resolve({ diaries: allDiaries.slice(0, 20) });
      await flushTicks();
    });
    await flush();

    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(listIds(r)).toHaveLength(20);
    expect(text(r)).toContain('日记 0');
    expect(text(r)).not.toContain('加载中...');
    expect(titleFontFamily(r)).toBeUndefined();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('空库首载：挂起时骨架，成功后显示既有空态（不再骨架）；无「加载中...」', async () => {
    const firstPage = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => firstPage.promise);

    const r = await track(await mountHome());
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);

    await act(async () => {
      firstPage.resolve({ diaries: [] });
      await flushTicks();
    });
    await flush();

    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(text(r)).toContain('还没有日记');
    expect(text(r)).not.toContain('加载中...');
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('首载失败：骨架结束并显示空态（不卡骨架），下次 focus 重试第 0 页并填入内容', async () => {
    seedDiaries(25);
    mockedGetDiariesPaginated.mockRejectedValueOnce(new Error('first load failed'));

    const r = await track(await mountHome());
    await flush();

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load diaries:', expect.any(Error));
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(text(r)).toContain('还没有日记');
    expect(listIds(r)).toHaveLength(0);

    await refocus(r);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(2);
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 0);
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(listIds(r)).toHaveLength(20);
    // 重试成功后没有新增 console.error / act 警告。
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it('未就绪前禁用依赖 DB 的动作（回顾岛 / 设置 / 新建）；布局切换、下拉刷新、触底都不查询；就绪后恢复', async () => {
    seedDiaries(25);
    const r = await track(
      await mountHome(makeStartup({ databaseReady: false, fontsLoaded: false })),
    );

    expect(pressable(r, 'home-discovery-button').props.disabled).toBe(true);
    expect(pressable(r, 'home-settings-button').props.disabled).toBe(true);
    expect(pressable(r, 'home-add-button').props.disabled).toBe(true);
    // 布局切换只改偏好，不依赖 DB。
    expect(pressable(r, 'home-layout-toggle').props.disabled).toBeFalsy();

    await act(async () => {
      pressable(r, 'home-layout-toggle').props.onPress();
      await flushTicks();
    });
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();

    const refreshControl = getFlatList(r).props.refreshControl as ReactTestInstance;
    await act(async () => {
      await refreshControl.props.onRefresh();
      await flushTicks();
    });
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();

    await act(async () => {
      getFlatList(r).props.onEndReached();
      await flushTicks();
    });
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(mockedGetDiaryDataVersion).not.toHaveBeenCalled();

    await updateStartup(r, makeStartup({ databaseReady: true, fontsLoaded: true }));
    await flush();

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(pressable(r, 'home-discovery-button').props.disabled).toBe(false);
    expect(pressable(r, 'home-settings-button').props.disabled).toBe(false);
    expect(pressable(r, 'home-add-button').props.disabled).toBe(false);
    expect(listIds(r)).toHaveLength(20);
    expect(hasTestID(r, 'home-skeleton')).toBe(false);

    await act(async () => {
      pressable(r, 'home-add-button').props.onPress();
    });
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Editor', {});
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  // 注意：这是 Home 对 Provider 重新回到未就绪的容错契约（provider contract），不是 retry 证据 —
  // 真实 startup hook 只在 error 态接受 retry，不会出现 ready→false→…；真实重试路径见 startup-app。
  it('Provider 契约 / 容错：databaseReady 曾就绪后回退 false→true 会丢弃旧基线并重新取第 0 页', async () => {
    seedDiaries(25);
    const r = await track(await mountHome());
    await flush();
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(listIds(r)).toHaveLength(20);

    mockedGetDiariesPaginated.mockClear();
    await updateStartup(r, makeStartup({ databaseReady: false }));

    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(listIds(r)).toHaveLength(0);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();

    await updateStartup(r, makeStartup({ databaseReady: true }));
    await flush();

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(listIds(r)).toHaveLength(20);
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

describe('HomeScreen 字体回退与就地切换（E04-REQ-06 / 07 / 12）', () => {
  it('字体未就绪：内容照常显示、全程系统字体；字体就绪后同一实例切自定义字体（0 查询、卡片不重挂、不滚动）', async () => {
    seedDiaries(25);
    const r = await track(await mountHome(makeStartup({ fontsLoaded: false })));
    await flush();

    expect(listIds(r)).toHaveLength(20);
    expect(text(r)).toContain('日记 0');
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(titleFontFamily(r)).toBeUndefined();
    expect(fontFamilies(r)).toEqual([]);

    const cardMountsBefore = mockCardMounts.timeline;
    expect(cardMountsBefore).toBeGreaterThan(0);

    await act(async () => {
      getFlatList(r).props.onScroll({ nativeEvent: { contentOffset: { y: 480 } } });
    });

    const queryCountBefore = mockedGetDiariesPaginated.mock.calls.length;
    await updateStartup(r, makeStartup({ fontsLoaded: true }));

    expect(titleFontFamily(r)).toBe('PlayfairDisplay');
    expect(fontFamilies(r)).toEqual(expect.arrayContaining(['PlayfairDisplay', 'LXGWWenKaiLite']));
    // 就地切换：不多查、卡片不重挂、不触发滚动恢复。
    expect(mockedGetDiariesPaginated.mock.calls.length).toBe(queryCountBefore);
    expect(mockCardMounts.timeline).toBe(cardMountsBefore);
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(listIds(r)).toHaveLength(20);
    expect(hasTestID(r, 'home-skeleton')).toBe(false);

    // 滚动位置仍被 Home 记录：失焦 cleanup 写回 480；无变化 focus 不查询。
    await refocus(r);
    expect(mockedSetPreference).toHaveBeenCalledWith(PREF_KEYS.homeScrollY, '480');
    expect(mockedGetDiariesPaginated.mock.calls.length).toBe(queryCountBefore);
    expect(listIds(r)).toHaveLength(20);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('字体已失败（fontsFailed）但内容可用：仍显示日记与系统字体，不出启动错误层', async () => {
    seedDiaries(5);
    const r = await track(await mountHome(makeStartup({ fontsLoaded: false, fontsFailed: true })));
    await flush();

    expect(listIds(r)).toHaveLength(5);
    expect(titleFontFamily(r)).toBeUndefined();
    expect(fontFamilies(r)).toEqual([]);
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(text(r)).toContain('日记 0');
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

describe('HomeScreen Provider 就绪态下保持 E02.1 连续性', () => {
  it('无变化 focus / 切布局仍是 0 查询；列表与已加载页保持', async () => {
    seedDiaries(45);
    const r = await track(await mountHome());
    await flush();
    await act(async () => {
      getFlatList(r).props.onEndReached();
      await flushTicks();
    });
    await flush();
    expect(listIds(r)).toHaveLength(40);

    mockedGetDiariesPaginated.mockClear();
    await act(async () => {
      pressable(r, 'home-layout-toggle').props.onPress();
      await flushTicks();
    });
    await act(async () => {
      pressable(r, 'home-layout-toggle').props.onPress();
      await flushTicks();
    });
    await refocus(r);

    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(listIds(r)).toHaveLength(40);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

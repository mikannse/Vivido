/**
 * E04.1 — 冷启动 App 集成：先出导航壳 + 首页骨架，字体与 DB 并行，8 s 超时 / 失败可重试，
 * 字体失败回退系统字体，Web 仍显示「Web 版本暂不可用」，E03.3 空闲维护仍然接线。
 *
 * 渲染真实 App + 真实 HomeScreen + 真实 AppStartupContext / useStartupDatabase；
 * 只 mock 字体、数据库、偏好、导航容器与重型卡片（真实卡片字体回退见 startup-card-fonts）。
 *
 * console.error 在 beforeEach 被 spy 抑制输出，但每个 test 都断言了期望的调用次数
 * （0 次或精确条数），因此意外的 console.error / React act 警告会让测试失败。
 */
import { act, type ReactNode } from 'react';
import { FlatList, InteractionManager, Platform, StyleSheet } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { useFonts } from 'expo-font';
import App from '../App';
import type { DiaryEntry } from '../src/types';
import {
  getDiariesPaginated,
  getDiaryDataVersion,
  initDatabase,
  runDatabaseMaintenance,
} from '../src/services/database';

// ---------------------------------------------------------------------------
// Shared mock state (referenced lazily inside jest.mock factories)
// ---------------------------------------------------------------------------

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockFocusState = { tick: 0 };
const mockPreferences = { homeLayout: 'timeline', homeScrollY: '0' };
const mockMounts = { navigation: 0, timelineCards: 0, carouselCards: 0 };

jest.mock('expo-font', () => ({ useFonts: jest.fn() }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));

jest.mock('react-native-safe-area-context', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaProvider: ({ children }: { children?: ReactNode }) =>
      actualReact.createElement(View, null, children),
    SafeAreaView: (props: Record<string, unknown>) => actualReact.createElement(View, props),
  };
});

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockNavigationContainer({ children }: { children?: ReactNode }) {
    actualReact.useEffect(() => {
      mockMounts.navigation += 1;
    }, []);
    return actualReact.createElement(View, { testID: 'navigation-container' }, children);
  }
  return {
    NavigationContainer: MockNavigationContainer,
    useNavigation: () => mockNavigation,
    useFocusEffect: (callback: () => void | (() => void)) => {
      const tick = mockFocusState.tick;
      actualReact.useEffect(callback, [callback, tick]);
    },
  };
});

jest.mock('@react-navigation/native-stack', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  function MockNavigator({ children }: { children?: ReactNode }) {
    return actualReact.createElement(actualReact.Fragment, null, children);
  }
  function MockScreen({
    name,
    component: Component,
  }: {
    name: string;
    component?: React.ComponentType;
  }) {
    if (name !== 'Home' || !Component) return null;
    return actualReact.createElement(Component);
  }
  return { createNativeStackNavigator: () => ({ Navigator: MockNavigator, Screen: MockScreen }) };
});

jest.mock('../src/screens/EditorScreen', () => ({ EditorScreen: () => null }));
jest.mock('../src/screens/DetailScreen', () => ({ DetailScreen: () => null }));
jest.mock('../src/screens/SettingsScreen', () => ({ SettingsScreen: () => null }));
jest.mock('../src/screens/DiscoveryScreen', () => ({ DiscoveryScreen: () => null }));
jest.mock('../src/screens/SharePreviewScreen', () => ({ SharePreviewScreen: () => null }));

jest.mock('../src/components/TimelineCard', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text: NativeText } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockTimelineCard({ diary }: { diary: { id: string; title: string } }) {
    actualReact.useEffect(() => {
      mockMounts.timelineCards += 1;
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
      mockMounts.carouselCards += 1;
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
  initDatabase: jest.fn(async () => undefined),
  getDiariesPaginated: jest.fn(),
  getDiaryDataVersion: jest.fn(),
  // E07.1：默认空候选，启动测试不出现「那年今日」。
  getOnThisDayCandidates: jest.fn(async () => []),
  runDatabaseMaintenance: jest.fn(async () => undefined),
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

const mockedUseFonts = jest.mocked(useFonts);
const mockedInit = jest.mocked(initDatabase);
const mockedGetDiariesPaginated = jest.mocked(getDiariesPaginated);
const mockedGetDiaryDataVersion = jest.mocked(getDiaryDataVersion);
const mockedRunMaintenance = jest.mocked(runDatabaseMaintenance);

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
// Helpers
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

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const setFonts = (loaded: boolean, error: Error | null = null): void => {
  mockedUseFonts.mockReturnValue([loaded, error] as [boolean, Error | null]);
};

let renderer: ReactTestRenderer | null = null;
let scrollSpy: jest.SpyInstance;
let consoleErrorSpy: jest.SpyInstance;

type IdleHost = {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};
const idleHost = globalThis as unknown as IdleHost;
const originalRequestIdleCallback = idleHost.requestIdleCallback;
const originalCancelIdleCallback = idleHost.cancelIdleCallback;

// 与真机一致：E03.3 的空闲维护首选全局 requestIdleCallback（Jest 默认环境没有它，
// 若不安装 mock 会走 InteractionManager 兜底）。这里安装首选路径并断言兜底未被误用。
type IdleTask = { handle: number; callback: () => void; cancelled: boolean };
let idleTasks: IdleTask[] = [];
let nextIdleHandle = 1;
let requestIdleCallbackMock: jest.Mock;
let cancelIdleCallbackMock: jest.Mock;
let runAfterInteractionsSpy: jest.SpyInstance;

const renderApp = async (): Promise<ReactTestRenderer> => {
  let r: ReactTestRenderer | null = null;
  await act(async () => {
    r = create(<App />);
  });
  if (!r) throw new Error('App was not rendered');
  await act(async () => {
    await flush();
  });
  renderer = r;
  return r;
};

const rerenderApp = async (r: ReactTestRenderer): Promise<void> => {
  await act(async () => {
    r.update(<App />);
    await flush();
  });
};

const advanceTimers = async (ms: number): Promise<void> => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await flush();
  });
};

const fireIdle = async (): Promise<void> => {
  await act(async () => {
    for (const task of [...idleTasks]) {
      if (!task.cancelled) task.callback();
    }
    await flush();
  });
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
  jest.useFakeTimers();
  jest.clearAllMocks();

  allDiaries = [];
  dataVersion = 0;
  mockFocusState.tick = 0;
  mockPreferences.homeLayout = 'timeline';
  mockPreferences.homeScrollY = '0';
  mockMounts.navigation = 0;
  mockMounts.timelineCards = 0;
  mockMounts.carouselCards = 0;

  mockedUseFonts.mockReset();
  setFonts(false, null);
  mockedInit.mockReset();
  mockedInit.mockResolvedValue(undefined);
  mockedGetDiariesPaginated.mockReset();
  mockedGetDiariesPaginated.mockImplementation(defaultGetDiariesPaginated);
  mockedGetDiaryDataVersion.mockReset();
  mockedGetDiaryDataVersion.mockImplementation(() => dataVersion);
  mockedRunMaintenance.mockReset();
  mockedRunMaintenance.mockResolvedValue(undefined);

  idleTasks = [];
  nextIdleHandle = 1;
  requestIdleCallbackMock = jest.fn((callback: () => void) => {
    const handle = nextIdleHandle;
    nextIdleHandle += 1;
    idleTasks.push({ handle, callback, cancelled: false });
    return handle;
  });
  cancelIdleCallbackMock = jest.fn((handle: number) => {
    const task = idleTasks.find((item) => item.handle === handle);
    if (task) task.cancelled = true;
  });
  idleHost.requestIdleCallback = requestIdleCallbackMock;
  idleHost.cancelIdleCallback = cancelIdleCallbackMock;
  // 记录兜底路径有没有被误用（首选路径存在时不应碰 InteractionManager）。
  runAfterInteractionsSpy = jest.spyOn(InteractionManager, 'runAfterInteractions');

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
  runAfterInteractionsSpy.mockRestore();
  if (originalRequestIdleCallback) {
    idleHost.requestIdleCallback = originalRequestIdleCallback;
  } else {
    delete idleHost.requestIdleCallback;
  }
  if (originalCancelIdleCallback) {
    idleHost.cancelIdleCallback = originalCancelIdleCallback;
  } else {
    delete idleHost.cancelIdleCallback;
  }
  scrollSpy.mockRestore();
  consoleErrorSpy.mockRestore();
  jest.useRealTimers();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('冷启动先见壳（E04-REQ-01 / 02 / 03 / 04 / 05 / 06 / 07）', () => {
  it('首帧：字体 / DB 均挂起时已有导航壳 + Home 头部 + 骨架（无「加载中...」）；DB 先就绪即填入，字体后就地换字且不重挂', async () => {
    const initDeferred = createDeferred<void>();
    mockedInit.mockReturnValueOnce(initDeferred.promise);
    seedDiaries(6);

    const r = await renderApp();

    // 并行启动：useFonts 与 initDatabase 都已在挂起状态下被调用，互不等待。
    expect(mockedUseFonts).toHaveBeenCalled();
    expect(mockedInit).toHaveBeenCalledTimes(1);

    // 首帧可见：导航壳 + 首页头部 + 列表骨架；没有全屏 loading；未就绪不查列表。
    expect(hasTestID(r, 'navigation-container')).toBe(true);
    expect(hasTestID(r, 'home-title')).toBe(true);
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(text(r)).toContain('Vivido');
    expect(text(r)).not.toContain('加载中...');
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(mockedGetDiaryDataVersion).not.toHaveBeenCalled();
    expect(mockedRunMaintenance).not.toHaveBeenCalled();
    expect(runAfterInteractionsSpy).not.toHaveBeenCalled();
    expect(idleTasks).toHaveLength(0);

    // DB 先就绪，字体仍挂起：内容不被字体阻塞，头部用系统字体。
    await act(async () => {
      initDeferred.resolve();
      await flush();
    });

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(listIds(r)).toHaveLength(6);
    expect(text(r)).toContain('日记 0');
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(titleFontFamily(r)).toBeUndefined();
    expect(text(r)).not.toContain('加载中...');

    // 字体未就绪不计时：等超过 8 s 也不会出启动错误（DB 已成功，定时器已清）。
    await advanceTimers(8000);
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(text(r)).toContain('日记 0');

    // DB 就绪 + 渲染提交后，E03.3 空闲维护仍被排期一次，空闲时执行一次。
    expect(idleTasks).toHaveLength(1);
    expect(runAfterInteractionsSpy).not.toHaveBeenCalled();
    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    // 字体加载完成：同一导航壳 / Home 实例就地切换自定义字体。
    const navMountsBefore = mockMounts.navigation;
    const cardMountsBefore = mockMounts.timelineCards;
    const queryCountBefore = mockedGetDiariesPaginated.mock.calls.length;

    setFonts(true, null);
    await rerenderApp(r);

    expect(titleFontFamily(r)).toBe('PlayfairDisplay');
    // 字体就绪的 re-render 不会重跑启动 effect：init 仍只 1 次、列表仍只查 1 次。
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated.mock.calls.length).toBe(queryCountBefore);
    expect(mockMounts.navigation).toBe(navMountsBefore);
    expect(mockMounts.timelineCards).toBe(cardMountsBefore);
    expect(listIds(r)).toHaveLength(6);
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(text(r)).not.toContain('加载中...');

    // 成功已清定时器：再等 8 s 不会冒出超时错误。
    await advanceTimers(8000);
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(idleTasks).toHaveLength(1);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('DB 挂起期间字体状态翻转（re-render）不会重臂 8 s 超时：计时仍从 attempt 起点算', async () => {
    const initDeferred = createDeferred<void>();
    mockedInit.mockReturnValueOnce(initDeferred.promise);
    setFonts(false, null);
    seedDiaries(2);

    const r = await renderApp();
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(titleFontFamily(r)).toBeUndefined();

    // t=4000：DB attempt 仍挂起、字体仍 pending。
    await advanceTimers(4000);
    expect(hasTestID(r, 'startup-error')).toBe(false);

    // 字体翻转（pending → loaded）触发 re-render：DB attempt 未变，不能重跑启动 effect / 重置定时器。
    setFonts(true, null);
    await rerenderApp(r);
    expect(titleFontFamily(r)).toBe('PlayfairDisplay');
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(hasTestID(r, 'startup-error')).toBe(false);

    // 若字体 re-render 把 8 s 定时器重臂，t=7999 仍会等待、t=8000 不会超时；实际仍应在 t=8000 超时。
    await advanceTimers(3999);
    expect(hasTestID(r, 'startup-error')).toBe(false);
    await advanceTimers(1);
    expect(hasTestID(r, 'startup-error')).toBe(true);
    expect(text(r)).toContain('数据库初始化超时，请重试。');
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Database initialization timed out after 8000ms');
    expect(mockedInit).toHaveBeenCalledTimes(1);
  });
});

describe('启动失败 / 超时 / 重试（E04-REQ-08 / 09 / 10 / 11）', () => {
  it('8 s 超时：7999 ms 仍等待，8000 ms 出「无法打开日记」+「重新尝试」；旧结果被忽略，重试成功就地填内容', async () => {
    const first = createDeferred<void>();
    const second = createDeferred<void>();
    mockedInit.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    setFonts(true, null);
    seedDiaries(4);

    const r = await renderApp();
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(hasTestID(r, 'startup-error')).toBe(false);

    // 未就绪也能切布局：错误 / 重试后这个本地状态应仍在（证明错误层没有重挂导航下的 Home）。
    await act(async () => {
      pressable(r, 'home-layout-toggle').props.onPress();
      await flush();
    });
    expect(getFlatList(r).props.horizontal).toBe(true);

    await advanceTimers(7999);
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(hasTestID(r, 'home-skeleton')).toBe(true);

    await advanceTimers(1);
    expect(hasTestID(r, 'startup-error')).toBe(true);
    expect(text(r)).toContain('无法打开日记');
    expect(text(r)).toContain('重新尝试');
    expect(text(r)).toContain('数据库初始化超时，请重试。');
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Database initialization timed out after 8000ms');
    // 错误层盖在仍然挂载的导航壳 / 骨架上（不是替换整棵树）。
    expect(hasTestID(r, 'navigation-container')).toBe(true);
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(runAfterInteractionsSpy).not.toHaveBeenCalled();
    expect(idleTasks).toHaveLength(0);

    // 超时后才 resolve 的旧 attempt：必须被丢弃，不能把错误层撤掉或触发查询。
    await act(async () => {
      first.resolve();
      await flush();
    });
    expect(hasTestID(r, 'startup-error')).toBe(true);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(mockedInit).toHaveBeenCalledTimes(1);

    // 点「重新尝试」：新 attempt，错误层撤下、回到骨架，initDatabase 再调一次。
    await act(async () => {
      pressable(r, 'startup-retry').props.onPress();
      await flush();
    });
    expect(mockedInit).toHaveBeenCalledTimes(2);
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(hasTestID(r, 'home-skeleton')).toBe(true);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();

    // 重试成功：首页内容就地出现，导航壳未重挂，E03 空闲维护排期一次。
    await act(async () => {
      second.resolve();
      await flush();
    });
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(listIds(r)).toHaveLength(4);
    expect(text(r)).toContain('日记 0');
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(mockMounts.navigation).toBe(1);
    // Home 的本地布局状态跨错误 / 重试保留（未被重挂），仍停在轮播。
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(idleTasks).toHaveLength(1);
    expect(runAfterInteractionsSpy).not.toHaveBeenCalled();

    await fireIdle();
    expect(mockedRunMaintenance).toHaveBeenCalledTimes(1);

    // 重试成功已清定时器：再等 8 s 不会再次超时，也没有新增错误日志。
    await advanceTimers(8000);
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(mockedInit).toHaveBeenCalledTimes(2);
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it('init reject：错误层 + 重试；清掉超时定时器（推进 8s 不会变超时文案）；重试成功后内容出现、壳不重挂', async () => {
    const first = createDeferred<void>();
    const second = createDeferred<void>();
    mockedInit.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    setFonts(true, null);
    seedDiaries(3);
    const failure = new Error('mock init failure');

    const r = await renderApp();
    await act(async () => {
      first.reject(failure);
      await flush();
    });

    expect(hasTestID(r, 'startup-error')).toBe(true);
    expect(text(r)).toContain('无法打开日记');
    expect(text(r)).toContain('重新尝试');
    expect(text(r)).toContain('数据库初始化失败，请重试。');
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to initialize database:', failure);
    expect(mockedInit).toHaveBeenCalledTimes(1);

    // 失败已清定时器：推进 8 s 不应冒出超时错误或额外日志。
    consoleErrorSpy.mockClear();
    await advanceTimers(8000);
    expect(text(r)).toContain('数据库初始化失败，请重试。');
    expect(text(r)).not.toContain('数据库初始化超时');
    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(mockedInit).toHaveBeenCalledTimes(1);

    await act(async () => {
      pressable(r, 'startup-retry').props.onPress();
      await flush();
    });
    expect(mockedInit).toHaveBeenCalledTimes(2);
    expect(hasTestID(r, 'startup-error')).toBe(false);

    await act(async () => {
      second.resolve();
      await flush();
    });
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(listIds(r)).toHaveLength(3);
    expect(text(r)).toContain('日记 0');
    expect(mockMounts.navigation).toBe(1);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

describe('字体失败与非阻塞回退（E04-REQ-06 / 12）', () => {
  it('useFonts 报错：内容照常显示（系统字体），只记日志，不超时、不出启动错误层', async () => {
    const fontError = new Error('mock font load failure');
    setFonts(false, fontError);
    seedDiaries(3);

    const r = await renderApp();

    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(hasTestID(r, 'home-skeleton')).toBe(false);
    expect(listIds(r)).toHaveLength(3);
    expect(text(r)).toContain('日记 0');
    expect(titleFontFamily(r)).toBeUndefined();
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to load custom fonts, falling back to system fonts:',
      fontError,
    );
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);

    // 字体失败不计时、不重试：超过 8 s 仍显示内容，无错误层。
    await advanceTimers(8000);
    expect(hasTestID(r, 'startup-error')).toBe(false);
    expect(text(r)).toContain('日记 0');
    expect(mockedInit).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Web 行为不变（E04-REQ-13）', () => {
  it('Platform.OS === web：只显示「Web 版本暂不可用」，不调 initDatabase、不挂导航壳 / 骨架、不排期维护', async () => {
    const platform = Platform as unknown as { OS: string };
    const originalOS = platform.OS;
    platform.OS = 'web';
    try {
      setFonts(false, null);
      const r = await renderApp();

      expect(text(r)).toContain('Web 版本暂不可用');
      expect(hasTestID(r, 'navigation-container')).toBe(false);
      expect(hasTestID(r, 'home-skeleton')).toBe(false);
      expect(hasTestID(r, 'home-title')).toBe(false);
      expect(mockedInit).not.toHaveBeenCalled();
      expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
      expect(runAfterInteractionsSpy).not.toHaveBeenCalled();
      expect(idleTasks).toHaveLength(0);

      await advanceTimers(8000);
      expect(hasTestID(r, 'startup-error')).toBe(false);
      expect(text(r)).toContain('Web 版本暂不可用');
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      platform.OS = originalOS;
    }
  });
});

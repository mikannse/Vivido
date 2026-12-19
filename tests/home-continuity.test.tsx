/**
 * E02.1 回到首页不跳顶：列表和位置还在，只有变了才刷新。
 *
 * 覆盖 E02-REQ-01..08 与 OKR-2 的首页查询计数：
 * 无变化 focus / 切布局 0 查询；数据版本变了才重载已加载页并恢复滚动位置。
 * 渲染真实 HomeScreen（真实 usePreference / FlatList），mock 导航、数据库、
 * 偏好存储与重型卡片；用 deferred promise 观察进行中的状态。
 */
import { act } from 'react';
import { FlatList } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry } from '../src/types';
import { HomeScreen } from '../src/screens/HomeScreen';
import { getDiariesPaginated, getDiaryDataVersion } from '../src/services/database';
import { PREF_KEYS, setPreference } from '../src/services/preferences';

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
  // E07.1：这些 E02.1 测试默认没有「那年今日」匹配（空候选 → 不渲染 section）。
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
// Fake database: a flat list of diaries + a module-level data version.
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
// Deferred helpers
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
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks();
  });
};

// ---------------------------------------------------------------------------
// Deterministic rAF queue: restore-scroll runs one frame after state commits.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Tree helpers
// ---------------------------------------------------------------------------

let renderer: ReactTestRenderer | null = null;
let scrollSpy: jest.SpyInstance;
let consoleErrorSpy: jest.SpyInstance;

const mount = async (): Promise<ReactTestRenderer> => {
  const holder: { current: ReactTestRenderer | null } = { current: null };
  await act(async () => {
    holder.current = create(<HomeScreen />);
  });
  if (!holder.current) throw new Error('HomeScreen was not rendered');
  renderer = holder.current;
  return holder.current;
};

const mountLoaded = async (): Promise<ReactTestRenderer> => {
  const r = await mount();
  await flush();
  return r;
};

const getFlatList = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll((node) => node.type === (FlatList as unknown));
  if (matches.length === 0) throw new Error('FlatList was not rendered');
  return matches[0];
};

const listData = (r: ReactTestRenderer): DiaryEntry[] => getFlatList(r).props.data as DiaryEntry[];

const listIds = (r: ReactTestRenderer): string[] => listData(r).map((diary) => diary.id);

/**
 * 只收集渲染树里的文本子节点。FlatList 的 ScrollView props 里带有
 * refreshControl 元素（含 React fiber 引用），整棵 toJSON 直接 stringify 会循环引用。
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

const text = (r: ReactTestRenderer): string => collectText(r.toJSON());

const hasTestId = (r: ReactTestRenderer, testID: string): boolean =>
  r.root.findAll((node) => node.props?.testID === testID).length > 0;

const refreshingOf = (r: ReactTestRenderer): boolean =>
  Boolean(getFlatList(r).props.refreshControl.props.refreshing);

const refocus = async (r: ReactTestRenderer): Promise<void> => {
  mockFocusState.tick += 1;
  await act(async () => {
    r.update(<HomeScreen />);
    await flushTicks();
  });
  await flush();
};

const settleDeferred = async <T,>(deferred: Deferred<T>, value: T): Promise<void> => {
  await act(async () => {
    deferred.resolve(value);
    await flushTicks();
  });
};

const rejectDeferred = async <T,>(deferred: Deferred<T>, error: Error): Promise<void> => {
  await act(async () => {
    deferred.reject(error);
    await flushTicks();
  });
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

const triggerEndReached = async (r: ReactTestRenderer): Promise<void> => {
  const flatList = getFlatList(r);
  await act(async () => {
    flatList.props.onEndReached();
    await flushTicks();
  });
};

const startRefresh = async (r: ReactTestRenderer): Promise<void> => {
  const { onRefresh } = getFlatList(r).props.refreshControl.props as {
    onRefresh: () => Promise<void> | void;
  };
  await act(async () => {
    void onRefresh();
    await flushTicks();
  });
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
  rafQueue.length = 0;
  installRafQueue();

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
  restoreRaf();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Home 回首页连续性（E02.1）', () => {
  it('首次取第 0 页、触底追加第 1 页；无变化 focus 0 查询 / 0 滚动，40 条与偏移仍在（E02-REQ-01 / 02）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([[20, 0]]);
    expect(listData(r)).toHaveLength(20);
    expect(listData(r)[0].id).toBe('diary-0');

    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(listData(r)).toHaveLength(40);
    expect(listIds(r)).toEqual(Array.from({ length: 40 }, (_, index) => `diary-${index}`));

    await scrollTo(r, 640);
    await setMeasurements(r, 4000, 800);
    expect(scrollSpy).not.toHaveBeenCalled();

    // 离开详情回到首页（无数据变化）：只重新跑 focus effect。
    await refocus(r);

    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(2);
    expect(listData(r)).toHaveLength(40);
    expect(listIds(r)).toEqual(Array.from({ length: 40 }, (_, index) => `diary-${index}`));
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(rafQueue).toHaveLength(0);
    // 离开时仍把时间线滚动位置写回偏好
    expect(mockedSetPreference).toHaveBeenCalledWith(PREF_KEYS.homeScrollY, '640');
    expect(text(r)).toContain('日记 0');
  });

  it('数据版本变了：重载已加载的 0..1 页并整批换新，保留 40 条与滚动偏移（E02-REQ-03 / 04）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();

    await scrollTo(r, 640);
    await setMeasurements(r, 4000, 800);

    // 模拟新建一篇 + 编辑 diary-0（数据版本 +1）。
    allDiaries = [
      makeDiary(100, { title: '新写的日记' }),
      ...allDiaries.map((diary, index) =>
        index === 0 ? { ...diary, title: '改过的标题' } : diary,
      ),
    ];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();

    await refocus(r);

    // 重载此前已加载的两页，而不是只回第 0 页。
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(listData(r)).toHaveLength(40);
    expect(listIds(r)).toEqual([
      'diary-100',
      ...Array.from({ length: 39 }, (_, index) => `diary-${index}`),
    ]);
    expect(text(r)).toContain('新写的日记');
    expect(text(r)).toContain('改过的标题');

    // 状态提交后只排一帧恢复滚动；帧执行前不滚动。
    expect(rafQueue).toHaveLength(1);
    expect(scrollSpy).not.toHaveBeenCalled();
    await flushRaf();
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 640, animated: false });

    // 页号保留：下一次触底取第 2 页（offset 40），不是重复第 1 页。
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 40);
    expect(listData(r)).toHaveLength(46);
    expect(new Set(listIds(r)).size).toBe(46);
  });

  it('重载失败：保留旧列表且不滚动；下次 focus 重试成功后展示新内容并恢复偏移（E02-REQ-03 error）', async () => {
    seedDiaries(25);
    const r = await mountLoaded();
    await scrollTo(r, 300);
    await setMeasurements(r, 3000, 800);

    allDiaries = [{ ...allDiaries[0], title: '编辑后的标题' }, ...allDiaries.slice(1)];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    mockedGetDiariesPaginated.mockRejectedValueOnce(new Error('db down'));

    await refocus(r);

    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load diaries:', expect.any(Error));
    expect(listData(r)).toHaveLength(20);
    expect(text(r)).not.toContain('编辑后的标题');
    expect(rafQueue).toHaveLength(0);
    expect(scrollSpy).not.toHaveBeenCalled();

    // 失败不记录版本 → 无需新的写入，下次 focus 会重试。
    await refocus(r);

    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(2);
    expect(listData(r)).toHaveLength(20);
    expect(text(r)).toContain('编辑后的标题');
    expect(rafQueue).toHaveLength(1);
    await flushRaf();
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 300, animated: false });
  });

  it('重载中途失败不落半截数据：旧 40 条与页号保留，下次 focus 重载全部页（E02-REQ-03 error）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    await scrollTo(r, 500);
    await setMeasurements(r, 4000, 800);

    allDiaries = [{ ...allDiaries[0], title: '半截新标题' }, ...allDiaries.slice(1)];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    mockedGetDiariesPaginated
      .mockImplementationOnce(async (limit, offset) => ({
        diaries: allDiaries.slice(offset, offset + limit),
      }))
      .mockRejectedValueOnce(new Error('page 1 failed'));

    await refocus(r);

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load diaries:', expect.any(Error));
    // 第 0 页已经回来了，但整批没有成功 → 不能把半截数据写进列表。
    expect(listData(r)).toHaveLength(40);
    expect(text(r)).not.toContain('半截新标题');
    expect(rafQueue).toHaveLength(0);
    expect(scrollSpy).not.toHaveBeenCalled();

    await refocus(r);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(4);
    expect(text(r)).toContain('半截新标题');
    expect(listData(r)).toHaveLength(40);
    await flushRaf();
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 500, animated: false });
  });

  it('数据版本变了但重载失败：后续触底不追加新版本的分页（不混快照），重载成功后才可续页', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();

    // 数据变了（新日记插到顶部），但本次重载失败。
    allDiaries = [makeDiary(100, { title: '新版本第 0 页的日记' }), ...allDiaries];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    mockedGetDiariesPaginated.mockRejectedValueOnce(new Error('reload failed'));

    await refocus(r);

    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load diaries:', expect.any(Error));
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(listData(r)).toHaveLength(40);

    // 版本与列表基线不一致：触底不能把新版本 offset 40 的分页接到旧 40 条后面。
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(listData(r)).toHaveLength(40);
    expect(listData(r)[0].id).toBe('diary-0');

    // 下一次 focus 重载成功后，才恢复正常续页。
    await refocus(r);
    expect(mockedGetDiariesPaginated.mock.calls.slice(1)).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(listData(r)).toHaveLength(40);
    expect(listData(r)[0].id).toBe('diary-100');

    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 40);
    expect(listData(r)).toHaveLength(46);
    expect(new Set(listIds(r)).size).toBe(46);
  });

  it('数据版本变了但下拉刷新失败：后续触底同样不追加；刷新重试成功后才可续页', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();

    allDiaries = [makeDiary(100, { title: '新版本标题' }), ...allDiaries];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    mockedGetDiariesPaginated.mockRejectedValueOnce(new Error('refresh failed'));

    await startRefresh(r);
    await flush();

    expect(refreshingOf(r)).toBe(false);
    expect(listData(r)).toHaveLength(40);

    // 数据版本已变但基线未更新 → 触底 0 查询（避免把新版本的分页接在旧列表后）。
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(listData(r)).toHaveLength(40);

    // 重试下拉刷新成功：列表换新并重置分页，之后才能续页。
    await startRefresh(r);
    await flush();
    expect(listData(r)).toHaveLength(20);
    expect(listData(r)[0].id).toBe('diary-100');

    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 20);
    expect(listData(r)).toHaveLength(40);
  });

  it('数据变短：重载遇到短页就停，hasMore=false，滚动偏移被夹到内容范围内（E02-REQ-04 clamp）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    await scrollTo(r, 900);
    await setMeasurements(r, 4000, 800);

    allDiaries = allDiaries.slice(0, 25);
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();

    await refocus(r);

    // 第 0 页满 20 → 继续取第 1 页；第 1 页只有 5 条 → 停，不再请求第 2 页。
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(listData(r)).toHaveLength(25);
    expect(rafQueue).toHaveLength(1);

    // 新内容尺寸先于 rAF 到达：onContentSizeChange 直接按新尺寸夹取（300 高 / 800 视口 → 0）。
    await setMeasurements(r, 300, 800);
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 0, animated: false });
    await flushRaf();
    // pending 已被新尺寸消费 → rAF 不再重复滚动。
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 0, animated: false });

    // hasMore=false：再触底也不查询。
    const callsBefore = mockedGetDiariesPaginated.mock.calls.length;
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(callsBefore);
  });

  it('rAF 先以旧尺寸兜底、新内容尺寸随后才到：修正为夹取后的偏移（滚动恢复时序）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    await scrollTo(r, 900);
    await setMeasurements(r, 4000, 800); // 旧内容尺寸

    allDiaries = allDiaries.slice(0, 25);
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    await refocus(r);

    expect(listData(r)).toHaveLength(25);
    expect(rafQueue).toHaveLength(1);

    // 帧先到：这时只拿得到旧内容高度 4000 → 先按旧上限兜底恢复 900。
    await flushRaf();
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenLastCalledWith({ offset: 900, animated: false });

    // 新内容的尺寸事件这才到达（300 高 / 800 视口 → 最大偏移 0）：修正夹取。
    await setMeasurements(r, 300, 800);
    expect(scrollSpy).toHaveBeenCalledTimes(2);
    expect(scrollSpy).toHaveBeenLastCalledWith({ offset: 0, animated: false });

    // 之后再来的帧 / 相同尺寸事件都不应再滚动。
    await flushRaf();
    await setMeasurements(r, 300, 800);
    expect(scrollSpy).toHaveBeenCalledTimes(2);
  });

  it('下拉刷新即使版本没变也从第 0 页重载并重置分页，refreshing 正常结束（E02-REQ-05）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    await scrollTo(r, 500);
    await setMeasurements(r, 4000, 800);

    // 版本不变：下拉刷新是显式重载，仍必须查询；数据换成 25 条，首条标题变化。
    allDiaries = [makeDiary(200, { title: '下拉后的新标题' }), ...allDiaries.slice(0, 24)];
    mockedGetDiariesPaginated.mockClear();
    const pending = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => pending.promise);

    await startRefresh(r);

    expect(refreshingOf(r)).toBe(true);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 0);
    // 待定期间旧列表还在
    expect(listData(r)).toHaveLength(40);

    await settleDeferred(pending, {
      diaries: allDiaries.slice(0, 20),
    });
    await flush();

    expect(refreshingOf(r)).toBe(false);
    expect(listData(r)).toHaveLength(20);
    expect(listData(r)[0].title).toBe('下拉后的新标题');
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(rafQueue).toHaveLength(0);

    // 分页重置：下一次触底取第 1 页（offset 20），而不是第 2 页（offset 40）。
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 20);
    expect(listData(r)).toHaveLength(25);
    // 第二页只有 5 条 → hasMore=false，再触底不再查询。
    const callsBefore = mockedGetDiariesPaginated.mock.calls.length;
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(callsBefore);
  });

  it('下拉刷新失败：refreshing 结束、旧列表保留、页号不重置（下次触底续取第 2 页）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    mockedGetDiariesPaginated.mockClear();

    const pending = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => pending.promise);
    await startRefresh(r);
    expect(refreshingOf(r)).toBe(true);

    await rejectDeferred(pending, new Error('refresh failed'));
    await flush();

    expect(refreshingOf(r)).toBe(false);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load diaries:', expect.any(Error));
    expect(listData(r)).toHaveLength(40);

    // 页号没有被重置：下次触底仍取第 2 页（offset 40），续上旧列表余下的 5 条。
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 40);
    expect(listData(r)).toHaveLength(45);

    // 再下拉一次（这次成功）仍强制从第 0 页重载并重置分页。
    mockedGetDiariesPaginated.mockClear();
    await startRefresh(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 0);
    expect(listData(r)).toHaveLength(20);
    expect(refreshingOf(r)).toBe(false);
  });

  it('触底加载下一页：进行中重入只发一次请求，成功后顺序追加，短页后 hasMore=false（E02-REQ-06）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();

    const pending = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => pending.promise);

    await act(async () => {
      const flatList = getFlatList(r);
      flatList.props.onEndReached();
      flatList.props.onEndReached();
      await flushTicks();
    });

    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(2);
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 20);
    expect(text(r)).toContain('加载更多...');
    expect(listData(r)).toHaveLength(20);

    await settleDeferred(pending, {
      diaries: allDiaries.slice(20, 40),
    });
    await flush();

    expect(listData(r)).toHaveLength(40);
    expect(listIds(r)).toEqual(Array.from({ length: 40 }, (_, index) => `diary-${index}`));
    expect(text(r)).not.toContain('加载更多...');

    // 第 1 页满 20 → 继续；第 2 页只有 5 条 → hasMore=false。
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 40);
    expect(listData(r)).toHaveLength(45);

    const callsBefore = mockedGetDiariesPaginated.mock.calls.length;
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(callsBefore);
  });

  it('加载下一页失败：不追加、不推进页号，下次触底重试同一页', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    mockedGetDiariesPaginated.mockRejectedValueOnce(new Error('page failed'));

    await triggerEndReached(r);
    await flush();

    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load diaries:', expect.any(Error));
    expect(listData(r)).toHaveLength(20);
    expect(text(r)).not.toContain('加载更多...');

    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
      [20, 20],
    ]);
    expect(listData(r)).toHaveLength(40);
  });

  it('追加按 id 去重：分页数据重叠时不会出现重复条目', async () => {
    seedDiaries(45);
    const r = await mountLoaded();

    // 第 1 页与第 0 页重叠 3 条（模拟分页之间数据插入导致的偏移错位）。
    const overlapping = [...allDiaries.slice(17, 20), ...allDiaries.slice(20, 37)];
    mockedGetDiariesPaginated.mockImplementationOnce(async () => ({
      diaries: overlapping,
    }));

    await triggerEndReached(r);
    await flush();

    expect(listData(r)).toHaveLength(37);
    expect(new Set(listIds(r)).size).toBe(37);
    expect(listIds(r).slice(0, 20)).toEqual(
      Array.from({ length: 20 }, (_, index) => `diary-${index}`),
    );
  });

  it('首次加载尚未完成时触底不会跳过第 0 页直接取第 1 页', async () => {
    seedDiaries(45);
    const first = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => first.promise);

    const r = await mount();
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);

    await triggerEndReached(r);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);

    await settleDeferred(first, {
      diaries: allDiaries.slice(0, 20),
    });
    await flush();
    expect(listData(r)).toHaveLength(20);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
  });

  it('首次加载失败：列表保持为空且触底不跳页，下次 focus 重试第 0 页', async () => {
    seedDiaries(25);
    mockedGetDiariesPaginated.mockRejectedValueOnce(new Error('init failed'));

    const r = await mountLoaded();
    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load diaries:', expect.any(Error));
    expect(listData(r)).toHaveLength(0);

    await triggerEndReached(r);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);

    await refocus(r);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(2);
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 0);
    expect(listData(r)).toHaveLength(20);
    expect(text(r)).toContain('日记 0');
  });

  it('旧的请求晚到不会覆盖较新的刷新结果，也不会留下错误的 loading 状态（请求序号守卫）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();

    // 触底的第 1 页请求挂起。
    const slowPage = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => slowPage.promise);
    await act(async () => {
      getFlatList(r).props.onEndReached();
      await flushTicks();
    });
    expect(text(r)).toContain('加载更多...');

    // 下拉刷新先启动、先返回：列表重置为新数据的第 0 页。
    allDiaries = [makeDiary(300, { title: '刷新后先到的新标题' }), ...allDiaries.slice(0, 24)];
    const freshRefresh = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => freshRefresh.promise);
    await startRefresh(r);
    await settleDeferred(freshRefresh, {
      diaries: allDiaries.slice(0, 20),
    });
    await flush();

    expect(listData(r)).toHaveLength(20);
    expect(listData(r)[0].title).toBe('刷新后先到的新标题');
    expect(refreshingOf(r)).toBe(false);

    // 慢的第 1 页（旧快照）最后才到：丢弃，不能把 20 条新列表追加成旧的 40 条。
    await settleDeferred(slowPage, {
      diaries: Array.from({ length: 20 }, (_, index) => makeDiary(index + 20)),
    });
    await flush();

    expect(listData(r)).toHaveLength(20);
    expect(listData(r)[0].title).toBe('刷新后先到的新标题');
    expect(listIds(r)).not.toContain('diary-20');
    expect(text(r)).not.toContain('加载更多...');
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    // loadingMore 释放后，接着触底仍能正常取新列表的第 1 页（offset 20）。
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 20);
    expect(listData(r)).toHaveLength(25);
  });

  it('下拉刷新取代进行中的 loadMore：立即关掉 spinner、刷新后可马上续页，旧响应晚到也不清新 append 的 spinner', async () => {
    seedDiaries(45);
    const r = await mountLoaded();

    // 挂起第 1 页 loadMore → 现有 footer spinner。
    const slowPage = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => slowPage.promise);
    await act(async () => {
      getFlatList(r).props.onEndReached();
      await flushTicks();
    });
    expect(text(r)).toContain('加载更多...');

    // 刷新先返回：新列表 25 条。
    allDiaries = [makeDiary(300, { title: '刷新先到的新标题' }), ...allDiaries.slice(0, 24)];
    const freshRefresh = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => freshRefresh.promise);
    await startRefresh(r);

    // 刷新一开始（还 pending）spinner 就应关闭，不必等旧 loadMore settle。
    expect(refreshingOf(r)).toBe(true);
    expect(text(r)).not.toContain('加载更多...');

    await settleDeferred(freshRefresh, {
      diaries: allDiaries.slice(0, 20),
    });
    await flush();

    expect(listData(r)).toHaveLength(20);
    expect(listData(r)[0].title).toBe('刷新先到的新标题');
    expect(refreshingOf(r)).toBe(false);

    // 旧 loadMore 仍挂着，但刷新后可以立刻取新列表的第 1 页（offset 20）。
    const newPage = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => newPage.promise);
    await act(async () => {
      getFlatList(r).props.onEndReached();
      await flushTicks();
    });
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 20);
    expect(text(r)).toContain('加载更多...');

    // 旧的第 1 页（旧快照）此刻才回来：不能清掉新 append 的 spinner / 重入守卫。
    await settleDeferred(slowPage, {
      diaries: Array.from({ length: 20 }, (_, index) => makeDiary(index + 20)),
    });
    await flush();
    expect(text(r)).toContain('加载更多...');
    expect(listData(r)).toHaveLength(20);

    // spinner 仍在 → 重入守卫仍生效：再触底不重复请求。
    const callsWhileNewPagePending = mockedGetDiariesPaginated.mock.calls.length;
    await triggerEndReached(r);
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(callsWhileNewPagePending);

    await settleDeferred(newPage, {
      diaries: allDiaries.slice(20, 25),
    });
    await flush();
    expect(listData(r)).toHaveLength(25);
    expect(new Set(listIds(r)).size).toBe(25);
    expect(text(r)).not.toContain('加载更多...');
  });

  it('数据变更重载取代进行中的 loadMore：spinner 立即关闭，重载后可继续续页、旧响应不被追加', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await scrollTo(r, 640);
    await setMeasurements(r, 4000, 800);

    const slowPage = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => slowPage.promise);
    await act(async () => {
      getFlatList(r).props.onEndReached();
      await flushTicks();
    });
    expect(text(r)).toContain('加载更多...');

    allDiaries = [makeDiary(300, { title: '重载后的新标题' }), ...allDiaries.slice(0, 24)];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    const reloadPage0 = createDeferred<{ diaries: DiaryEntry[] }>();
    mockedGetDiariesPaginated.mockImplementationOnce(() => reloadPage0.promise);

    await refocus(r);

    // 重载 pending 期间 spinner 就已关闭，旧 20 条仍显示。
    expect(text(r)).not.toContain('加载更多...');
    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 0);
    expect(listData(r)).toHaveLength(20);

    await settleDeferred(reloadPage0, {
      diaries: allDiaries.slice(0, 20),
    });
    await flush();
    expect(listData(r)).toHaveLength(20);
    expect(text(r)).toContain('重载后的新标题');
    expect(rafQueue).toHaveLength(1);

    // 恢复帧（时间线偏移仍保留）执行后，可马上续页（第 1 页 offset 20）。
    await flushRaf();
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 640, animated: false });
    await triggerEndReached(r);
    await flush();
    expect(mockedGetDiariesPaginated).toHaveBeenLastCalledWith(20, 20);
    expect(listData(r)).toHaveLength(25);

    // 旧 loadMore 最后才回来：不追加旧快照，也不影响当前状态。
    await settleDeferred(slowPage, {
      diaries: Array.from({ length: 20 }, (_, index) => makeDiary(index + 20)),
    });
    await flush();
    expect(listData(r)).toHaveLength(25);
    expect(new Set(listIds(r)).size).toBe(25);
    expect(text(r)).not.toContain('加载更多...');
  });

  it('切换时间线 ↔ 轮播：0 查询、40 条保留、不调用 scrollToOffset（E02-REQ-07 / 08）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    await scrollTo(r, 640);
    await setMeasurements(r, 4000, 800);
    mockedGetDiariesPaginated.mockClear();
    mockedSetPreference.mockClear();

    await toggleLayout(r);

    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(listData(r)).toHaveLength(40);
    expect(mockedSetPreference).toHaveBeenCalledWith(PREF_KEYS.homeLayout, 'carousel');
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(rafQueue).toHaveLength(0);
    expect(text(r)).toContain('日记 0');
    expect(hasTestId(r, 'carousel-card-diary-0')).toBe(true);
    expect(hasTestId(r, 'timeline-card-diary-0')).toBe(false);

    await toggleLayout(r);

    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(getFlatList(r).props.horizontal).toBeFalsy();
    expect(listData(r)).toHaveLength(40);
    expect(mockedSetPreference).toHaveBeenLastCalledWith(PREF_KEYS.homeLayout, 'timeline');
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(hasTestId(r, 'timeline-card-diary-0')).toBe(true);
    expect(hasTestId(r, 'carousel-card-diary-0')).toBe(false);

    // 切完布局后无变化 focus 仍是 0 查询、0 滚动。
    await refocus(r);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(listData(r)).toHaveLength(40);
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it('数据版本已变时切布局不会重跑 focus 同步：切布局 0 查询，下一次 focus 才重载（E02-REQ-07 / 03）', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    await scrollTo(r, 640);
    await setMeasurements(r, 4000, 800);

    allDiaries = [{ ...allDiaries[0], title: '切布局期间改的标题' }, ...allDiaries.slice(1)];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();

    // 数据版本已变：若 focus 回调依赖 layout，切布局会重跑 effect 并立刻查询。
    await toggleLayout(r);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(listData(r)).toHaveLength(40);
    expect(text(r)).toContain('日记 0');
    expect(text(r)).not.toContain('切布局期间改的标题');

    await toggleLayout(r);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(listData(r)).toHaveLength(40);
    expect(text(r)).not.toContain('切布局期间改的标题');

    // 切回时间线后的下一次 focus 才因版本差异重载（保留已加载 2 页与偏移）。
    await refocus(r);
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(listData(r)).toHaveLength(40);
    expect(text(r)).toContain('切布局期间改的标题');
    expect(rafQueue).toHaveLength(1);
    await flushRaf();
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 640, animated: false });
  });

  it('数据变更重载待恢复滚动时切布局：作废待恢复偏移，不在新布局误滚', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    await scrollTo(r, 900);
    await setMeasurements(r, 4000, 800);

    allDiaries = [{ ...allDiaries[0], title: '改过的标题' }, ...allDiaries.slice(1)];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    await refocus(r);

    expect(listData(r)).toHaveLength(40);
    expect(rafQueue).toHaveLength(1);
    mockedGetDiariesPaginated.mockClear();

    // 恢复帧执行前切到轮播：待恢复偏移作废 → 帧触发时不调用 scrollToOffset。
    await toggleLayout(r);
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(getFlatList(r).props.horizontal).toBe(true);
    await flushRaf();
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(text(r)).toContain('改过的标题');
  });

  it('轮播布局下数据版本变了也重载已加载页，但不会误用时间线的滚动偏移', async () => {
    seedDiaries(45);
    const r = await mountLoaded();
    await triggerEndReached(r);
    await flush();
    await scrollTo(r, 640);
    await setMeasurements(r, 4000, 800);
    await toggleLayout(r);
    expect(getFlatList(r).props.horizontal).toBe(true);
    mockedGetDiariesPaginated.mockClear();

    allDiaries = [{ ...allDiaries[0], title: '轮播下改的标题' }, ...allDiaries.slice(1)];
    dataVersion += 1;
    await refocus(r);

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(listData(r)).toHaveLength(40);
    expect(getFlatList(r).props.horizontal).toBe(true);
    expect(text(r)).toContain('轮播下改的标题');
    // 轮播没有时间线的绝对偏移；不调用 scrollToOffset，也不排队恢复帧。
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(rafQueue).toHaveLength(0);
  });

  it('首次加载沿用既有 homeScrollY：第 0 页成功后的单帧恢复持久化滚动位置', async () => {
    seedDiaries(45);
    mockPreferences.homeScrollY = '640';

    const r = await mountLoaded();

    expect(mockedGetDiariesPaginated).toHaveBeenCalledTimes(1);
    expect(listData(r)).toHaveLength(20);
    expect(rafQueue).toHaveLength(1);
    expect(scrollSpy).not.toHaveBeenCalled();

    await flushRaf();
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ offset: 640, animated: false });
  });
});

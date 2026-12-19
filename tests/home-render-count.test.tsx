/**
 * E02.1 OKR-2 渲染计数：无变化 focus / 切布局 / 数据变更重载时的 HomeScreen 提交次数。
 *
 * 与 home-continuity.test.tsx 的 tick 式 focus mock 不同，这里用「聚焦回调注册表」：
 * 挂载与回调身份变化时才执行 focus callback，外部 focus 事件只调用已注册回调、
 * 不强制 re-render（与 React Navigation 的 focus 事件行为一致），因此可以测量
 * focus / 布局切换 / 数据重载各自真正引起的 commit 数。
 *
 * 计数口径：React.Profiler onRender 对 HomeScreen 子树的调用次数（一次 = 一次 commit），
 * 不是单个组件函数的调用次数。场景开始前先等初始加载 / 已加载 2 页（40 条）并滚到
 * 640，再清零计数器；query 计数取自 getDiariesPaginated 的 mock 调用。
 */
import { Profiler, act } from 'react';
import { FlatList } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry } from '../src/types';
import { HomeScreen } from '../src/screens/HomeScreen';
import { getDiariesPaginated, getDiaryDataVersion } from '../src/services/database';

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockFocus = { callbacks: new Set<() => void | (() => void)>() };
const mockPreferences = { homeLayout: 'timeline', homeScrollY: '0' };

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useNavigation: () => mockNavigation,
    useFocusEffect: (callback: () => void | (() => void)) => {
      actualReact.useEffect(() => {
        mockFocus.callbacks.add(callback);
        const cleanup = callback();
        return () => {
          mockFocus.callbacks.delete(callback);
          if (typeof cleanup === 'function') cleanup();
        };
      }, [callback]);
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
    return actualReact.createElement(Text, null, diary.title);
  }
  return { TimelineCard: MockTimelineCard };
});

jest.mock('../src/components/CarouselCard', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockCarouselCard({ diary }: { diary: { id: string; title: string } }) {
    return actualReact.createElement(Text, null, diary.title);
  }
  return { CarouselCard: MockCarouselCard };
});

jest.mock('../src/services/database', () => ({
  getDiariesPaginated: jest.fn(),
  getDiaryDataVersion: jest.fn(),
  // E07.1：默认空候选；匹配结果不变时 hook 不 setState，因此不会增加 Home 的 commit。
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

const mockedGetDiariesPaginated = jest.mocked(getDiariesPaginated);
const mockedGetDiaryDataVersion = jest.mocked(getDiaryDataVersion);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks();
  });
};

// Deterministic rAF queue: scroll restore is scheduled per frame.
type RafCallback = (time: number) => void;
type RafHost = { requestAnimationFrame?: (callback: RafCallback) => number };
const rafHost = globalThis as unknown as RafHost;
const rafQueue: RafCallback[] = [];
let originalRaf: ((callback: RafCallback) => number) | undefined;

const flushRaf = async (): Promise<void> => {
  await act(async () => {
    const callbacks = rafQueue.splice(0);
    for (const callback of callbacks) callback(0);
    await flushTicks();
  });
};

let commitCount = 0;

const mountComponent = async (): Promise<ReactTestRenderer> => {
  let r: ReactTestRenderer | null = null;
  await act(async () => {
    r = create(
      <Profiler
        id="home"
        onRender={() => {
          commitCount += 1;
        }}
      >
        <HomeScreen />
      </Profiler>,
    );
  });
  if (!r) throw new Error('HomeScreen was not rendered');
  await flush();
  return r;
};

const unmountComponent = async (r: ReactTestRenderer): Promise<void> => {
  await act(async () => {
    r.unmount();
  });
};

const getFlatList = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll((node) => node.type === (FlatList as unknown));
  if (matches.length === 0) throw new Error('FlatList not rendered');
  return matches[0];
};

const listRows = (r: ReactTestRenderer): number => (getFlatList(r).props.data as unknown[]).length;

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

const toggleLayout = async (r: ReactTestRenderer): Promise<void> => {
  const matches = r.root.findAll(
    (node) =>
      node.props?.accessibilityLabel === '切换浏览布局' &&
      typeof node.props?.onPress === 'function',
  );
  const composite = matches.find((node) => typeof node.type !== 'string');
  if (!composite) throw new Error('no layout toggle pressable');
  await act(async () => {
    composite.props.onPress();
    await flushTicks();
  });
  await flush();
  await flushRaf();
};

const triggerFocus = async (): Promise<void> => {
  await act(async () => {
    for (const callback of [...mockFocus.callbacks]) callback();
    await flushTicks();
  });
  await flush();
  await flushRaf();
};

/** Mount + load 2 pages (40 rows) + scroll to 640; returns the renderer and total commits. */
const setupTwoPages = async (): Promise<{ r: ReactTestRenderer; setupCommits: number }> => {
  seedDiaries(45);
  const r = await mountComponent();
  await triggerEndReached(r);
  await scrollTo(r, 640);
  return { r, setupCommits: commitCount };
};

let consoleErrorSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  // VirtualizedList schedules a 50 ms setTimeout to batch cell updates; with real timers it
  // can fire inside the measured window (more likely under full-suite load) and add a commit.
  // Fake timers keep the window deterministic; our rAF queue covers scroll restore separately.
  jest.useFakeTimers();
  allDiaries = [];
  dataVersion = 0;
  commitCount = 0;
  rafQueue.length = 0;
  mockFocus.callbacks.clear();
  mockPreferences.homeLayout = 'timeline';
  mockPreferences.homeScrollY = '0';

  mockedGetDiariesPaginated.mockReset();
  mockedGetDiariesPaginated.mockImplementation(defaultGetDiariesPaginated);
  mockedGetDiaryDataVersion.mockReset();
  mockedGetDiaryDataVersion.mockImplementation(() => dataVersion);

  originalRaf = rafHost.requestAnimationFrame;
  rafHost.requestAnimationFrame = (callback: RafCallback) => {
    rafQueue.push(callback);
    return rafQueue.length;
  };
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  rafHost.requestAnimationFrame = originalRaf;
  consoleErrorSpy.mockRestore();
  jest.useRealTimers();
});

describe('Home 重渲染计数（E02.1 / OKR-2）', () => {
  it('无变化 focus：0 查询、0 次 Home 子树 commit，40 条仍在', async () => {
    const { r, setupCommits } = await setupTwoPages();
    expect(setupCommits).toBeGreaterThan(0);

    mockedGetDiariesPaginated.mockClear();
    commitCount = 0;
    await triggerFocus();

    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(commitCount).toBe(0);
    expect(listRows(r)).toBe(40);
    await unmountComponent(r);
  });

  it('切布局仅 1 次 commit（setLayout 本身）、0 查询；数据已变时切布局不重载，下一次 focus 才 1 次 commit 重载', async () => {
    const { r } = await setupTwoPages();
    mockedGetDiariesPaginated.mockClear();

    commitCount = 0;
    await toggleLayout(r); // timeline → carousel
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(commitCount).toBe(1);
    expect(listRows(r)).toBe(40);

    // 数据版本已变，但布局切换不应触发 focus 同步（否则这里会多出查询与数据 commit）。
    allDiaries = [makeDiary(300, { title: '新标题' }), ...allDiaries];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    commitCount = 0;
    await toggleLayout(r); // carousel → timeline
    expect(mockedGetDiariesPaginated).not.toHaveBeenCalled();
    expect(commitCount).toBe(1);
    expect(listRows(r)).toBe(40);

    // 下一次 focus 才因版本差异重载（保留 2 页）。
    commitCount = 0;
    await triggerFocus();
    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(commitCount).toBe(1);
    expect(listRows(r)).toBe(40);
    await unmountComponent(r);
  });

  it('数据变更 focus：2 次查询、1 次 commit，40 条保留', async () => {
    const { r } = await setupTwoPages();
    allDiaries = [makeDiary(300, { title: '新标题' }), ...allDiaries];
    dataVersion += 1;
    mockedGetDiariesPaginated.mockClear();
    commitCount = 0;

    await triggerFocus();

    expect(mockedGetDiariesPaginated.mock.calls).toEqual([
      [20, 0],
      [20, 20],
    ]);
    expect(commitCount).toBe(1);
    expect(listRows(r)).toBe(40);
    await unmountComponent(r);
  });
});

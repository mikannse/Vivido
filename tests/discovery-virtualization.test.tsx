/**
 * E05.1 回顾岛长列表按需渲染：滚到哪画到哪。
 *
 * 真实 DiscoveryScreen + 真实 useDiscovery（mock 数据库 / 导航 / 焦点 / 安全区）：
 * - E05-REQ-01：100 条结果首帧渲染 initialNumToRender=10 行；驱动真实布局 / 内容尺寸 / 定时器
 *   路径后窗口收敛到 19 行（最多 20，≤20；baseline 100/100），窗口参数合适
 * - E05-REQ-02：模拟布局 / 内容尺寸 / 滚动，逐步挂载，最终 100 条全部出现、无缺无重、无分页；
 *   每个滚动位置都检查挂载实例 / 标题没有重复 id
 * - E05-REQ-03：搜索栏在 FlatList 之外（固定）；筛选 / 月份 / 标签 / 词云 / “日记”标题是列表 header，
 *   按原顺序在行之前，且仍可操作
 * - E05-REQ-04：等价的新对象（字段值不变）筛选变化 → 未变化行 0 重渲；真正变化的行才重渲
 *   （“打开搜索 → 0 重渲”不能证明行 memo：VirtualizedListCellRenderer 自身的 PureComponent
 *   在数据没变时就不会调 renderItem，因此没有把它当作 memo 证据。）
 * - E05-REQ-05：EmptyDiscovery general / filter 仍显示，header 仍在
 * - 错误重试、RefreshControl、滚到中段后从详情返回（refocus）滚动窗口 / 结果不闪清、行仍可点
 *
 * 行级渲染计数说明：本文件 mock DiscoveryRow 模块，包一层计数组件，但复用真实导出的行组件函数
 * （React.memo 的 .type）与真实比较器（React.memo 的 .compare）；比较器另有直接单测，
 * 并断言真实导出的 DiscoveryRow 的 compare 就是这个比较器。这样避免只测到“另一个 memo 包装”。
 */
import { act } from 'react';
import { FlatList, ScrollView } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry, Tag } from '../src/types';
import type { WordCount } from '../src/utils/wordcloud';
import { DiscoveryScreen } from '../src/screens/DiscoveryScreen';
import * as DiscoveryRowModule from '../src/components/DiscoveryRow';
import { FilterChips } from '../src/components/FilterChips';
import { TagChip } from '../src/components/TagChip';
import { WordCloud } from '../src/components/WordCloud';
import { EmptyDiscovery } from '../src/components/EmptyDiscovery';
import { resetDiscoveryWordFrequencyCache } from '../src/hooks/useDiscovery';
import {
  getAllTags,
  getDiaryDataVersion,
  getWordFrequency,
  searchDiaries,
} from '../src/services/database';

jest.mock('../src/components/DiscoveryRow', () => {
  const actualReact: typeof import('react') = jest.requireActual('react');
  const actual: any = jest.requireActual('../src/components/DiscoveryRow');
  const counts = new Map<string, number>();
  function CountingRow(props: any) {
    counts.set(props.diary.id, (counts.get(props.diary.id) ?? 0) + 1);
    return actualReact.createElement(actual.DiscoveryRow.type, props);
  }
  return {
    ...actual,
    // 与真实导出同样的 memo 结构：真实行组件函数 + 真实比较器，只多了一次计数。
    DiscoveryRow: actualReact.memo(CountingRow, actual.DiscoveryRow.compare),
    __rowRenderCounts: counts,
  };
});

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockFocusState = { tick: 0 };

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useNavigation: () => mockNavigation,
    // 每次 tick +1 等价于 blur → focus：callback 身份变化或 tick 变化都会让 effect 重跑。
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

jest.mock('../src/services/database', () => ({
  searchDiaries: jest.fn(),
  getAllTags: jest.fn(),
  getWordFrequency: jest.fn(),
  getDiaryDataVersion: jest.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockedSearchDiaries = jest.mocked(searchDiaries);
const mockedGetAllTags = jest.mocked(getAllTags);
const mockedGetWordFrequency = jest.mocked(getWordFrequency);
const mockedGetDiaryDataVersion = jest.mocked(getDiaryDataVersion);

const rowRenderCounts = (
  DiscoveryRowModule as typeof import('../src/components/DiscoveryRow') & {
    __rowRenderCounts: Map<string, number>;
  }
).__rowRenderCounts;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const BASE_TIME = new Date(2026, 11, 19, 10, 0, 0).getTime();
const TAG_TRAVEL: Tag = { id: 'tag-a', name: '旅行', color: '#c47030', createdAt: BASE_TIME };
const TAG_WORK: Tag = { id: 'tag-b', name: '工作', color: '#2f7d6d', createdAt: BASE_TIME };
const TAGS: Tag[] = [TAG_TRAVEL, TAG_WORK];

const makeDiary = (index: number, overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: `diary-${index}`,
  title: `日记标题-${index}`,
  content: `日记正文-${index}`,
  media: [],
  tags: [TAG_TRAVEL],
  createdAt: BASE_TIME - index * 60_000,
  updatedAt: BASE_TIME - index * 60_000,
  ...overrides,
});

const makeDiaries = (count = 100): DiaryEntry[] =>
  Array.from({ length: count }, (_, index) => makeDiary(index));

const ALL_IDS = makeDiaries(100).map((diary) => diary.id);
const numericId = (id: string): number => Number(id.slice('diary-'.length));
const sortIds = (ids: Iterable<string>): string[] =>
  [...ids].sort((a, b) => numericId(a) - numericId(b));

let searchResults: DiaryEntry[] = [];
let tagsResult: Tag[] = [...TAGS];
let wordFreqResult: Map<string, WordCount> = new Map([
  ['晨光', { raw: 4, weighted: 8 }],
  ['灯塔', { raw: 2, weighted: 2 }],
]);
let dataVersion = 0;

// ---------------------------------------------------------------------------
// Async helpers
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

const flushTicks = async (turns = 24): Promise<void> => {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
};

const settleDeferred = async <T,>(deferred: Deferred<T>, value: T): Promise<void> => {
  await act(async () => {
    deferred.resolve(value);
    await flushTicks(32);
  });
};

// ---------------------------------------------------------------------------
// Tree helpers
// ---------------------------------------------------------------------------

const collectStrings = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(collectStrings);
  if (node && typeof node === 'object' && 'children' in node) {
    return collectStrings((node as { children?: unknown }).children);
  }
  return [];
};

const strings = (r: ReactTestRenderer): string[] => collectStrings(r.toJSON());
const text = (r: ReactTestRenderer): string => strings(r).join(' ');
const hasText = (r: ReactTestRenderer, value: string): boolean =>
  strings(r).some((part) => part.includes(value));

const findOneByType = (r: ReactTestRenderer, type: unknown): ReactTestInstance | undefined =>
  r.root.findAll((node) => node.type === type)[0];

const instanceText = (node: ReactTestInstance | string): string => {
  if (typeof node === 'string') return node;
  return node.children.map(instanceText).join(' ');
};

const ROW_PREFIX = 'discovery-row-';

/** 已挂载行的唯一 id（testID 在 TouchableOpacity 与宿主 View 上各出现一次，按 id 去重）。 */
const rowIds = (r: ReactTestRenderer): string[] => {
  const ids = new Set<string>();
  for (const node of r.root.findAll((n) => typeof n.props?.testID === 'string')) {
    const testID = node.props.testID as string;
    if (testID.startsWith(ROW_PREFIX)) ids.add(testID.slice(ROW_PREFIX.length));
  }
  return [...ids];
};

/**
 * 当前挂载的 DiscoveryRow 组件实例 id（**不去重**）。用于在滚动过程中发现“同一 id 被挂载两次”
 * 这类重复；rowIds() 走 Set，只能回答“有哪些”，回答不了“有没有重复”。
 */
const mountedRowInstanceIds = (r: ReactTestRenderer): string[] =>
  r.root
    .findAll((node) => node.type === DiscoveryRowModule.DiscoveryRow)
    .map((node) => (node.props.diary as DiaryEntry).id);

/** 当前 JSON 里渲染出的行标题（按出现顺序；一行一个）。 */
const rowTitles = (r: ReactTestRenderer): string[] =>
  strings(r).filter((part) => /^日记标题-\d+$/.test(part));

const getFlatList = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll((node) => node.type === (FlatList as unknown));
  if (matches.length === 0) throw new Error('FlatList not rendered');
  return matches[0];
};

/** FlatList 内部真正接收 onLayout/onScroll 的纵向 ScrollView（header 里另有横向 ScrollView）。 */
const getListScroll = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll(
    (node) =>
      node.type === (ScrollView as unknown) &&
      typeof node.props?.onScroll === 'function' &&
      typeof node.props?.onLayout === 'function' &&
      node.props.horizontal !== true,
  );
  if (matches.length === 0) throw new Error('list ScrollView not found');
  return matches[0];
};

const findSearchInput = (r: ReactTestRenderer): ReactTestInstance | undefined =>
  r.root.findAll(
    (node) =>
      node.props?.placeholder === '搜索日记...' && typeof node.props?.onChangeText === 'function',
  )[0];

const pressByText = async (r: ReactTestRenderer, label: string): Promise<void> => {
  const candidates = r.root.findAll(
    (node) =>
      typeof node.props?.onPress === 'function' &&
      instanceText(node).replace(/\s+/g, ' ').trim() === label,
  );
  if (candidates.length === 0) throw new Error(`No pressable matched: ${label}`);
  // 最内层节点才是直接绑定 onPress 的按钮。
  const target = candidates[candidates.length - 1];
  await act(async () => {
    target.props.onPress();
    await flushTicks();
  });
};

const pressRow = async (r: ReactTestRenderer, id: string): Promise<void> => {
  const row = r.root
    .findAll(
      (node) =>
        node.props?.testID === `${ROW_PREFIX}${id}` && typeof node.props?.onPress === 'function',
    )
    .pop();
  if (!row) throw new Error(`row ${id} is not pressable`);
  await act(async () => {
    row.props.onPress();
    await flushTicks(8);
  });
};

const setTimeFilter = async (
  r: ReactTestRenderer,
  filter: 'all' | 'week' | 'month',
): Promise<void> => {
  const chips = findOneByType(r, FilterChips);
  if (!chips) throw new Error('FilterChips not rendered');
  await act(async () => {
    chips.props.onSelect(filter);
    await flushTicks(24);
  });
};

const toggleTag = async (r: ReactTestRenderer, tagId: string): Promise<void> => {
  const chip = r.root
    .findAll((node) => node.type === (TagChip as unknown))
    .find((node) => node.props.tag.id === tagId);
  if (!chip) throw new Error(`TagChip ${tagId} not found`);
  await act(async () => {
    chip.props.onPress();
    await flushTicks(24);
  });
};

const pressWord = async (r: ReactTestRenderer, word: string): Promise<void> => {
  const cloud = findOneByType(r, WordCloud);
  if (!cloud) throw new Error('WordCloud not rendered');
  await act(async () => {
    cloud.props.onWordPress(word);
    await flushTicks();
  });
};

// ---------------------------------------------------------------------------
// VirtualizedList scroll simulation helpers (Jest has no native layout pass)
// ---------------------------------------------------------------------------

const ROW_LAYOUT_HEIGHT = 120;
const ROW_LAYOUT_GAP = 12;
const LIST_VIEWPORT = { width: 390, height: 800 };
const LIST_CONTENT_HEIGHT = 100 * (ROW_LAYOUT_HEIGHT + ROW_LAYOUT_GAP);

/**
 * 一个布局 pass，按真实设备的回调顺序驱动 VirtualizedList：
 * 1) 所有已挂载 cell 的 onLayout（告诉列表每行高度与偏移）；
 * 2) 列表 ScrollView 的 onContentSizeChange（内容总高）与 onLayout（视口 390×800）；
 * 3) 等 VirtualizedList 的 50ms batch timer 触发窗口重算。
 * 单独一个 pass 只会把窗口从 10 推到 20；真实 RN 在新 cell 布局 / 内容尺寸变化后还会继续
 * 触发窗口更新，所以用 settleListLayout() 反复跑到稳定（不是只做一次布局就结束）。
 */
const layoutPass = async (r: ReactTestRenderer): Promise<void> => {
  const ids = sortIds(rowIds(r));
  const cells: { index: number; cell: ReactTestInstance }[] = [];
  for (const id of ids) {
    const rowNode = r.root.findAll((n) => n.props?.testID === `${ROW_PREFIX}${id}`)[0];
    let node = rowNode?.parent ?? null;
    while (node && node.type !== (ScrollView as unknown)) {
      if (typeof node.props?.onLayout === 'function') {
        cells.push({ index: numericId(id), cell: node });
        break;
      }
      node = node.parent;
    }
  }
  if (cells.length !== ids.length) {
    throw new Error(`cell onLayout wrappers not found: ${cells.length}/${ids.length}`);
  }
  await act(async () => {
    cells.forEach(({ index, cell }) => {
      cell.props.onLayout({
        nativeEvent: {
          layout: {
            x: 0,
            y: index * (ROW_LAYOUT_HEIGHT + ROW_LAYOUT_GAP),
            width: LIST_VIEWPORT.width,
            height: ROW_LAYOUT_HEIGHT,
          },
        },
      });
    });
    const scroll = getListScroll(r);
    scroll.props.onContentSizeChange(LIST_VIEWPORT.width, LIST_CONTENT_HEIGHT);
    scroll.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, ...LIST_VIEWPORT } } });
    await flushTicks();
    jest.advanceTimersByTime(200);
    await flushTicks();
  });
};

/**
 * 反复跑 layoutPass 直到窗口稳定。实测轨迹（100 行 / 120px 行高 / 12px 间隔 / 800px 视口 /
 * windowSize=5）：首帧 10 → pass1 10 → pass2 20 → pass3 19 → 19 …（见 E05-REQ-01 日志）。
 * 返回值：每个 pass 结束后的唯一挂载行数。
 */
const settleListLayout = async (r: ReactTestRenderer, passes = 6): Promise<number[]> => {
  const counts: number[] = [];
  for (let pass = 0; pass < passes; pass += 1) {
    await layoutPass(r);
    counts.push(rowIds(r).length);
  }
  return counts;
};

const scrollListTo = async (r: ReactTestRenderer, y: number, timeStamp: number): Promise<void> => {
  const scroll = getListScroll(r);
  await act(async () => {
    scroll.props.onScroll({
      timeStamp,
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: LIST_VIEWPORT.width, height: LIST_CONTENT_HEIGHT },
        layoutMeasurement: { ...LIST_VIEWPORT },
        zoomScale: 1,
      },
    });
    await flushTicks();
    jest.advanceTimersByTime(200);
    await flushTicks();
  });
};

/** 滚动到指定偏移，再让这个位置的窗口按布局路径收敛；返回落地时 / 布局后的挂载行数。 */
const scrollAndSettle = async (
  r: ReactTestRenderer,
  y: number,
  timeStamp: number,
): Promise<{ immediate: number; settled: number }> => {
  await scrollListTo(r, y, timeStamp);
  const immediate = rowIds(r).length;
  await layoutPass(r);
  return { immediate, settled: rowIds(r).length };
};

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

let renderer: ReactTestRenderer | null = null;
let consoleErrorSpy: jest.SpyInstance;

const renderTotal = (): number =>
  [...rowRenderCounts.values()].reduce((total, count) => total + count, 0);

const mount = async (): Promise<ReactTestRenderer> => {
  await act(async () => {
    renderer = create(<DiscoveryScreen />);
    await flushTicks(24);
  });
  if (!renderer) throw new Error('DiscoveryScreen was not rendered');
  return renderer;
};

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['hrtime'] });
  jest.setSystemTime(new Date(2026, 11, 19, 10, 0, 0));
  jest.clearAllMocks();
  resetDiscoveryWordFrequencyCache();

  mockFocusState.tick = 0;
  mockNavigation.navigate.mockReset();
  mockNavigation.goBack.mockReset();
  renderer = null;
  rowRenderCounts.clear();
  searchResults = makeDiaries(100);
  tagsResult = [...TAGS];
  wordFreqResult = new Map([
    ['晨光', { raw: 4, weighted: 8 }],
    ['灯塔', { raw: 2, weighted: 2 }],
  ]);
  dataVersion = 0;

  mockedSearchDiaries.mockReset();
  mockedSearchDiaries.mockImplementation(async () => searchResults);
  mockedGetAllTags.mockReset();
  mockedGetAllTags.mockImplementation(async () => tagsResult);
  mockedGetWordFrequency.mockReset();
  mockedGetWordFrequency.mockImplementation(async () => wordFreqResult);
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
  jest.useRealTimers();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('E05-REQ-01 按需渲染：100 条结果首屏只挂载窗口内的行（INV-5 after）', () => {
  it('首帧 10 行；真实布局收敛后 20→19 行（≤20；baseline 100/100），窗口参数正确', async () => {
    const r = await mount();

    // (1) 首帧（native layout 回调之前）：只有 initialNumToRender=10 行。
    const initialIds = sortIds(rowIds(r));
    expect(initialIds).toHaveLength(10);
    expect(initialIds).toEqual(ALL_IDS.slice(0, 10));
    expect(rowTitles(r)).toHaveLength(10);

    // (2) 真实布局 / 内容尺寸 / batch timer 路径：窗口分批补到稳定（10 → 20 → 19）。
    const settleCounts = await settleListLayout(r);
    const settledIds = sortIds(rowIds(r));
    const settleMax = Math.max(initialIds.length, ...settleCounts);

    expect(settledIds.length).toBeLessThanOrEqual(20);
    expect(settledIds.length).toBeGreaterThan(initialIds.length);
    expect(settleMax).toBeLessThanOrEqual(20);
    expect(settledIds).toEqual(ALL_IDS.slice(0, settledIds.length)); // 只挂载前 N 行
    expect(rowTitles(r)).toHaveLength(settledIds.length);
    expect(hasText(r, '日记标题-99')).toBe(false);

    const flat = getFlatList(r);
    expect(flat.props.data).toHaveLength(100);
    expect(flat.props.initialNumToRender).toBe(10);
    expect(flat.props.windowSize).toBe(5);
    expect(flat.props.maxToRenderPerBatch).toBe(10);
    // 不显式开 removeClippedSubviews：沿用平台默认（Android 默认开 / iOS 默认关），
    // 没有真机验证前不改 iOS 的裁剪行为。
    expect(flat.props.removeClippedSubviews).toBeUndefined();
    expect(flat.props.getItemLayout).toBeUndefined();
    expect(typeof flat.props.keyExtractor).toBe('function');
    expect(flat.props.keyboardShouldPersistTaps).toBe('handled');
    expect(flat.props.onEndReached).toBeUndefined();

    console.log(
      `[E05.1 after] first screen: initial render (pre-layout) = ${initialIds.length} / 100; layout settle passes [${settleCounts.join(' → ')}] => settled unique mounted = ${settledIds.length} / 100 (max during settle ${settleMax}); baseline 100/100; initialNumToRender=10, windowSize=5, maxToRenderPerBatch=10, getItemLayout=unset, removeClippedSubviews=platform default`,
    );
  });
});

describe('E05-REQ-02 滚到哪画到哪：滚动可看到全部 100 条，无缺无重、无分页', () => {
  it('真实布局收敛后逐段滚到底：100 条全部出现、最后一条可见、全程无重复挂载、不一次性挂满', async () => {
    const r = await mount();
    await settleListLayout(r);
    const initialSettled = rowIds(r).length;
    expect(initialSettled).toBeLessThanOrEqual(20);
    expect(initialSettled).toBeGreaterThan(10);

    const seen = new Set<string>(mountedRowInstanceIds(r));
    let maxMounted = initialSettled;
    let maxImmediate = initialSettled;
    const stepCounts: string[] = [];
    const offsets = [1200, 2400, 3600, 4800, 6000, 7200, 8400, 9600, 10800, 12000, 12400];
    for (const [index, y] of offsets.entries()) {
      await scrollListTo(r, y, 400 * (index + 1));
      // 滚动事件 + timer 窗口更新之后 / 新挂载 cell 报布局之后，两个时刻都不能有重复 id。
      const immediateIds = mountedRowInstanceIds(r);
      expect(new Set(immediateIds).size).toBe(immediateIds.length);
      expect(rowTitles(r)).toHaveLength(immediateIds.length);
      maxImmediate = Math.max(maxImmediate, immediateIds.length);

      await layoutPass(r);
      const instances = mountedRowInstanceIds(r);
      // 每个滚动位置都检查：实例数 = 唯一 id 数（无重复 id），标题与挂载实例一一对应（无缺行）。
      expect(new Set(instances).size).toBe(instances.length);
      expect(instances).toHaveLength(rowIds(r).length);
      expect(rowTitles(r)).toHaveLength(instances.length);
      expect(new Set(rowTitles(r)).size).toBe(instances.length);
      instances.forEach((id) => seen.add(id));
      maxMounted = Math.max(maxMounted, instances.length);
      stepCounts.push(`${y}:${instances.length}`);
    }

    // 一路滚到底：全部 100 条都曾挂载，最后一条（diary-99）可见，无缺无重。
    expect(seen.size).toBe(100);
    expect(sortIds(seen)).toEqual(sortIds(ALL_IDS));
    expect(rowIds(r)).toContain('diary-99');
    expect(hasText(r, '日记标题-99')).toBe(true);
    expect(rowTitles(r)).toHaveLength(rowIds(r).length);
    expect(new Set(rowTitles(r)).size).toBe(rowTitles(r).length);

    // 滚动过程中只是视口窗口 + 保留的首屏 10 行，从未把 100 行一次性挂满。
    expect(maxMounted).toBeLessThan(100);
    expect(maxMounted).toBeLessThanOrEqual(45);

    // 数据集合始终是完整 100 条（没有分页 / 无限滚动）。
    const flat = getFlatList(r);
    expect(flat.props.data).toHaveLength(100);
    expect(flat.props.onEndReached).toBeUndefined();

    console.log(
      `[E05.1 after] scroll pass: initial settled ${initialSettled}; scroll steps [${stepCounts.join(', ')}]; seen ${seen.size}/100 rows, final mounted ${rowIds(r).length}, max mounted during scroll ${maxMounted} (after scroll event ${maxImmediate}); data stays 100 (no pagination)`,
    );
  });

  it('数据集合完整：100 个唯一 key，renderItem 逐一生成对应 DiscoveryRow，onPress 为同一稳定回调', async () => {
    const r = await mount();
    const flat = getFlatList(r);
    const data = flat.props.data as DiaryEntry[];
    const keyExtractor = flat.props.keyExtractor as (item: DiaryEntry, index: number) => string;
    const renderItem = flat.props.renderItem as (info: {
      item: DiaryEntry;
      index: number;
      separators: { highlight: () => void; unhighlight: () => void; updateProps: () => void };
    }) => { props: { children: { type: unknown; props: Record<string, unknown> } } };

    const keys = data.map((item, index) => keyExtractor(item, index));
    expect(new Set(keys).size).toBe(100);
    expect(keys).toEqual(ALL_IDS);

    const renderedIds: string[] = [];
    const presses = new Set<unknown>();
    data.forEach((item, index) => {
      const element = renderItem({
        item,
        index,
        separators: { highlight: () => {}, unhighlight: () => {}, updateProps: () => {} },
      });
      const rowElement = element.props.children;
      expect(rowElement.type).toBe(DiscoveryRowModule.DiscoveryRow);
      expect((rowElement.props.diary as DiaryEntry).id).toBe(item.id);
      presses.add(rowElement.props.onPress);
      renderedIds.push((rowElement.props.diary as DiaryEntry).id);
    });

    expect(renderedIds).toEqual(ALL_IDS);
    expect(renderedIds).toContain('diary-99');
    // 所有行拿到同一个稳定回调 → 行 memo 不会因为回调身份变化而失效。
    expect(presses.size).toBe(1);
  });
});

describe('E05-REQ-03 顶部区域仍在：搜索固定、筛选 / 月份 / 标签 / 词云 / 标题在行前且可操作', () => {
  it('搜索栏在 FlatList 之外；列表 header 顺序与旧结构一致（筛选→月份→标签→词云→日记→行）', async () => {
    const r = await mount();
    await pressByText(r, '搜索');

    const input = findSearchInput(r);
    expect(input).toBeTruthy();

    const flat = getFlatList(r);
    // 搜索栏不属于列表子树 → 固定在列表上方，不随列表滚动。
    expect(flat.findAll((n) => n.props?.placeholder === '搜索日记...')).toHaveLength(0);
    // 筛选 / 标签 / 词云属于列表 header（FlatList 子树）→ 随列表滚动。
    expect(flat.findAll((n) => n.type === (FilterChips as unknown))).toHaveLength(1);
    expect(flat.findAll((n) => n.type === (TagChip as unknown)).length).toBeGreaterThan(0);
    expect(flat.findAll((n) => n.type === (WordCloud as unknown))).toHaveLength(1);
    expect(flat.props.ListHeaderComponent).toBeTruthy();
    expect(flat.props.ListEmptyComponent).toBeTruthy();
    expect(flat.props.ListFooterComponent).toBeTruthy();

    // 搜索输入在树顺序上先于 FlatList。
    const allNodes = r.root.findAll(() => true);
    expect(allNodes.indexOf(input as ReactTestInstance)).toBeGreaterThan(-1);
    expect(allNodes.indexOf(input as ReactTestInstance)).toBeLessThan(allNodes.indexOf(flat));

    const parts = strings(r);
    const positions = [
      '全部',
      '选择月份',
      '标签筛选',
      '旅行',
      '近 30 天关键词',
      '晨光',
      '日记',
      '日记标题-0',
    ].map((value) => {
      const index = parts.indexOf(value);
      expect(index).toBeGreaterThanOrEqual(0);
      return index;
    });
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i]).toBeGreaterThan(positions[i - 1]);
    }
    // 词云 / 标签标题只有一个（E03.1 的单一标题保持）。
    expect(parts.filter((part) => part === '近 30 天关键词')).toHaveLength(1);

    // header 里的控件仍可操作：改时间筛选会触发新查询并出现 active pill，且 pill 在行之前。
    await setTimeFilter(r, 'week');
    expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
    expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', [], 'week', null, null);
    const normalized = text(r).replace(/\s+/g, ' ');
    expect(normalized).toContain('时间: 最近 7 天');
    expect(normalized.indexOf('时间: 最近 7 天')).toBeLessThan(normalized.indexOf('日记标题-0'));

    // 点词云仍会填入搜索框（顶部交互保持）。
    await pressWord(r, '晨光');
    expect(findSearchInput(r)?.props.value).toBe('晨光');
  });
});

describe('E05-REQ-04 行级 memo：等价新对象不重渲，真正变化的行才重渲', () => {
  it('等价新对象筛选变化：data 换成新数组 / 新对象后已挂载行仍 0 重渲（baseline 100/100 行重渲）', async () => {
    const r = await mount();
    const initialEntries = rowRenderCounts.size;
    const initialTotal = renderTotal();
    expect(initialEntries).toBe(10);
    expect(initialTotal).toBe(10);
    expect([...rowRenderCounts.values()].every((count) => count === 1)).toBe(true);

    const dataBefore = getFlatList(r).props.data as DiaryEntry[];
    const firstDiaryBefore = dataBefore[0];

    // 筛选变化后，数据库返回全新的 100 个对象，字段值完全一致（新对象身份）。
    mockedSearchDiaries.mockResolvedValueOnce(makeDiaries(100));
    await setTimeFilter(r, 'week');

    expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
    const flat = getFlatList(r);
    const dataAfter = flat.props.data as DiaryEntry[];
    expect(dataAfter).toHaveLength(100);
    // 证明 FlatList 确实收到了新数组 / 新对象（排除“数据没变所以没渲”）。
    expect(dataAfter).not.toBe(dataBefore);
    const firstDiaryAfter = dataAfter[0];
    expect(firstDiaryAfter).not.toBe(firstDiaryBefore);
    expect(firstDiaryAfter).toEqual(firstDiaryBefore);

    // 按值比较生效：新对象身份没有击穿 memo，10 个已挂载行 0 重渲。
    // 这条路径是真 memo 证据：data 换了新数组 → cell 重新渲染 → renderItem 再次产出新元素；
    // 若 comparator 只比引用，10 行都会重渲（下一个用例的 4 个变化行正是走同一条路径重渲的）。
    expect(renderTotal()).toBe(initialTotal);
    expect(rowRenderCounts.size).toBe(initialEntries);
    expect([...rowRenderCounts.values()].every((count) => count === 1)).toBe(true);
    expect(hasText(r, '日记标题-0')).toBe(true);

    console.log(
      `[E05.1 after] equivalent-value filter change (fresh objects): unchanged row re-renders = 0 (baseline 100/100 rows re-created); mounted rows=${initialEntries}, row renders before=${initialTotal}, after=${renderTotal()}`,
    );
  });

  it('字段真的变化时只重渲对应行（title / content / createdAt / tag color）', async () => {
    const r = await mount();
    expect(renderTotal()).toBe(10);

    const changed = makeDiaries(100);
    changed[0] = makeDiary(0, { title: '改过的标题' });
    changed[1] = makeDiary(1, { content: '改过的正文' });
    changed[2] = makeDiary(2, { createdAt: BASE_TIME - 999_999 });
    changed[3] = makeDiary(3, { tags: [{ ...TAG_TRAVEL, color: '#000000' }] });
    mockedSearchDiaries.mockResolvedValueOnce(changed);
    await setTimeFilter(r, 'week');

    expect(rowRenderCounts.get('diary-0')).toBe(2);
    expect(rowRenderCounts.get('diary-1')).toBe(2);
    expect(rowRenderCounts.get('diary-2')).toBe(2);
    expect(rowRenderCounts.get('diary-3')).toBe(2);
    for (const id of ['diary-4', 'diary-5', 'diary-6', 'diary-7', 'diary-8', 'diary-9']) {
      expect(rowRenderCounts.get(id)).toBe(1);
    }
    expect(rowRenderCounts.size).toBe(10);
    expect(renderTotal()).toBe(14);
    expect(hasText(r, '改过的标题')).toBe(true);
  });

  describe('DiscoveryRow 比较器：按值比较、回调按身份比较', () => {
    const actualModule = jest.requireActual<typeof import('../src/components/DiscoveryRow')>(
      '../src/components/DiscoveryRow',
    );

    it('真实导出的 DiscoveryRow 就是 React.memo + areDiscoveryRowPropsEqual', () => {
      const memoComponent = actualModule.DiscoveryRow as unknown as { compare?: unknown };
      expect(memoComponent.compare).toBe(actualModule.areDiscoveryRowPropsEqual);
    });

    it('同值新对象（含标签新数组/新对象）比较相等；行不用的 updatedAt / media 不击穿 memo', () => {
      const onPress = jest.fn();
      const prev = { diary: makeDiary(0), onPress };
      const next = {
        diary: {
          ...prev.diary,
          tags: prev.diary.tags.map((tag) => ({ ...tag })),
          updatedAt: prev.diary.updatedAt + 12345,
          media: [{ id: 'm1', type: 'image' as const, uri: 'file://a.jpg' }],
        },
        onPress,
      };
      expect(actualModule.areDiscoveryRowPropsEqual(prev, next)).toBe(true);
    });

    it('回调身份变化 → 不相等（页面必须传稳定回调）', () => {
      const prev = { diary: makeDiary(0), onPress: jest.fn() };
      expect(
        actualModule.areDiscoveryRowPropsEqual(prev, { diary: prev.diary, onPress: jest.fn() }),
      ).toBe(false);
    });

    it.each([
      ['id', { id: 'diary-x' }],
      ['title', { title: '另一个标题' }],
      ['content', { content: '另一段正文' }],
      ['createdAt', { createdAt: BASE_TIME - 999_999 }],
      ['tags length', { tags: [TAG_TRAVEL, TAG_WORK] }],
      ['tag id', { tags: [{ ...TAG_TRAVEL, id: 'tag-x' }] }],
      ['tag name', { tags: [{ ...TAG_TRAVEL, name: '其他' }] }],
      ['tag color', { tags: [{ ...TAG_TRAVEL, color: '#000000' }] }],
      ['tag order', { tags: [TAG_WORK, TAG_TRAVEL] }],
    ] as [string, Partial<DiaryEntry>][])(
      '行可见字段变化（%s）→ 比较不相等',
      (_label, overrides) => {
        const prev = { diary: makeDiary(0), onPress: jest.fn() };
        const next = { diary: makeDiary(0, overrides), onPress: prev.onPress };
        expect(actualModule.areDiscoveryRowPropsEqual(prev, next)).toBe(false);
      },
    );

    it('同一 diary 引用直接相等（快路径）', () => {
      const prev = { diary: makeDiary(0), onPress: jest.fn() };
      expect(actualModule.areDiscoveryRowPropsEqual(prev, { ...prev })).toBe(true);
    });
  });
});

describe('E05-REQ-05 空态不变：EmptyDiscovery 与 header 仍在', () => {
  it('无结果 → EmptyDiscovery general；有筛选无结果 → filter；header 始终在空态之前', async () => {
    searchResults = [];
    const r = await mount();

    const empty = r.root.findAll((node) => node.type === (EmptyDiscovery as unknown));
    expect(empty).toHaveLength(1);
    expect(empty[0].props.type).toBe('general');
    expect(text(r)).toContain('还没有任何日记');
    expect(text(r)).toContain('去记录今天吧');
    expect(findOneByType(r, FilterChips)).toBeTruthy();
    expect(text(r)).toContain('标签筛选');
    expect(text(r)).toContain('近 30 天关键词');
    expect(getFlatList(r).props.data).toHaveLength(0);

    // 空态在筛选 / “日记”标题之后（header 仍可见）。
    const parts = strings(r);
    expect(parts.indexOf('全部')).toBeLessThan(parts.indexOf('还没有任何日记'));
    expect(parts.indexOf('日记')).toBeLessThan(parts.indexOf('还没有任何日记'));

    // 加筛选后仍无结果 → 原来的 filter 空态；header 与 active pill 仍在。
    await toggleTag(r, 'tag-a');
    expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', ['tag-a'], 'all', null, null);
    const emptyAfter = r.root.findAll((node) => node.type === (EmptyDiscovery as unknown));
    expect(emptyAfter).toHaveLength(1);
    expect(emptyAfter[0].props.type).toBe('filter');
    expect(text(r)).toContain('没有符合条件的日记');
    expect(text(r)).toContain('试试调整筛选条件');
    expect(findOneByType(r, FilterChips)).toBeTruthy();
    expect(text(r)).toContain('清空筛选');
    expect(getFlatList(r).props.data).toHaveLength(0);
  });
});

describe('错误重试 / 下拉刷新 / 从详情返回（既有行为保留）', () => {
  it('查询失败：错误卡与重试在行之前且行保留；重试成功后清除错误并更新结果', async () => {
    const r = await mount();
    expect(rowIds(r)).toHaveLength(10);

    mockedSearchDiaries.mockRejectedValueOnce(new Error('db down'));
    await setTimeFilter(r, 'week');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to fetch discovery data:',
      expect.any(Error),
    );
    expect(text(r)).toContain('回顾岛数据加载失败');
    expect(text(r)).toContain('重试');
    expect(hasText(r, '日记标题-0')).toBe(true);
    expect(rowIds(r)).toHaveLength(10);
    expect(getFlatList(r).props.refreshControl.props.refreshing).toBe(false);

    // 错误卡属于 ListHeader，在行之前。
    const parts = strings(r);
    expect(parts.indexOf('回顾岛数据加载失败')).toBeGreaterThanOrEqual(0);
    expect(parts.indexOf('回顾岛数据加载失败')).toBeLessThan(parts.indexOf('日记标题-0'));
    // 错误与重试按钮确实在 FlatList 的 header 子树里（随列表滚动）。
    expect(
      getFlatList(r).findAll(
        (node) =>
          typeof node.props?.onPress === 'function' &&
          instanceText(node).replace(/\s+/g, ' ').trim() === '重试',
      ).length,
    ).toBeGreaterThan(0);

    // 重试 = 显式刷新：成功回来后清除错误并换成新结果。
    searchResults = [makeDiary(500, { title: '重试后的结果' })];
    await pressByText(r, '重试');

    expect(text(r)).not.toContain('回顾岛数据加载失败');
    expect(hasText(r, '重试后的结果')).toBe(true);
    expect(hasText(r, '日记标题-0')).toBe(false);
    expect(rowIds(r)).toEqual(['diary-500']);
    expect(getFlatList(r).props.refreshControl.props.refreshing).toBe(false);
  });

  it('RefreshControl 仍传给 FlatList：refreshing 跟随 isLoading，onRefresh 触发刷新', async () => {
    const r = await mount();
    const flat = getFlatList(r);
    expect(flat.props.refreshControl).toBeTruthy();
    const onRefresh = flat.props.refreshControl.props.onRefresh as () => void | Promise<void>;
    expect(typeof onRefresh).toBe('function');

    const pending = createDeferred<DiaryEntry[]>();
    mockedSearchDiaries.mockImplementationOnce(() => pending.promise);
    await act(async () => {
      void onRefresh();
      await flushTicks(24);
    });

    expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
    expect(getFlatList(r).props.refreshControl.props.refreshing).toBe(true);
    expect(rowIds(r)).toHaveLength(10); // 刷新期间旧行仍在

    await settleDeferred(pending, makeDiaries(100));
    expect(getFlatList(r).props.refreshControl.props.refreshing).toBe(false);
    expect(rowIds(r)).toHaveLength(10);
  });

  it('滚到中段后点行进 Detail；重新聚焦不跳回顶部、旧窗口/结果不闪清，刷新完成后行仍可点且能继续滚到底', async () => {
    const r = await mount();
    await settleListLayout(r);

    // 滚到中段（6000），让窗口离开首屏。
    await scrollAndSettle(r, 6000, 400);
    const windowBefore = sortIds(rowIds(r));
    expect(windowBefore.length).toBeGreaterThan(20);
    expect(windowBefore).toContain('diary-50');
    expect(windowBefore).not.toContain('diary-99');
    const countsBefore = new Map(rowRenderCounts);
    const totalBefore = renderTotal();

    const targetId = windowBefore.find((id) => numericId(id) >= 45) ?? windowBefore[0];
    await pressRow(r, targetId);
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Detail', { diaryId: targetId });

    // 回到回顾岛 → 聚焦刷新（挂起）：滚动窗口与旧结果都保留，不闪清、不跳回顶部。
    const pending = createDeferred<DiaryEntry[]>();
    mockedSearchDiaries.mockImplementationOnce(() => pending.promise);
    mockFocusState.tick += 1;
    await act(async () => {
      r.update(<DiscoveryScreen />);
      await flushTicks(24);
    });

    expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
    expect(sortIds(rowIds(r))).toEqual(windowBefore);
    expect(getFlatList(r).props.refreshControl.props.refreshing).toBe(true);

    await settleDeferred(pending, makeDiaries(100)); // 等价新对象
    expect(sortIds(rowIds(r))).toEqual(windowBefore); // 窗口 / 滚动位置保留
    expect(getFlatList(r).props.refreshControl.props.refreshing).toBe(false);
    // 行级 memo：刷新回来的是等价新对象 → 已挂载行不再重渲。
    expect(renderTotal()).toBe(totalBefore);
    for (const [id, count] of countsBefore) {
      expect(rowRenderCounts.get(id)).toBe(count);
    }

    // 返回后仍可选当前滚动窗口里的另一行。
    mockNavigation.navigate.mockClear();
    const anotherId =
      windowBefore.find((id) => id !== targetId && numericId(id) >= 45) ?? windowBefore[0];
    await pressRow(r, anotherId);
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Detail', { diaryId: anotherId });

    // 返回后仍可继续滚到末尾（列表没有因 refocus 重置）。
    await scrollAndSettle(r, 12000, 800);
    expect(rowIds(r)).toContain('diary-99');
    expect(hasText(r, '日记标题-99')).toBe(true);
    expect(getFlatList(r).props.data).toHaveLength(100);
  });
});

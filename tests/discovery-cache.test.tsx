/**
 * E03.1 回顾岛筛选不等待：旧结果先留，词云不重算。
 *
 * 渲染真实 DiscoveryScreen + 真实 useDiscovery，mock 数据库 / 导航 / 焦点 / 安全区；
 * 用 deferred promise 把结果请求挂起，覆盖：
 * - 筛选 / 搜索变化旧结果保留、新结果到达后替换、过期响应忽略（E03-REQ-01/02）
 * - 标签只在聚焦 / 刷新时重拉（E03-REQ-03/04）
 * - 词频按「数据版本 + 本地自然日」缓存：筛选变化 0 重算（命中缓存），内容变化 / 跨零点
 *   （含一直聚焦未重新聚焦、仅改筛选）后重算；旧键失败不吞错，自动对新键 re-ensure（E03-REQ-05/06）
 * - 词云单一标题「近 30 天关键词」且不受筛选影响（E03-REQ-07/08）
 * - 错误保留旧数据 + 重试；点词搜索 / 多选标签 / 清空筛选 / 月份筛选等既有交互不变。
 */
import { act } from 'react';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { DiaryEntry, Tag } from '../src/types';
import type { WordCount } from '../src/utils/wordcloud';
import { DiscoveryScreen } from '../src/screens/DiscoveryScreen';
import { FilterChips } from '../src/components/FilterChips';
import { TagChip } from '../src/components/TagChip';
import { WordCloud } from '../src/components/WordCloud';
import {
  buildWordFrequencyCacheKey,
  resetDiscoveryWordFrequencyCache,
} from '../src/hooks/useDiscovery';
import {
  getAllTags,
  getDiaryDataVersion,
  getWordFrequency,
  searchDiaries,
} from '../src/services/database';

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};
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

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const BASE_TIME = new Date(2026, 11, 19, 10, 0, 0).getTime();

const makeDiary = (id: string, overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id,
  title: `标题-${id}`,
  content: `内容-${id}`,
  media: [],
  tags: [],
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
  ...overrides,
});

const TAG_A: Tag = { id: 'tag-a', name: '旅行', color: '#c47030', createdAt: BASE_TIME };
const TAG_B: Tag = { id: 'tag-b', name: '工作', color: '#2f7d6d', createdAt: BASE_TIME };

const OLD_A = makeDiary('old-a', { title: '旧结果甲' });
const OLD_B = makeDiary('old-b', { title: '旧结果乙' });

const TAG_FIXTURE: Tag[] = [TAG_A, TAG_B];

// 可变测试状态：mock 实现读取它们。
let searchResults: DiaryEntry[] = [OLD_A, OLD_B];
let tagsResult: Tag[] = [...TAG_FIXTURE];
let wordFreqResult: Map<string, WordCount> = new Map([
  ['晨光', { raw: 4, weighted: 8 }],
  ['灯塔', { raw: 2, weighted: 2 }],
]);
let dataVersion = 0;

// ---------------------------------------------------------------------------
// Deferred / flush helpers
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

const flushTicks = async (turns = 16): Promise<void> => {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks();
  });
};

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
    await flushTicks(24);
  });
};

const settleDeferred = async <T,>(deferred: Deferred<T>, value: T): Promise<void> => {
  await act(async () => {
    deferred.resolve(value);
    await flushTicks(24);
  });
};

// ---------------------------------------------------------------------------
// Tree helpers
// ---------------------------------------------------------------------------

let renderer: ReactTestRenderer | null = null;
let consoleErrorSpy: jest.SpyInstance;

const collectStrings = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(collectStrings);
  if (node && typeof node === 'object' && 'children' in node) {
    return collectStrings((node as { children?: unknown }).children);
  }
  return [];
};

/** 渲染树里所有文本节点（按出现顺序）。 */
const strings = (r: ReactTestRenderer): string[] => collectStrings(r.toJSON());
const text = (r: ReactTestRenderer): string => strings(r).join(' ');
const countExact = (r: ReactTestRenderer, value: string): number =>
  strings(r).filter((part) => part === value).length;

const instanceText = (node: ReactTestInstance | string): string => {
  if (typeof node === 'string') return node;
  return node.children.map(instanceText).join(' ');
};

const hasText = (r: ReactTestRenderer, value: string): boolean =>
  strings(r).some((part) => part.includes(value));

const findAllByType = (r: ReactTestRenderer, type: unknown): ReactTestInstance[] =>
  r.root.findAll((node) => node.type === type);

const findOneByType = (r: ReactTestRenderer, type: unknown): ReactTestInstance | undefined =>
  findAllByType(r, type)[0];

/** 找到带 RefreshControl 的内容 ScrollView。 */
const contentScroll = (r: ReactTestRenderer): ReactTestInstance => {
  const matches = r.root.findAll((node) => Boolean(node.props?.refreshControl));
  if (matches.length === 0) throw new Error('content ScrollView with RefreshControl not found');
  return matches[0];
};

const isRefreshing = (r: ReactTestRenderer): boolean =>
  Boolean(contentScroll(r).props.refreshControl.props.refreshing);

const pressMatching = async (
  r: ReactTestRenderer,
  predicate: (label: string) => boolean,
): Promise<void> => {
  const candidates = r.root.findAll(
    (node) =>
      typeof node.props?.onPress === 'function' &&
      predicate(instanceText(node).replace(/\s+/g, ' ').trim()),
  );
  if (candidates.length === 0) throw new Error('No pressable matched the label predicate');
  // 最内层节点才是直接绑定 onPress 的按钮。
  const target = candidates[candidates.length - 1];
  await act(async () => {
    target.props.onPress();
    await flushTicks(16);
  });
};

const pressByText = async (r: ReactTestRenderer, label: string): Promise<void> =>
  pressMatching(r, (text) => text === label);

const setTimeFilter = async (
  r: ReactTestRenderer,
  filter: 'all' | 'week' | 'month',
): Promise<void> => {
  const chips = findOneByType(r, FilterChips);
  if (!chips) throw new Error('FilterChips not rendered');
  await act(async () => {
    chips.props.onSelect(filter);
    await flushTicks(16);
  });
};

const toggleTag = async (r: ReactTestRenderer, tagId: string): Promise<void> => {
  const chip = findAllByType(r, TagChip).find((node) => node.props.tag.id === tagId);
  if (!chip) throw new Error(`TagChip ${tagId} not found`);
  await act(async () => {
    chip.props.onPress();
    await flushTicks(16);
  });
};

const pressWord = async (r: ReactTestRenderer, word: string): Promise<void> => {
  const cloud = findOneByType(r, WordCloud);
  if (!cloud) throw new Error('WordCloud not rendered');
  await act(async () => {
    cloud.props.onWordPress(word);
    await flushTicks(16);
  });
};

const findSearchInput = (r: ReactTestRenderer): ReactTestInstance | undefined =>
  r.root.findAll(
    (node) =>
      node.props?.placeholder === '搜索日记...' && typeof node.props?.onChangeText === 'function',
  )[0];

const changeSearch = async (r: ReactTestRenderer, value: string): Promise<void> => {
  const input = findSearchInput(r);
  if (!input) throw new Error('search input not found');
  await act(async () => {
    input.props.onChangeText(value);
    await flushTicks(16);
  });
};

const pullToRefresh = async (r: ReactTestRenderer): Promise<void> => {
  const { onRefresh } = contentScroll(r).props.refreshControl.props as {
    onRefresh: () => void | Promise<void>;
  };
  await act(async () => {
    void onRefresh();
    await flushTicks(24);
  });
};

const mountLoaded = async (): Promise<ReactTestRenderer> => {
  const holder: { current: ReactTestRenderer | null } = { current: null };
  await act(async () => {
    holder.current = create(<DiscoveryScreen />);
    await flushTicks(24);
  });
  if (!holder.current) throw new Error('DiscoveryScreen was not rendered');
  renderer = holder.current;
  return holder.current;
};

const refocus = async (r: ReactTestRenderer): Promise<void> => {
  mockFocusState.tick += 1;
  await act(async () => {
    r.update(<DiscoveryScreen />);
    await flushTicks(24);
  });
  await flush();
};

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['hrtime'] });
  jest.setSystemTime(new Date(2026, 11, 19, 10, 0, 0));
  jest.clearAllMocks();
  resetDiscoveryWordFrequencyCache();

  mockFocusState.tick = 0;
  renderer = null;
  searchResults = [OLD_A, OLD_B];
  tagsResult = [...TAG_FIXTURE];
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

describe('E03.1 回顾岛筛选不等待（DiscoveryScreen + useDiscovery）', () => {
  describe('首次聚焦与单一词云标题', () => {
    it('首次聚焦一次加载：结果 / 标签 / 词频各 1 次；词云只有「近 30 天关键词」一个标题（E03-REQ-07）', async () => {
      const r = await mountLoaded();

      // 无重复初始请求（筛选 effect 首帧跳过，由聚焦回调统一加载）。
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(1);
      expect(mockedSearchDiaries).toHaveBeenCalledWith('', [], 'all', null, null);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(isRefreshing(r)).toBe(false);

      expect(hasText(r, '旧结果甲')).toBe(true);
      expect(hasText(r, '旧结果乙')).toBe(true);
      expect(hasText(r, '晨光')).toBe(true);
      expect(hasText(r, '灯塔')).toBe(true);

      // 旧实现同时渲染「本月关键词」「隐藏提示」「筛选结果关键词」三份标题；现在只剩一个。
      expect(countExact(r, '近 30 天关键词')).toBe(1);
      expect(text(r)).not.toContain('本月关键词');
      expect(text(r)).not.toContain('筛选结果关键词');
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });
  });

  describe('筛选 / 搜索变化：旧结果保留、新结果替换、过期响应忽略', () => {
    it('筛选变化时旧结果保留到新结果到达，到达后替换；不重拉标签、不重算词频（E03-REQ-01/02/03/05）', async () => {
      const r = await mountLoaded();

      const pending = createDeferred<DiaryEntry[]>();
      mockedSearchDiaries.mockImplementationOnce(() => pending.promise);

      await setTimeFilter(r, 'week');

      expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', [], 'week', null, null);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      // 请求挂起期间：旧列表还在、loading 为 true、词云不动。
      expect(hasText(r, '旧结果甲')).toBe(true);
      expect(hasText(r, '旧结果乙')).toBe(true);
      expect(hasText(r, '新结果丙')).toBe(false);
      expect(isRefreshing(r)).toBe(true);
      expect(hasText(r, '晨光')).toBe(true);

      await settleDeferred(pending, [makeDiary('new-a', { title: '新结果丙' })]);

      // 新结果到达后替换旧列表。
      expect(hasText(r, '新结果丙')).toBe(true);
      expect(hasText(r, '旧结果甲')).toBe(false);
      expect(hasText(r, '旧结果乙')).toBe(false);
      expect(isRefreshing(r)).toBe(false);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
    });

    it('过期响应被忽略：较早的筛选请求晚到不会覆盖较新结果，也不留下错误 loading（E03-REQ-02）', async () => {
      const r = await mountLoaded();

      const slow = createDeferred<DiaryEntry[]>();
      mockedSearchDiaries.mockImplementationOnce(() => slow.promise);
      await setTimeFilter(r, 'week');

      const fast = createDeferred<DiaryEntry[]>();
      mockedSearchDiaries.mockImplementationOnce(() => fast.promise);
      await setTimeFilter(r, 'month');

      expect(mockedSearchDiaries).toHaveBeenCalledTimes(3);
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', [], 'month', null, null);

      await settleDeferred(fast, [makeDiary('fast', { title: '最新筛选结果' })]);

      expect(hasText(r, '最新筛选结果')).toBe(true);
      expect(hasText(r, '旧结果甲')).toBe(false);
      expect(isRefreshing(r)).toBe(false);

      // 较早的「week」请求现在才回来 → 必须丢弃。
      await settleDeferred(slow, [makeDiary('slow', { title: '过期的旧筛选结果' })]);

      expect(hasText(r, '最新筛选结果')).toBe(true);
      expect(hasText(r, '过期的旧筛选结果')).toBe(false);
      expect(isRefreshing(r)).toBe(false);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
    });

    it('搜索词变化同样保留旧结果直到新结果到达；更早的搜索响应晚到被忽略（E03-REQ-01/02）', async () => {
      const r = await mountLoaded();

      await pressByText(r, '搜索');
      const first = createDeferred<DiaryEntry[]>();
      mockedSearchDiaries.mockImplementationOnce(() => first.promise);
      await changeSearch(r, '晨光');

      // 防抖未触发前：不发请求、旧结果不变。
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(1);
      await advance(300);
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('晨光', [], 'all', null, null);
      // 搜索请求挂起：旧结果仍渲染，loading 中。
      expect(hasText(r, '旧结果甲')).toBe(true);
      expect(hasText(r, '搜索新结果')).toBe(false);
      expect(isRefreshing(r)).toBe(true);

      const second = createDeferred<DiaryEntry[]>();
      mockedSearchDiaries.mockImplementationOnce(() => second.promise);
      await changeSearch(r, '灯塔');
      await advance(300);
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(3);
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('灯塔', [], 'all', null, null);

      await settleDeferred(second, [makeDiary('search-new', { title: '搜索新结果' })]);

      expect(hasText(r, '搜索新结果')).toBe(true);
      expect(hasText(r, '旧结果甲')).toBe(false);
      expect(isRefreshing(r)).toBe(false);

      // 较早的「晨光」搜索响应晚到 → 必须丢弃。
      await settleDeferred(first, [makeDiary('search-stale', { title: '过期搜索结果' })]);

      expect(hasText(r, '搜索新结果')).toBe(true);
      expect(hasText(r, '过期搜索结果')).toBe(false);
      expect(isRefreshing(r)).toBe(false);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });
  });

  describe('标签只在聚焦 / 刷新时重拉', () => {
    it('筛选变化 0 次重拉标签；重新聚焦才重拉并显示新标签（E03-REQ-03/04）', async () => {
      const r = await mountLoaded();
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);

      await toggleTag(r, 'tag-a');
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', ['tag-a'], 'all', null, null);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);

      await setTimeFilter(r, 'week');
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(3);

      // 在编辑器新建了标签 → 回到回顾岛重新聚焦。
      tagsResult = [
        ...TAG_FIXTURE,
        { id: 'tag-new', name: '新标签', color: '#2f7d6d', createdAt: BASE_TIME },
      ];
      searchResults = [makeDiary('focused', { title: '聚焦后的结果' })];

      await refocus(r);

      expect(mockedGetAllTags).toHaveBeenCalledTimes(2);
      expect(hasText(r, '新标签')).toBe(true);
      expect(hasText(r, '聚焦后的结果')).toBe(true);
      // 聚焦刷新沿用当前筛选条件（tag-a + week）。
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(4);
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', ['tag-a'], 'week', null, null);

      // 聚焦后继续改筛选：仍不会重拉标签。
      await toggleTag(r, 'tag-b');
      expect(mockedGetAllTags).toHaveBeenCalledTimes(2);
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith(
        '',
        ['tag-a', 'tag-b'],
        'week',
        null,
        null,
      );
    });

    it('下拉刷新与重试都会重拉标签（显式刷新语义保留）', async () => {
      const r = await mountLoaded();
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);

      await pullToRefresh(r);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(2);
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1); // 缓存命中

      // 下拉失败时旧数据保留，之后再次下拉仍会重拉标签。
      mockedGetAllTags.mockRejectedValueOnce(new Error('tags down'));
      await pullToRefresh(r);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(3);
      expect(text(r)).toContain('回顾岛数据加载失败');
      expect(hasText(r, '旧结果甲')).toBe(true);

      await pullToRefresh(r);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(4);
      expect(text(r)).not.toContain('回顾岛数据加载失败');
    });
  });

  describe('词频缓存：数据版本 + 本地自然日', () => {
    it('筛选 / 搜索变化 0 次 getWordFrequency，词云内容不变；无变化聚焦命中缓存（E03-REQ-05/08）', async () => {
      const r = await mountLoaded();
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(hasText(r, '晨光')).toBe(true);
      expect(hasText(r, '灯塔')).toBe(true);

      await toggleTag(r, 'tag-a');
      await setTimeFilter(r, 'week');

      await pressByText(r, '搜索');
      await changeSearch(r, '晨光');

      // 300ms 防抖窗口内：不发搜索请求，词频也不动。
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(3);
      await advance(300);
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(4);
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('晨光', ['tag-a'], 'week', null, null);

      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(hasText(r, '晨光')).toBe(true);
      expect(hasText(r, '灯塔')).toBe(true);

      // 同一数据版本 + 自然日内，重新聚焦也走缓存 → 0 次词频查询。
      await refocus(r);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(2);
      expect(hasText(r, '晨光')).toBe(true);
    });

    it('内容变化（数据版本 +1）后下一次聚焦重算词频并换新词；版本未变（如草稿）则 0 重算（E03-REQ-06）', async () => {
      const r = await mountLoaded();
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      // 版本没变（只看/筛选/草稿保存）：聚焦命中缓存。
      await refocus(r);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(hasText(r, '晨光')).toBe(true);

      // 新建 / 编辑 / 删除 / 导入都会让日记数据版本 +1 → 词频重算。
      dataVersion += 1;
      wordFreqResult = new Map([
        ['新词', { raw: 3, weighted: 3 }],
        ['灯塔', { raw: 1, weighted: 1 }],
      ]);
      await refocus(r);

      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);
      expect(hasText(r, '新词')).toBe(true);
      expect(hasText(r, '晨光')).toBe(false);

      // 草稿写入不 bump 数据版本 → 下次聚焦不再重算。
      await refocus(r);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);
      expect(hasText(r, '新词')).toBe(true);
    });

    it('跨过本地零点：数据版本没变，自然日变化也让下一次聚焦重算近 30 天窗口（E03-REQ-05 / INV-4）', async () => {
      jest.setSystemTime(new Date(2026, 11, 19, 23, 50, 0));
      const r = await mountLoaded();
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      // 缓存键 = 数据版本 + 本地 YYYY-MM-DD；同一天不同时刻相同，零点一过即不同。
      expect(buildWordFrequencyCacheKey(0, new Date(2026, 11, 19, 0, 0, 0))).toBe('0:2026-12-19');
      expect(buildWordFrequencyCacheKey(0, new Date(2026, 11, 19, 23, 59, 59))).toBe(
        '0:2026-12-19',
      );
      expect(buildWordFrequencyCacheKey(0, new Date(2026, 11, 20, 0, 0, 0))).toBe('0:2026-12-20');
      expect(buildWordFrequencyCacheKey(1, new Date(2026, 11, 19, 23, 59, 59))).toBe(
        '1:2026-12-19',
      );

      // 当天再次聚焦：命中缓存。
      await refocus(r);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      // 过了零点（窗口滚动）→ 即使数据版本没变也要重算。
      jest.setSystemTime(new Date(2026, 11, 20, 0, 5, 0));
      wordFreqResult = new Map([['零点后新词', { raw: 2, weighted: 2 }]]);
      await refocus(r);

      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);
      expect(hasText(r, '零点后新词')).toBe(true);
      expect(hasText(r, '晨光')).toBe(false);
    });

    it('屏幕一直聚焦跨过本地零点：未重新聚焦，仅改筛选 / 搜索也会重算新窗口（E03-REQ-05 / INV-4）', async () => {
      jest.setSystemTime(new Date(2026, 11, 19, 23, 50, 0));
      const r = await mountLoaded();
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      // 零点已过，但屏幕一直聚焦：没有 focus / refresh / 重试。
      jest.setSystemTime(new Date(2026, 11, 20, 0, 5, 0));
      wordFreqResult = new Map([['零点后新词', { raw: 2, weighted: 2 }]]);

      // 改时间筛选 → 筛选 effect 做词频新鲜度检查：日键变了 → 重算一次。
      await setTimeFilter(r, 'week');

      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);
      expect(hasText(r, '零点后新词')).toBe(true);
      expect(hasText(r, '晨光')).toBe(false);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1); // 没有重新聚焦 → 不重拉标签

      // 同一新自然日内继续改筛选 / 搜索 → 缓存命中，0 次重算。
      await toggleTag(r, 'tag-a');
      await pressByText(r, '搜索');
      await changeSearch(r, '晨光');
      await advance(300);

      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);
      expect(hasText(r, '零点后新词')).toBe(true);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
    });

    it('词频请求进行中数据版本变了：旧结果不写回，自动对新键 re-ensure 并显示新词（E03-REQ-06）', async () => {
      const first = createDeferred<Map<string, WordCount>>();
      mockedGetWordFrequency.mockImplementationOnce(() => first.promise);

      const r = await mountLoaded();
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      // 词频还没回来 → 词云区域尚未渲染。
      expect(countExact(r, '近 30 天关键词')).toBe(0);
      expect(hasText(r, '旧结果甲')).toBe(true);

      // 请求途中内容被改写（数据版本 +1），新键的结果由后续调用返回。
      dataVersion += 1;
      wordFreqResult = new Map([['新版本词', { raw: 2, weighted: 2 }]]);
      await settleDeferred(first, new Map([['旧请求词', { raw: 2, weighted: 2 }]]));
      await flush();

      // 旧键对应的结果不写回当前状态；自动用新键 re-ensure（第 2 次 getWordFrequency）。
      expect(hasText(r, '旧请求词')).toBe(false);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);
      expect(hasText(r, '新版本词')).toBe(true);
      expect(countExact(r, '近 30 天关键词')).toBe(1);

      // 之后聚焦：当前键已缓存 → 不再重算。
      await refocus(r);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);
      expect(hasText(r, '新版本词')).toBe(true);
    });

    it('并发词频请求去重：词频未返回时下拉刷新不会重复 getWordFrequency', async () => {
      const pendingWordFreq = createDeferred<Map<string, WordCount>>();
      mockedGetWordFrequency.mockImplementationOnce(() => pendingWordFreq.promise);

      const r = await mountLoaded();
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      await pullToRefresh(r);

      expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(2);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1); // 复用进行中的请求

      await settleDeferred(pendingWordFreq, new Map([['晨光', { raw: 2, weighted: 2 }]]));
      await flush();

      expect(hasText(r, '晨光')).toBe(true);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(isRefreshing(r)).toBe(false);
    });

    it('离开再回到回顾岛（组件卸载后重挂载）：同一版本 + 自然日仍命中模块级缓存', async () => {
      const first = await mountLoaded();
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      await act(async () => {
        first.unmount();
      });
      renderer = null;

      const second = await mountLoaded();

      expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(2);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1); // 重挂载后仍命中缓存
      expect(hasText(second, '晨光')).toBe(true);
    });
  });

  describe('错误与重试', () => {
    it('筛选失败：保留旧结果与词云并显示错误卡；重试重新拉结果与标签后清除错误', async () => {
      const r = await mountLoaded();
      expect(hasText(r, '旧结果甲')).toBe(true);

      mockedSearchDiaries.mockRejectedValueOnce(new Error('db down'));
      await setTimeFilter(r, 'week');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to fetch discovery data:',
        expect.any(Error),
      );
      expect(hasText(r, '旧结果甲')).toBe(true); // 旧结果不被清空
      expect(hasText(r, '晨光')).toBe(true); // 词云保留
      expect(text(r)).toContain('回顾岛数据加载失败');
      expect(hasText(r, '重试')).toBe(true);
      expect(isRefreshing(r)).toBe(false);

      // 重试 = 显式刷新：结果 + 标签 + 词频检查（缓存命中 → 0 次）。
      searchResults = [makeDiary('retry', { title: '重试后的结果' })];
      await pressByText(r, '重试');

      expect(mockedSearchDiaries).toHaveBeenCalledTimes(3);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(2);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(hasText(r, '重试后的结果')).toBe(true);
      expect(hasText(r, '旧结果甲')).toBe(false);
      expect(text(r)).not.toContain('回顾岛数据加载失败');
      expect(isRefreshing(r)).toBe(false);
    });

    it('首次加载失败：显示错误卡与空态；重试成功后加载结果（重试入口保留）', async () => {
      mockedSearchDiaries.mockRejectedValueOnce(new Error('init down'));
      const r = await mountLoaded();

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to fetch discovery data:',
        expect.any(Error),
      );
      expect(text(r)).toContain('回顾岛数据加载失败');
      expect(hasText(r, '还没有任何日记')).toBe(true);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      await pressByText(r, '重试');

      expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(2);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1); // 词频首次已成功缓存
      expect(hasText(r, '旧结果甲')).toBe(true);
      expect(text(r)).not.toContain('回顾岛数据加载失败');
    });

    it('词频重算失败：保留旧词云并显示错误卡；重试成功后更新词云（ensure 不缓存失败）', async () => {
      const r = await mountLoaded();
      expect(hasText(r, '晨光')).toBe(true);

      dataVersion += 1;
      mockedGetWordFrequency.mockRejectedValueOnce(new Error('wf down'));
      await refocus(r);

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to fetch discovery data:',
        expect.any(Error),
      );
      expect(text(r)).toContain('回顾岛数据加载失败');
      expect(hasText(r, '晨光')).toBe(true); // 旧词云保留
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);

      wordFreqResult = new Map([['新词', { raw: 2, weighted: 2 }]]);
      await pressByText(r, '重试');

      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(3);
      expect(hasText(r, '新词')).toBe(true);
      expect(hasText(r, '晨光')).toBe(false);
      expect(text(r)).not.toContain('回顾岛数据加载失败');
    });

    it('词频旧键失败 + 请求途中键变化：不吞错，自动对新键 re-ensure；新键失败则显示错误卡并可重试', async () => {
      const r = await mountLoaded();
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);

      // 版本 0 → 1 触发重算（挂起）。
      dataVersion += 1;
      const stale = createDeferred<Map<string, WordCount>>();
      mockedGetWordFrequency.mockImplementationOnce(() => stale.promise);
      await refocus(r);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);

      // 请求未返回时版本又变了（1 → 2）：旧键过期；同时让新键的重算失败。
      dataVersion += 1;
      mockedGetWordFrequency.mockRejectedValueOnce(new Error('new key wf down'));

      await act(async () => {
        stale.reject(new Error('stale wf down'));
        await flushTicks(40);
      });

      // 旧键的失败没有被吞：自动对新键重新 ensure（第 3 次调用），新键失败 → 错误卡。
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(3);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to fetch discovery data:',
        expect.any(Error),
      );
      expect(text(r)).toContain('回顾岛数据加载失败');
      expect(hasText(r, '晨光')).toBe(true); // 旧词云保留

      // 新键重试成功 → 显示新词、清除错误。
      wordFreqResult = new Map([['新键词', { raw: 2, weighted: 2 }]]);
      await pressByText(r, '重试');

      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(4);
      expect(hasText(r, '新键词')).toBe(true);
      expect(hasText(r, '晨光')).toBe(false);
      expect(text(r)).not.toContain('回顾岛数据加载失败');
    });

    it('词频旧键失败但新键成功：错误只跟随当前键，不显示错误卡，词云用新键结果更新', async () => {
      const r = await mountLoaded();

      // 版本 0 → 1 触发重算（挂起）。
      dataVersion += 1;
      const stale = createDeferred<Map<string, WordCount>>();
      mockedGetWordFrequency.mockImplementationOnce(() => stale.promise);
      await refocus(r);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(2);

      // 请求未返回时版本又变了（1 → 2）；新键的默认返回是新词。
      dataVersion += 1;
      wordFreqResult = new Map([['新键词', { raw: 2, weighted: 2 }]]);

      await act(async () => {
        stale.reject(new Error('stale wf down'));
        await flushTicks(40);
      });

      // 旧键失败会记日志，但自动对新键 re-ensure 成功 → 当前键无错误、显示新词。
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(3);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to fetch discovery data:',
        expect.any(Error),
      );
      expect(text(r)).not.toContain('回顾岛数据加载失败');
      expect(hasText(r, '新键词')).toBe(true);
      expect(hasText(r, '晨光')).toBe(false);
    });

    it('标签拉取失败：保留旧标签并显示错误卡；重试成功后更新标签', async () => {
      const r = await mountLoaded();
      expect(hasText(r, '旅行')).toBe(true);

      tagsResult = [TAG_A, { id: 'tag-c', name: '新标签', color: '#2f7d6d', createdAt: BASE_TIME }];
      mockedGetAllTags.mockRejectedValueOnce(new Error('tags down'));
      await refocus(r);

      expect(text(r)).toContain('回顾岛数据加载失败');
      expect(hasText(r, '旅行')).toBe(true);
      expect(hasText(r, '新标签')).toBe(false);

      await pressByText(r, '重试');

      expect(mockedGetAllTags).toHaveBeenCalledTimes(3);
      expect(hasText(r, '新标签')).toBe(true);
      expect(text(r)).not.toContain('回顾岛数据加载失败');
    });
  });

  describe('既有交互不变', () => {
    it('点词云里的词会填入搜索并触发筛选；词频仍走缓存', async () => {
      const r = await mountLoaded();

      await pressWord(r, '晨光');

      const input = findSearchInput(r);
      expect(input).toBeTruthy();
      expect(input?.props.value).toBe('晨光');
      expect(mockedSearchDiaries).toHaveBeenCalledTimes(1); // 防抖窗口内不发请求

      await advance(300);

      expect(mockedSearchDiaries).toHaveBeenCalledTimes(2);
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('晨光', [], 'all', null, null);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(hasText(r, '晨光')).toBe(true);
    });

    it('标签多选按 OR 传参；清空筛选恢复全量且不重拉标签 / 不重算词频', async () => {
      const r = await mountLoaded();

      await toggleTag(r, 'tag-a');
      await toggleTag(r, 'tag-b');
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith(
        '',
        ['tag-a', 'tag-b'],
        'all',
        null,
        null,
      );

      await pressByText(r, '清空筛选');
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', [], 'all', null, null);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
    });

    it('月份筛选仍可用：确定月份后按月份查询、点月份 pill 取消后恢复全量', async () => {
      const r = await mountLoaded();

      // 打开月份选择器 → 确定（默认当前年/月：2026-12）。
      await pressByText(r, '选择月份');
      await pressByText(r, '确定');

      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', [], 'all', null, {
        year: 2026,
        month: 12,
      });
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
      expect(text(r)).toContain('2026年12月');

      // 点月份 pill 取消筛选 → monthFilter 置空。
      await pressMatching(r, (label) => label.includes('月份:') && label.includes('2026年12月'));
      expect(mockedSearchDiaries).toHaveBeenLastCalledWith('', [], 'all', null, null);
      expect(mockedGetAllTags).toHaveBeenCalledTimes(1);
      expect(mockedGetWordFrequency).toHaveBeenCalledTimes(1);
    });
  });
});

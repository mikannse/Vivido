/**
 * E03.1 回顾岛词频缓存 × 真实 database（node:sqlite）集成桥。
 *
 * 不 mock database 模块：真实 createDiary / updateDiary / deleteDiary / saveDraft →
 * 真实 getDiaryDataVersion() → useDiscovery 的 ensureWordFrequency 键失效 →
 * 真实 getWordFrequency() 查询 → 词云更新（E03-REQ-06）。
 * 另验证：
 * - 真实写入后无需重新聚焦，只改筛选的新鲜度检查也会触发重算（E03-REQ-05）；
 * - 屏幕保持聚焦跨过本地零点后改筛选，按真实 30 天窗口重算（旧自然日日记掉出，INV-4）。
 */
import { act } from 'react';
import { create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { DatabaseSync as MockDatabaseSync } from 'node:sqlite';
import type { DiaryEntry } from '../src/types';
import { DiscoveryScreen } from '../src/screens/DiscoveryScreen';
import { FilterChips } from '../src/components/FilterChips';
import { WordCloud } from '../src/components/WordCloud';
import {
  createDiary,
  deleteDiary,
  getDiaryDataVersion,
  initDatabase,
  saveDraft,
  updateDiary,
  type Draft,
} from '../src/services/database';
import { resetDiscoveryWordFrequencyCache } from '../src/hooks/useDiscovery';

type Call = { sql: string; params: unknown[] };

const mockState: { db: MockDatabaseSync | null; calls: Call[] } = {
  db: null,
  calls: [],
};

const mockAdapter = {
  execAsync: async (sql: string) => {
    mockState.calls.push({ sql, params: [] });
    mockState.db!.exec(sql);
  },
  runAsync: async (sql: string, params: unknown[] = []) => {
    mockState.calls.push({ sql, params });
    return mockState.db!.prepare(sql).run(...(params as never[]));
  },
  getAllAsync: async (sql: string, params: unknown[] = []) => {
    mockState.calls.push({ sql, params });
    return mockState
      .db!.prepare(sql)
      .all(...(params as never[]))
      .map((row) => ({ ...row }));
  },
  getFirstAsync: async (sql: string, params: unknown[] = []) => {
    mockState.calls.push({ sql, params });
    const rows = mockState
      .db!.prepare(sql)
      .all(...(params as never[]))
      .map((row) => ({ ...row }));
    return rows[0] ?? null;
  },
  withTransactionAsync: async (fn: () => Promise<void>) => {
    mockState.db!.exec('BEGIN');
    try {
      await fn();
      mockState.db!.exec('COMMIT');
    } catch (error) {
      mockState.db!.exec('ROLLBACK');
      throw error;
    }
  },
  closeAsync: async () => mockState.db?.close(),
};

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => {
    if (!mockState.db) {
      mockState.db = new MockDatabaseSync(':memory:');
    }
    return mockAdapter;
  }),
}));

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};
const mockFocusState = { tick: 0 };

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

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const flushTicks = async (turns = 30): Promise<void> => {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await flushTicks(40);
  });
};

const makeEntry = (
  id: string,
  content: string,
  createdAt: number = new Date(2026, 11, 18, 9, 0, 0).getTime(),
): DiaryEntry => ({
  id,
  title: `标题-${id}`,
  content,
  media: [],
  tags: [],
  createdAt,
  updatedAt: createdAt,
});

const findAllByType = (r: ReactTestRenderer, type: unknown) =>
  r.root.findAll((node) => node.type === type);

const cloudWords = (r: ReactTestRenderer): string[] => {
  const cloud = findAllByType(r, WordCloud)[0];
  if (!cloud) return [];
  const data = cloud.props.data as { word: string }[];
  return data.map((item) => item.word).sort();
};

const contentQueries = (): Call[] =>
  mockState.calls.filter((call) => call.sql.includes('SELECT content FROM diaries'));

const tagListQueries = (): Call[] =>
  mockState.calls.filter((call) => call.sql === 'SELECT * FROM tags ORDER BY name ASC');

const selectTimeFilter = async (
  r: ReactTestRenderer,
  filter: 'all' | 'week' | 'month',
): Promise<void> => {
  const chips = findAllByType(r, FilterChips)[0];
  if (!chips) throw new Error('FilterChips not rendered');
  await act(async () => {
    chips.props.onSelect(filter);
    await flushTicks(40);
  });
};

let renderer: ReactTestRenderer | null = null;
let consoleErrorSpy: jest.SpyInstance;

const mount = async (): Promise<ReactTestRenderer> => {
  const holder: { current: ReactTestRenderer | null } = { current: null };
  await act(async () => {
    holder.current = create(<DiscoveryScreen />);
    await flushTicks(40);
  });
  if (!holder.current) throw new Error('DiscoveryScreen was not rendered');
  renderer = holder.current;
  return holder.current;
};

const refocus = async (r: ReactTestRenderer): Promise<void> => {
  mockFocusState.tick += 1;
  await act(async () => {
    r.update(<DiscoveryScreen />);
    await flushTicks(40);
  });
  await flush();
};

const clearTables = (): void => {
  mockState.db!.exec(
    'DELETE FROM diary_tags; DELETE FROM media; DELETE FROM diaries; DELETE FROM tags; DELETE FROM drafts;',
  );
};

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

beforeAll(async () => {
  jest.useFakeTimers({ doNotFake: ['hrtime'] });
  jest.setSystemTime(new Date(2026, 11, 19, 10, 0, 0));
  await initDatabase();
});

beforeEach(() => {
  clearTables();
  mockState.calls = [];
  resetDiscoveryWordFrequencyCache();
  mockFocusState.tick = 0;
  renderer = null;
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

afterAll(() => {
  jest.useRealTimers();
  mockState.db?.close();
  mockState.db = null;
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('E03.1 回顾岛词频缓存 × 真实 database 集成', () => {
  it('真实写入 → 真实 getDiaryDataVersion → 缓存键失效 → 词云随新建/编辑/删除更新；草稿不重算（E03-REQ-06）', async () => {
    const created = makeEntry('d1', '晨光', new Date(2026, 11, 18, 9, 0, 0).getTime());
    await createDiary(created);
    const versionAfterFirstCreate = getDiaryDataVersion();

    const r = await mount();
    expect(cloudWords(r)).toEqual(['晨光']);
    expect(contentQueries()).toHaveLength(1);
    expect(tagListQueries()).toHaveLength(1);

    // 真实新建：数据版本 +1（真实 reader），内容出现新词「灯塔」。
    await createDiary({
      ...created,
      id: 'd2',
      title: '第二篇',
      content: '灯塔',
      createdAt: new Date(2026, 11, 18, 10, 0, 0).getTime(),
    });
    expect(getDiaryDataVersion()).toBe(versionAfterFirstCreate + 1);

    await refocus(r);
    expect(cloudWords(r)).toEqual(['晨光', '灯塔'].sort());
    expect(contentQueries()).toHaveLength(2); // 新键 → 真实重算一次
    expect(tagListQueries()).toHaveLength(2); // 聚焦重拉标签

    // 改时间筛选：版本 + 自然日未变 → ensure 缓存命中，0 次 content 查询、0 次标签列表重拉。
    await selectTimeFilter(r, 'week');
    expect(contentQueries()).toHaveLength(2);
    expect(tagListQueries()).toHaveLength(2);
    expect(cloudWords(r)).toEqual(['晨光', '灯塔'].sort());

    // 真实编辑：版本 +1 → 聚焦后词云换成新词。
    await updateDiary({
      ...created,
      content: '雪山',
      updatedAt: new Date(2026, 11, 19, 10, 0, 0).getTime(),
    });
    await refocus(r);
    expect(cloudWords(r)).toEqual(['灯塔', '雪山'].sort());
    expect(contentQueries()).toHaveLength(3);

    // 真实删除：版本 +1 → 「灯塔」从词云消失。
    await deleteDiary('d2');
    await refocus(r);
    expect(cloudWords(r)).toEqual(['雪山']);
    expect(contentQueries()).toHaveLength(4);

    // 草稿保存不 bump 版本 → 再次聚焦仍命中当前键缓存，不重算。
    const draft: Draft = {
      id: 'draft-1',
      diaryId: null,
      title: '草稿标题',
      content: '草稿里的词不算',
      date: '2026-12-19',
      media: [],
      tags: [],
      updatedAt: new Date(2026, 11, 19, 10, 0, 0).getTime(),
    };
    const versionBeforeDraft = getDiaryDataVersion();
    await saveDraft(draft);
    expect(getDiaryDataVersion()).toBe(versionBeforeDraft);

    await refocus(r);
    expect(contentQueries()).toHaveLength(4);
    expect(cloudWords(r)).toEqual(['雪山']);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('真实写入后不重新聚焦：只改筛选的新鲜度检查也会发现新版本并重算词频（E03-REQ-05/06）', async () => {
    await createDiary(makeEntry('d1', '晨光'));
    const r = await mount();
    expect(cloudWords(r)).toEqual(['晨光']);
    expect(contentQueries()).toHaveLength(1);
    expect(tagListQueries()).toHaveLength(1);

    // 屏幕保持聚焦时真实新建第二篇：版本 +1，但不 focus / refresh。
    await createDiary(makeEntry('d2', '灯塔'));
    expect(contentQueries()).toHaveLength(1);

    await selectTimeFilter(r, 'week');

    // 筛选 effect 里的 ensure 发现键过期 → 真实重算一次；标签仍然不随筛选重拉。
    expect(contentQueries()).toHaveLength(2);
    expect(cloudWords(r)).toEqual(['晨光', '灯塔'].sort());
    expect(tagListQueries()).toHaveLength(1);

    // 同一版本再改筛选 → 缓存命中。
    await selectTimeFilter(r, 'month');
    expect(contentQueries()).toHaveLength(2);
  });

  it('真实 30 天窗口 + 聚焦跨零点：改筛选按新窗口重算，旧自然日日记掉出词云（INV-4 / E03-REQ-05）', async () => {
    jest.setSystemTime(new Date(2026, 11, 19, 23, 50, 0));
    // 11-19 09:00（19 日窗口的起点 11-19 00:00 之内）与 12-19 09:00 各一篇。
    await createDiary(makeEntry('old-day', '边界', new Date(2026, 10, 19, 9, 0, 0).getTime()));
    await createDiary(makeEntry('today', '晨光', new Date(2026, 11, 19, 9, 0, 0).getTime()));

    const r = await mount();
    expect(cloudWords(r)).toEqual(['晨光', '边界'].sort());
    expect(contentQueries()).toHaveLength(1);
    expect(tagListQueries()).toHaveLength(1);

    // 屏幕保持聚焦跨过零点（没有 focus / refresh）。
    jest.setSystemTime(new Date(2026, 11, 20, 0, 5, 0));

    // 改筛选 → ensure 发现日键变化 → 按新窗口 [11-20 00:00, 12-20 23:59:59.999] 重算：
    // 11-19 的「边界」日记掉出，只有 12-19 的「晨光」还在窗口内。
    await selectTimeFilter(r, 'week');

    expect(contentQueries()).toHaveLength(2);
    expect(cloudWords(r)).toEqual(['晨光']);
    expect(tagListQueries()).toHaveLength(1); // 没有重新聚焦 → 标签不重拉

    // 新自然日内继续改筛选 → 缓存命中，不再重算。
    await selectTimeFilter(r, 'month');
    expect(contentQueries()).toHaveLength(2);
  });
});

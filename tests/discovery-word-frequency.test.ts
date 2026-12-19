/**
 * E03.1 回顾岛词频口径与查询计数（SQL 层，真实 database.ts SQL + node:sqlite 内存库）。
 *
 * 覆盖：
 * - INV-4 / E03-REQ-08：getWordFrequency() 只看「近 30 天全部日记」，
 *   不再接受/应用搜索词、标签、时间、日期、月份筛选；边界按本地自然日对齐：
 *   起点 = now 往前 30 天所在本地自然日 00:00，终点 = now 所在本地自然日 23:59:59.999。
 * - E03-REQ-06：新建/编辑/删除/导入后词频反映新内容，数据版本同步 +1；草稿写入不 bump。
 * - INV-5：筛选变更的 SQL 调用 5（search 3 + tags 1 + word-freq 1）→ 3（只 search），
 *   以及词频重算耗时的 before → after 复测（同 500 篇 seed / 真实 getWordFrequency）。
 */
import { DatabaseSync as MockDatabaseSync } from 'node:sqlite';
import type { DiaryEntry, Tag } from '../src/types';
import { buildWordCloudData, type WordCount } from '../src/utils/wordcloud';
import {
  createDiary,
  deleteDiary,
  getAllTags,
  getDiaryDataVersion,
  getWordFrequency,
  getWordFrequencyWindow,
  initDatabase,
  replaceAllData,
  saveDraft,
  searchDiaries,
  updateDiary,
  type Draft,
} from '../src/services/database';

type Call = { sql: string; params: unknown[]; rows?: number };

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
    const call: Call = { sql, params };
    mockState.calls.push(call);
    const rows = mockState
      .db!.prepare(sql)
      .all(...(params as never[]))
      .map((row) => ({ ...row }));
    call.rows = rows.length;
    return rows;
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

// 固定本地时间：2026-12-19 10:00（Asia/Shanghai 测试机本地时区）。
const NOW = new Date(2026, 11, 19, 10, 0, 0).getTime();
// 「近 30 天」起点：now - 30 天所在本地自然日 00:00 → 2026-11-19 00:00。
const WINDOW_START = new Date(2026, 10, 19, 0, 0, 0, 0).getTime();
// 窗口终点 = now 所在本地自然日 23:59:59.999（窗口按日对齐，与按日缓存键一致）。
const WINDOW_END = new Date(2026, 11, 19, 23, 59, 59, 999).getTime();
const NEXT_DAY_START = new Date(2026, 11, 20, 0, 0, 0, 0).getTime();

const insertDiary = (
  id: string,
  title: string,
  content: string,
  createdAt: number,
  updatedAt: number = createdAt,
): void => {
  mockState
    .db!.prepare(
      'INSERT INTO diaries (id, title, content, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, title, content, createdAt, updatedAt);
};

const insertTag = (id: string, name: string): void => {
  mockState
    .db!.prepare('INSERT INTO tags (id, name, color, createdAt) VALUES (?, ?, ?, ?)')
    .run(id, name, '#c47030', NOW);
};

const linkTag = (diaryId: string, tagId: string): void => {
  mockState
    .db!.prepare('INSERT INTO diary_tags (diaryId, tagId) VALUES (?, ?)')
    .run(diaryId, tagId);
};

const clearTables = (): void => {
  mockState.db!.exec(
    'DELETE FROM diary_tags; DELETE FROM media; DELETE FROM diaries; DELETE FROM tags; DELETE FROM drafts;',
  );
};

const sortedKeys = (map: Map<string, WordCount>): string[] => Array.from(map.keys()).sort();

/** 与 evidence/baseline-metrics.md 相同的 500 篇 / 20 篇带媒体 / 4 标签数据集。 */
const seedBaselineDataset = (): void => {
  const contents = [
    '今天去公园散步，湖边的柳树发了新芽，心情很好。',
    '和朋友一起吃火锅，聊了很多过去的事情，觉得时间过得很快。',
    '下雨天在家看书，喝了一杯热茶，安静地听窗外的雨声。',
    '早起跑步五公里，太阳刚刚升起，城市的街道还很安静。',
    '整理旧照片，想起旅行时看过的海和山，心里很温暖。',
  ];
  const insertMedia = mockState.db!.prepare(
    'INSERT INTO media (id, diaryId, type, uri, thumbnail, position) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (let t = 0; t < 4; t += 1) {
    insertTag(`tag-${t}`, `标签${t}`);
  }
  for (let i = 0; i < 500; i += 1) {
    const created = NOW - i * 30 * 60 * 1000;
    insertDiary(
      `diary-${i}`,
      `第${i}篇日记`,
      contents[i % contents.length] + contents[(i + 1) % contents.length],
      created,
    );
    if (i < 20) {
      for (let j = 0; j < 12; j += 1) {
        insertMedia.run(
          `media-${i}-${j}`,
          `diary-${i}`,
          j % 2 ? 'image' : 'video',
          `file:///media/${i}-${j}.bin`,
          null,
          j,
        );
      }
    }
    if (i < 60) {
      linkTag(`diary-${i}`, `tag-${i % 4}`);
    }
  }
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

beforeAll(async () => {
  jest.useFakeTimers({ doNotFake: ['hrtime', 'performance'] });
  jest.setSystemTime(new Date(2026, 11, 19, 10, 0, 0));
  await initDatabase();
});

beforeEach(() => {
  clearTables();
  mockState.calls = [];
});

afterAll(() => {
  jest.useRealTimers();
  mockState.db?.close();
  mockState.db = null;
});

describe('getWordFrequencyWindow — 近 30 天窗口边界（INV-4）', () => {
  it('起点 = now 往前 30 天所在本地自然日 00:00；终点 = 当天本地自然日 23:59:59.999', () => {
    const now = new Date(2026, 11, 19, 10, 30, 15, 250);
    expect(getWordFrequencyWindow(now)).toEqual({
      start: new Date(2026, 10, 19, 0, 0, 0, 0).getTime(),
      end: new Date(2026, 11, 19, 23, 59, 59, 999).getTime(),
    });
  });

  it('窗口是本地自然日的纯函数：同一天任何时刻相同、次日整体后移（与按日缓存键一致）', () => {
    const morning = getWordFrequencyWindow(new Date(2026, 11, 19, 0, 0, 0, 0));
    const evening = getWordFrequencyWindow(new Date(2026, 11, 19, 23, 59, 59, 999));
    expect(morning).toEqual(evening);
    expect(evening).toEqual({ start: WINDOW_START, end: WINDOW_END });

    const nextDay = getWordFrequencyWindow(new Date(2026, 11, 20, 0, 0, 0, 0));
    expect(nextDay).toEqual({
      start: new Date(2026, 10, 20, 0, 0, 0, 0).getTime(),
      end: new Date(2026, 11, 20, 23, 59, 59, 999).getTime(),
    });
    expect(nextDay.start).toBeGreaterThan(evening.start);
  });

  it('跨月用毫秒减法，不受 setMonth 回滚影响；跨年同样成立', () => {
    // 2026-03-01 - 30 天 = 2026-01-30（2026 非闰年，2 月 28 天）
    const march = getWordFrequencyWindow(new Date(2026, 2, 1, 9, 0, 0));
    expect(new Date(march.start).getMonth()).toBe(0);
    expect(new Date(march.start).getDate()).toBe(30);

    // 2027-01-01 09:00 - 30 天 = 2026-12-02 09:00 → 本地 00:00
    const newYear = getWordFrequencyWindow(new Date(2027, 0, 1, 9, 0, 0));
    expect(new Date(newYear.start).getFullYear()).toBe(2026);
    expect(new Date(newYear.start).getMonth()).toBe(11);
    expect(new Date(newYear.start).getDate()).toBe(2);
    expect(newYear.end).toBe(new Date(2027, 0, 1, 23, 59, 59, 999).getTime());
  });
});

describe('getWordFrequency — 「近 30 天全部日记」口径（INV-4 / E03-REQ-08）', () => {
  it('只统计窗口内日记：起点前 1ms 与次日 00:00 排除，起点、now 与当天 23:59:59.999 计入', async () => {
    insertDiary('old', '旧', '旧诗', WINDOW_START - 1);
    insertDiary('boundary', '边界', '边界', WINDOW_START);
    insertDiary('inside', '今天', '晨光', NOW);
    insertDiary('end-boundary', '晚', '晚风', WINDOW_END);
    insertDiary('future', '未来', '山风', NEXT_DAY_START);

    const result = await getWordFrequency();

    expect(sortedKeys(result)).toEqual(['晨光', '晚风', '边界'].sort());
    expect(result.get('边界')?.raw).toBe(1);
    expect(result.get('晨光')?.raw).toBe(1);
    expect(result.get('晚风')?.raw).toBe(1);
  });

  it('不接受筛选参数：即使传入旧搜索/标签/时间/日期/月份参数，结果仍是窗口内全部日记', async () => {
    // inside 命中搜索词「公园」、带 tag-a、在最近一周内；boundary 不命中任何旧筛选条件。
    insertDiary('inside', '公园晨光', '晨光', new Date(2026, 11, 10, 9, 0, 0).getTime());
    insertDiary('boundary', '山风', '山风', new Date(2026, 10, 20, 9, 0, 0).getTime());
    insertTag('tag-a', '旅行');
    linkTag('inside', 'tag-a');

    const unfiltered = await getWordFrequency();

    type LegacyWordFrequency = (...args: unknown[]) => Promise<Map<string, WordCount>>;
    const calledWithLegacyFilters = await (getWordFrequency as unknown as LegacyWordFrequency)(
      '公园',
      ['tag-a'],
      'week',
      '2026-12-10',
      { year: 2026, month: 11 },
    );

    expect(getWordFrequency).toHaveLength(0);
    expect(sortedKeys(unfiltered)).toEqual(['山风', '晨光'].sort());
    expect(sortedKeys(calledWithLegacyFilters)).toEqual(sortedKeys(unfiltered));
  });

  it('SQL 只按 createdAt 窗口过滤，不带 LIKE / diary_tags / 时间筛选条件', async () => {
    insertDiary('inside', '公园晨光', '晨光', new Date(2026, 11, 10, 9, 0, 0).getTime());
    insertTag('tag-a', '旅行');
    linkTag('inside', 'tag-a');
    mockState.calls = [];

    await getWordFrequency();

    expect(mockState.calls).toHaveLength(1);
    const [{ sql, params }] = mockState.calls;
    expect(sql).toBe('SELECT content FROM diaries WHERE createdAt >= ? AND createdAt <= ?');
    expect(sql).not.toContain('LIKE');
    expect(sql).not.toContain('diary_tags');
    expect(params).toEqual([WINDOW_START, WINDOW_END]);
  });
});

describe('E03-REQ-06 — 内容变化后词频更新，草稿不算内容变化', () => {
  const entry = (id: string, content: string, at: number): DiaryEntry => ({
    id,
    title: '日记',
    content,
    media: [],
    tags: [],
    createdAt: at,
    updatedAt: at,
  });

  it('新建/编辑/删除/导入后词频反映新内容，且数据版本每次 +1；saveDraft 不 bump', async () => {
    const startVersion = getDiaryDataVersion();

    await createDiary(entry('d1', '晨光', new Date(2026, 11, 18, 9, 0, 0).getTime()));
    expect(getDiaryDataVersion()).toBe(startVersion + 1);
    expect(sortedKeys(await getWordFrequency())).toEqual(['晨光']);

    await updateDiary({
      ...entry('d1', '灯塔', new Date(2026, 11, 18, 9, 0, 0).getTime()),
      updatedAt: NOW,
    });
    expect(getDiaryDataVersion()).toBe(startVersion + 2);
    expect(sortedKeys(await getWordFrequency())).toEqual(['灯塔']);

    await deleteDiary('d1');
    expect(getDiaryDataVersion()).toBe(startVersion + 3);
    expect((await getWordFrequency()).size).toBe(0);

    const imported: DiaryEntry = entry('d2', '雪山', new Date(2026, 11, 1, 9, 0, 0).getTime());
    const importedTag: Tag = { id: 'tag-imported', name: '导入', color: '#2f7d6d', createdAt: NOW };
    await replaceAllData([imported], [importedTag]);
    expect(getDiaryDataVersion()).toBe(startVersion + 4);
    expect(sortedKeys(await getWordFrequency())).toEqual(['雪山']);

    const draft: Draft = {
      id: 'draft-1',
      diaryId: null,
      title: '草稿标题',
      content: '草稿内容里的词不算',
      date: '2026-12-19',
      media: [],
      tags: [],
      updatedAt: NOW,
    };
    await saveDraft(draft);
    expect(getDiaryDataVersion()).toBe(startVersion + 4);
    expect(sortedKeys(await getWordFrequency())).toEqual(['雪山']);
  });
});

describe('INV-5 — 筛选变更查询计数 before → after（同数据集 500 篇）', () => {
  it('筛选变化：初始加载 5 次 SQL → 只重查结果 3 次 SQL；词频/标签不再随筛选重查', async () => {
    seedBaselineDataset();

    // 初始进入（新路径：search + tags + word-freq ensure 各一次）→ 3 + 1 + 1 = 5 次 SQL。
    mockState.calls = [];
    await Promise.all([
      searchDiaries('公园', [], 'month', null, null),
      getAllTags(),
      getWordFrequency(),
    ]);
    const initialCalls = mockState.calls.length;

    // 改筛选（如 month → week）：只跑 searchDiaries（diaries + media + tags = 3 次 SQL）。
    mockState.calls = [];
    const filtered = await searchDiaries('公园', [], 'week', null, null);
    const filterCalls = mockState.calls.length;

    expect(initialCalls).toBe(5);
    expect(filterCalls).toBe(3);
    expect(filtered.length).toBeGreaterThan(0);

    // 计时：与基线同口径（5 次查询的 Promise.all），复测后只跑筛选结果查询。
    const baselineLikeTimes: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      mockState.calls = [];
      const start = process.hrtime.bigint();
      await Promise.all([
        searchDiaries('公园', [], 'month', null, null),
        getAllTags(),
        getWordFrequency(),
      ]);
      baselineLikeTimes.push(Number(process.hrtime.bigint() - start) / 1e6);
    }

    const filterTimes: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      mockState.calls = [];
      const start = process.hrtime.bigint();
      await searchDiaries('公园', [], 'month', null, null);
      filterTimes.push(Number(process.hrtime.bigint() - start) / 1e6);
    }

    console.log(
      `[E03.1 after] filter change: SQL ${filterCalls} (baseline 5 = 3 search + 1 tags + 1 word-freq), ` +
        `tag calls 0 (baseline 1), word-freq calls 0 (baseline 1), results ${filtered.length}`,
    );
    console.log(
      `[E03.1 after] filter→results median ms (5 runs): ${median(filterTimes).toFixed(2)} ` +
        `(baseline 2.00 ms over 5 queries); full 5-query combo median: ${median(baselineLikeTimes).toFixed(2)} ms`,
    );

    // ---- 词频重算耗时 before → after（同 500 篇 seed / 真实 getWordFrequency）----
    // 基线证据：`wordFrequency only 0.00 ms | rows fetched: [200]` —— performance.now() 单次、
    // toFixed(2)，0.00 只是 0.01ms 显示精度的下限（并非真的 0 耗时），且基线查询被筛选到 200 行。
    await getWordFrequency(); // warm
    const wordOnlyTimes: number[] = [];
    let wordRows = 0;
    for (let i = 0; i < 25; i += 1) {
      mockState.calls = [];
      const start = process.hrtime.bigint();
      await getWordFrequency();
      wordOnlyTimes.push(Number(process.hrtime.bigint() - start) / 1e6);
      wordRows = mockState.calls[0]?.rows ?? 0;
    }
    expect(wordRows).toBe(500); // 全量口径：窗口内 500 篇（基线按筛选只读 200 行）

    // hook 的 ensure 重算实际做两步：getWordFrequency() → buildWordCloudData()（Top 20 + level）。
    const recomputeTimes: number[] = [];
    for (let i = 0; i < 25; i += 1) {
      const start = process.hrtime.bigint();
      buildWordCloudData(await getWordFrequency());
      recomputeTimes.push(Number(process.hrtime.bigint() - start) / 1e6);
    }

    console.log(
      `[E03.1 after] wordFrequency only median ms (25 runs, ${wordRows} rows): ${median(wordOnlyTimes).toFixed(3)} ` +
        `(baseline: 0.00 ms single run via performance.now().toFixed(2), 200 rows — below timer display precision)`,
    );
    console.log(
      `[E03.1 after] hook recompute path (getWordFrequency + buildWordCloudData) median ms (25 runs): ` +
        `${median(recomputeTimes).toFixed(3)} ms`,
    );

    // 计数是主信号；时间只做同机相对记录（阈值宽松，避免环境抖动误报）。
    expect(filterCalls).toBeLessThan(initialCalls);
    expect(median(filterTimes)).toBeLessThan(200);
    expect(median(recomputeTimes)).toBeLessThan(200);
  });
});

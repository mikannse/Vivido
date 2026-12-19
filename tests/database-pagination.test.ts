/**
 * E03.2 首页翻页查询瘦身：不再统计总数，媒体只取前十条。
 *
 * 用 node:sqlite 的内存库跑真实 database.ts SQL（与基线测量同口径），
 * 只 mock expo-sqlite；在 adapter 上记录每次 SQL 的文本、参数与返回行数，
 * 因此「COUNT 消失」「DB 只返回 10 条/篇」「按 position, rowid 排序」都是
 * 对真实 SQL 行为的观察，而不是对 JS 结果的转述。
 */
import { DatabaseSync as MockDatabaseSync } from 'node:sqlite';
import type { DiaryEntry, Tag } from '../src/types';
import { getDiariesPaginated, initDatabase } from '../src/services/database';

type Call = {
  method: string;
  sql: string;
  params: unknown[];
  rows: number;
  result: unknown[];
};

const mockState: {
  db: MockDatabaseSync | null;
  calls: Call[];
  failIfSqlIncludes: string | null;
} = {
  db: null,
  calls: [],
  failIfSqlIncludes: null,
};

const record = (call: Call): void => {
  mockState.calls.push(call);
};

const mockAdapter = {
  execAsync: async (sql: string) => {
    record({ method: 'execAsync', sql, params: [], rows: 0, result: [] });
    mockState.db!.exec(sql);
  },
  runAsync: async (sql: string, params: unknown[] = []) => {
    record({ method: 'runAsync', sql, params, rows: 0, result: [] });
    return mockState.db!.prepare(sql).run(...(params as never[]));
  },
  getAllAsync: async (sql: string, params: unknown[] = []) => {
    if (mockState.failIfSqlIncludes && sql.includes(mockState.failIfSqlIncludes)) {
      mockState.failIfSqlIncludes = null;
      throw new Error('mock db failure');
    }
    const rows = mockState
      .db!.prepare(sql)
      .all(...(params as never[]))
      .map((row) => ({ ...row }));
    record({ method: 'getAllAsync', sql, params, rows: rows.length, result: rows });
    return rows;
  },
  getFirstAsync: async (sql: string, params: unknown[] = []) => {
    if (mockState.failIfSqlIncludes && sql.includes(mockState.failIfSqlIncludes)) {
      mockState.failIfSqlIncludes = null;
      throw new Error('mock db failure');
    }
    const rows = mockState
      .db!.prepare(sql)
      .all(...(params as never[]))
      .map((row) => ({ ...row }));
    record({ method: 'getFirstAsync', sql, params, rows: rows.length, result: rows });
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

const NOW = 1_760_000_000_000;

const TAGS: Tag[] = Array.from({ length: 4 }, (_, index) => ({
  id: `tag-${index}`,
  name: `标签${index}`,
  color: '#c47030',
  createdAt: NOW,
}));

const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

/**
 * 直接往内存库塞数据（不走业务写路径，也不产生 adapter 调用记录）。
 * `mediaPositions` 的顺序即插入顺序 = rowid 顺序；position 可以重复以测 tie-break。
 */
const seedDiary = (
  index: number,
  options: { mediaPositions?: number[]; tags?: Tag[]; createdAt?: number } = {},
): void => {
  const raw = mockState.db!;
  const createdAt = options.createdAt ?? NOW - index * 60_000;

  raw
    .prepare(
      'INSERT INTO diaries (id, title, content, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
    )
    .run(`diary-${index}`, `第${index}篇日记`, `第${index}篇正文`, createdAt, createdAt);

  const insertMedia = raw.prepare(
    'INSERT INTO media (id, diaryId, type, uri, thumbnail, position) VALUES (?, ?, ?, ?, ?, ?)',
  );
  (options.mediaPositions ?? []).forEach((position, order) => {
    insertMedia.run(
      `media-${index}-${order}`,
      `diary-${index}`,
      order % 2 === 0 ? 'image' : 'video',
      `file:///media/${index}-${order}.jpg`,
      null,
      position,
    );
  });

  const insertTag = raw.prepare(
    'INSERT OR IGNORE INTO tags (id, name, color, createdAt) VALUES (?, ?, ?, ?)',
  );
  const insertLink = raw.prepare('INSERT OR IGNORE INTO diary_tags (diaryId, tagId) VALUES (?, ?)');
  for (const tag of options.tags ?? []) {
    insertTag.run(tag.id, tag.name, tag.color, tag.createdAt);
    insertLink.run(`diary-${index}`, tag.id);
  }
};

/** 20 篇日记，每篇 12 条媒体 + 1 个标签（4 个标签轮流）。 */
const seedTwentyByTwelve = (): void => {
  for (let i = 0; i < 20; i += 1) {
    seedDiary(i, { mediaPositions: range(12), tags: [TAGS[i % TAGS.length]] });
  }
};

/** 45 篇日记，每篇 12 条媒体 + 1 个标签，用来测 limit/offset 边界。 */
const seedFortyFive = (): void => {
  for (let i = 0; i < 45; i += 1) {
    seedDiary(i, { mediaPositions: range(12), tags: [TAGS[i % TAGS.length]] });
  }
};

const clearTables = (): void => {
  mockState.db!.exec(
    'DELETE FROM diary_tags; DELETE FROM media; DELETE FROM diaries; DELETE FROM tags; DELETE FROM drafts;',
  );
};

/** 取出本次调用里「媒体查询」的记录（SQL 含 CTE 名 ranked_media）。 */
const mediaCallOf = (calls: Call[]): Call => {
  const mediaCalls = calls.filter((call) => call.sql.includes('ranked_media'));
  expect(mediaCalls).toHaveLength(1);
  return mediaCalls[0];
};

/** 媒体查询返回的行按 diaryId 分组计数。 */
const mediaRowCounts = (call: Call): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const row of call.result as { diaryId: string }[]) {
    counts.set(row.diaryId, (counts.get(row.diaryId) ?? 0) + 1);
  }
  return counts;
};

const idsOf = (diaries: DiaryEntry[]): string[] => diaries.map((diary) => diary.id);

let consoleErrorSpy: jest.SpyInstance;

beforeAll(async () => {
  await initDatabase();
});

beforeEach(() => {
  clearTables();
  mockState.calls = [];
  mockState.failIfSqlIncludes = null;
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
});

afterAll(() => {
  mockState.db?.close();
  mockState.db = null;
});

describe('getDiariesPaginated — 去掉 COUNT，一次翻页 3 条 SQL（E03-REQ-09）', () => {
  it('20 篇 × 12 媒体：3 次 SQL、0 次 COUNT(*)、DB 只返回 200 条媒体（每篇 10 条）', async () => {
    seedTwentyByTwelve();

    // 表里确有 240 条媒体，确认下面观察到的 200 是查询裁剪的结果。
    const rawMediaCount = mockState.db!.prepare('SELECT COUNT(*) AS count FROM media').get() as {
      count: number;
    };
    expect(rawMediaCount.count).toBe(240);

    mockState.calls = [];
    const page = await getDiariesPaginated(20, 0);
    const calls = mockState.calls;

    // 3 条 SQL：日记页、标签、媒体；没有 COUNT(*)，也没有别的查询。
    expect(calls).toHaveLength(3);
    expect(calls.every((call) => call.method === 'getAllAsync')).toBe(true);
    expect(calls.some((call) => /COUNT\s*\(\s*\*\s*\)/i.test(call.sql))).toBe(false);

    const [diaryCall, tagCall, mediaCall] = calls;
    expect(diaryCall.sql).toContain('FROM diaries ORDER BY createdAt DESC LIMIT ? OFFSET ?');
    expect(diaryCall.params).toEqual([20, 0]);
    expect(tagCall.sql).toContain('FROM tags t');
    expect(mediaCall.sql).toContain('ROW_NUMBER() OVER');
    expect(mediaCall.sql).toContain('WHERE rowNum <= ?');

    // 返回值只有 diaries：total 已随 COUNT 一起移除。
    expect(Object.keys(page)).toEqual(['diaries']);
    expect('total' in page).toBe(false);
    expect(page.diaries).toHaveLength(20);

    // 适配器真正拿到的媒体行：20 篇 × 10 = 200，每篇都不超过 10（不再是 240 / 12）。
    expect(mediaCall.rows).toBe(200);
    const perDiary = mediaRowCounts(mediaCall);
    expect(perDiary.size).toBe(20);
    for (const count of perDiary.values()) {
      expect(count).toBe(10);
    }

    // 返回结果仍是每篇前 10 条，顺序为 position 0..9。
    for (let i = 0; i < 20; i += 1) {
      const diary = page.diaries.find((entry) => entry.id === `diary-${i}`);
      expect(diary).toBeDefined();
      expect(diary!.media.map((media) => media.id)).toEqual(
        range(10).map((order) => `media-${i}-${order}`),
      );
    }
  });
});

describe('getDiariesPaginated — 标签与有序媒体保持完整（E03-REQ-11）', () => {
  it('媒体按 position ASC, rowid ASC 排序；position 相同的按插入顺序（rowid）', async () => {
    // 插入顺序（rowid 升序）对应 position：2, 0, 1, 0。
    seedDiary(0, {
      mediaPositions: [2, 0, 1, 0],
      tags: [TAGS[0], TAGS[2]],
    });

    mockState.calls = [];
    const page = await getDiariesPaginated(20, 0);

    // DB 返回的行顺序已经是 diaryId ASC, position ASC, mediaRowId ASC：
    // position 0 的 order 1 (rowid 2) 在 order 3 (rowid 4) 之前，然后 position 1、2。
    const mediaCall = mediaCallOf(mockState.calls);
    expect((mediaCall.result as { id: string }[]).map((row) => row.id)).toEqual([
      'media-0-1',
      'media-0-3',
      'media-0-2',
      'media-0-0',
    ]);

    // JS 结果保持同样的顺序，不靠 JS 再排序。
    expect(page.diaries[0].media.map((media) => media.id)).toEqual([
      'media-0-1',
      'media-0-3',
      'media-0-2',
      'media-0-0',
    ]);
    expect(page.diaries[0].media.map((media) => media.position)).toEqual([0, 0, 1, 2]);
    // 媒体字段完整（rowid/rowNum 等内部列不外泄）。
    expect(Object.keys(page.diaries[0].media[0]).sort()).toEqual(
      ['id', 'position', 'thumbnail', 'type', 'uri'].sort(),
    );

    // 标签完整、内容不变（数量少，顺序沿用原 getTagsForDiaries 的行为）。
    expect(page.diaries[0].tags).toEqual([TAGS[0], TAGS[2]]);
  });

  it('少于 10 条媒体的日记保持原样；无媒体/无标签的日记仍是空数组', async () => {
    seedDiary(0, { mediaPositions: [0, 1, 2], tags: [TAGS[1]] });
    seedDiary(1, { mediaPositions: [], tags: [] });
    seedDiary(2, { mediaPositions: range(10), tags: [TAGS[3]] });
    seedDiary(3, { mediaPositions: range(11), tags: [] });

    mockState.calls = [];
    const page = await getDiariesPaginated(20, 0);

    const byId = new Map(page.diaries.map((diary) => [diary.id, diary]));
    expect(byId.get('diary-0')!.media.map((media) => media.id)).toEqual([
      'media-0-0',
      'media-0-1',
      'media-0-2',
    ]);
    expect(byId.get('diary-0')!.tags).toEqual([TAGS[1]]);
    expect(byId.get('diary-1')!.media).toEqual([]);
    expect(byId.get('diary-1')!.tags).toEqual([]);
    expect(byId.get('diary-2')!.media).toHaveLength(10);
    expect(byId.get('diary-3')!.media).toHaveLength(10);

    // 其它日记的存在不会改变某篇的结果；DB 只多裁掉了 diary-3 的第 11 条。
    const mediaCall = mediaCallOf(mockState.calls);
    expect(mediaCall.rows).toBe(3 + 0 + 10 + 10);
    expect(mediaRowCounts(mediaCall).get('diary-3')).toBe(10);

    // 日记自身字段（title/content/createdAt/updatedAt）原样保留。
    expect(byId.get('diary-0')).toMatchObject({
      title: '第0篇日记',
      content: '第0篇正文',
      createdAt: NOW,
      updatedAt: NOW,
    });
  });
});

describe('getDiariesPaginated — limit/offset 分页与空页边界', () => {
  it('limit 20、offset 0/20/40 取到同一批行；offset 60 之后为空且不查标签/媒体', async () => {
    seedFortyFive();

    mockState.calls = [];
    const first = await getDiariesPaginated(20, 0);
    expect(idsOf(first.diaries)).toEqual(range(20).map((i) => `diary-${i}`));
    expect(mockState.calls).toHaveLength(3);
    expect(mediaCallOf(mockState.calls).rows).toBe(200);

    mockState.calls = [];
    const second = await getDiariesPaginated(20, 20);
    expect(idsOf(second.diaries)).toEqual(range(20).map((i) => `diary-${i + 20}`));
    expect(mockState.calls).toHaveLength(3);
    expect(mediaCallOf(mockState.calls).rows).toBe(200);
    // 首页与第二页没有交集，顺序仍按 createdAt DESC。
    expect(idsOf(first.diaries).filter((id) => idsOf(second.diaries).includes(id))).toEqual([]);

    mockState.calls = [];
    const last = await getDiariesPaginated(20, 40);
    expect(idsOf(last.diaries)).toEqual(range(5).map((i) => `diary-${i + 40}`));
    expect(last.diaries.every((diary) => diary.media.length === 10)).toBe(true);
    expect(mockState.calls).toHaveLength(3);
    expect(mediaCallOf(mockState.calls).rows).toBe(50);

    // 越过末尾：只有 1 条日记页查询，不查标签也不查媒体。
    mockState.calls = [];
    const beyond = await getDiariesPaginated(20, 60);
    expect(beyond).toEqual({ diaries: [] });
    expect(mockState.calls).toHaveLength(1);
    expect(mockState.calls[0].sql).toContain('FROM diaries ORDER BY createdAt DESC');
    expect(mockState.calls[0].params).toEqual([20, 60]);
  });

  it('空库：返回 { diaries: [] }，只执行 1 条 SQL，无标签/媒体查询', async () => {
    mockState.calls = [];
    const page = await getDiariesPaginated(20, 0);

    expect(page).toEqual({ diaries: [] });
    expect(mockState.calls).toHaveLength(1);
    expect(mockState.calls[0].params).toEqual([20, 0]);
    expect(mockState.calls.some((call) => call.sql.includes('ranked_media'))).toBe(false);
    expect(mockState.calls.some((call) => call.sql.includes('FROM tags'))).toBe(false);
  });
});

describe('getDiariesPaginated — mediaLimitPerDiary 的上限与下限', () => {
  it('传入 50 仍只取 10 条/篇（SQL 绑定值被夹到 10）', async () => {
    seedTwentyByTwelve();

    mockState.calls = [];
    const page = await getDiariesPaginated(20, 0, 50);
    const mediaCall = mediaCallOf(mockState.calls);

    expect(mediaCall.params[mediaCall.params.length - 1]).toBe(10);
    expect(mediaCall.rows).toBe(200);
    expect(Math.max(...mediaRowCounts(mediaCall).values())).toBe(10);
    expect(page.diaries.every((diary) => diary.media.length === 10)).toBe(true);
    expect(page.diaries[0].media.map((media) => media.id)).toEqual(
      range(10).map((order) => `media-0-${order}`),
    );
  });

  it('传入 3 时只取每篇前 3 条，顺序仍为 position, rowid', async () => {
    seedTwentyByTwelve();

    mockState.calls = [];
    const page = await getDiariesPaginated(20, 0, 3);
    const mediaCall = mediaCallOf(mockState.calls);

    expect(mediaCall.params[mediaCall.params.length - 1]).toBe(3);
    expect(mediaCall.rows).toBe(60);
    expect(page.diaries.every((diary) => diary.media.length === 3)).toBe(true);
    expect(page.diaries[0].media.map((media) => media.id)).toEqual([
      'media-0-0',
      'media-0-1',
      'media-0-2',
    ]);
  });

  it('传入 0 不返回媒体行；省略参数即默认 10', async () => {
    seedTwentyByTwelve();

    mockState.calls = [];
    const noMedia = await getDiariesPaginated(20, 0, 0);
    expect(mediaCallOf(mockState.calls).rows).toBe(0);
    expect(noMedia.diaries.every((diary) => diary.media.length === 0)).toBe(true);

    mockState.calls = [];
    const withDefault = await getDiariesPaginated(20, 0);
    const defaultMediaCall = mediaCallOf(mockState.calls);
    expect(defaultMediaCall.params[defaultMediaCall.params.length - 1]).toBe(10);
    expect(withDefault.diaries.every((diary) => diary.media.length === 10)).toBe(true);
  });
});

describe('getDiariesPaginated — 错误传播', () => {
  it('日记页查询失败时按原样抛错（不吞错）', async () => {
    seedTwentyByTwelve();
    mockState.failIfSqlIncludes = 'FROM diaries ORDER BY createdAt DESC';

    await expect(getDiariesPaginated(20, 0)).rejects.toThrow('mock db failure');
  });

  it('媒体查询失败时按原样抛错（不返回缺媒体的半成品页面）', async () => {
    seedTwentyByTwelve();
    mockState.failIfSqlIncludes = 'ranked_media';

    await expect(getDiariesPaginated(20, 0)).rejects.toThrow('mock db failure');
  });
});

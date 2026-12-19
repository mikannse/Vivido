/**
 * E07.1 轻量全量候选查询测试 —— 用 node:sqlite 内存库跑真实 database.ts SQL。
 *
 * 只 mock expo-sqlite；在 adapter 上记录每次 SQL 的文本、参数与返回行数，
 * 因此「只 SELECT id/title/createdAt」「无 LIMIT / 无 JOIN」「整库 25+ 行都回来」
 * 都是对真实 SQL 行为的观察，而不是对 JS 结果的转述（E07-REQ-15 / INV-3）。
 */
import { DatabaseSync as MockDatabaseSync } from 'node:sqlite';
import {
  getDiaryDataVersion,
  getOnThisDayCandidates,
  initDatabase,
} from '../src/services/database';
import { getOnThisDayMatches } from '../src/utils/onThisDay';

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
} = {
  db: null,
  calls: [],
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
    const rows = mockState
      .db!.prepare(sql)
      .all(...(params as never[]))
      .map((row) => ({ ...row }));
    record({ method: 'getAllAsync', sql, params, rows: rows.length, result: rows });
    return rows;
  },
  getFirstAsync: async (sql: string, params: unknown[] = []) => {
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

/** 本地时间 y-m-d h:min。 */
const at = (year: number, month: number, day: number, hour = 12, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute, 0, 0).getTime();

const seedDiary = (id: string, title: string, createdAt: number): void => {
  mockState
    .db!.prepare(
      'INSERT INTO diaries (id, title, content, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, title, `${title}的正文`, createdAt, createdAt);
};

const clearTables = (): void => {
  mockState.db!.exec(
    'DELETE FROM diary_tags; DELETE FROM media; DELETE FROM diaries; DELETE FROM tags; DELETE FROM drafts;',
  );
};

const TODAY = at(2026, 12, 19, 12);
const OLD_MATCH = at(2025, 12, 19, 8, 30);

/**
 * 25 篇「今天」的较新日记（都在首页第 0 页内、但全部不匹配往年今天）
 * + 1 篇去年的今天（createdAt 最旧，落在第 0 页之外）。
 */
const seedBeyondFirstPage = (): void => {
  for (let index = 0; index < 25; index += 1) {
    seedDiary(`today-${index}`, `今天的日记 ${index}`, new Date(TODAY - index * 60_000).getTime());
  }
  seedDiary('old-match', '去年的今天', OLD_MATCH);
};

let consoleErrorSpy: jest.SpyInstance;

beforeAll(async () => {
  await initDatabase();
});

beforeEach(() => {
  clearTables();
  mockState.calls = [];
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
});

afterAll(() => {
  mockState.db?.close();
  mockState.db = null;
});

describe('getOnThisDayCandidates — 只取三列的轻量全量查询（E07-REQ-15）', () => {
  it('整库 26 篇全部返回：只 SELECT id/title/createdAt，无 LIMIT、无 JOIN、无 media/tags', async () => {
    seedBeyondFirstPage();

    mockState.calls = [];
    const candidates = await getOnThisDayCandidates();

    // 只执行一条 SELECT；无其它 SQL。
    expect(mockState.calls).toHaveLength(1);
    const [call] = mockState.calls;
    expect(call.method).toBe('getAllAsync');
    expect(call.sql).toMatch(
      /SELECT\s+id,\s*title,\s*createdAt\s+FROM\s+diaries\s+ORDER BY\s+createdAt\s+DESC/i,
    );
    expect(call.sql).not.toMatch(/\bLIMIT\b/i);
    expect(call.sql).not.toMatch(/\bOFFSET\b/i);
    expect(call.sql).not.toMatch(/\bJOIN\b/i);
    expect(call.sql).not.toMatch(/\bmedia\b/i);
    expect(call.sql).not.toMatch(/\btags\b/i);
    expect(call.sql).not.toMatch(/\bdiary_tags\b/i);
    expect(call.sql).not.toMatch(/\bCOUNT\s*\(/i);
    expect(call.params).toEqual([]);

    // 全量：25 篇今天的 + 1 篇去年的今天 = 26，不受首页 20 条一页的 LIMIT 限制。
    expect(call.rows).toBe(26);
    expect(candidates).toHaveLength(26);

    // 每行只有轻量三列，不带 content / updatedAt / media / tags。
    for (const candidate of candidates) {
      expect(Object.keys(candidate).sort()).toEqual(['createdAt', 'id', 'title']);
    }
    expect(candidates.some((candidate) => 'content' in candidate)).toBe(false);
    expect(candidates.some((candidate) => 'media' in candidate)).toBe(false);
    expect(candidates.some((candidate) => 'tags' in candidate)).toBe(false);

    // 最旧的旧日记也在候选里，字段原样返回。
    expect(candidates.find((candidate) => candidate.id === 'old-match')).toEqual({
      id: 'old-match',
      title: '去年的今天',
      createdAt: OLD_MATCH,
    });

    // 候选按 createdAt DESC 返回（最近的在前）。
    const timestamps = candidates.map((candidate) => candidate.createdAt);
    expect(timestamps).toEqual([...timestamps].sort((a, b) => b - a));
  });

  it('整库候选交给纯匹配器后，超出首页第 0 页的去年今天仍被找到（E07-REQ-15）', async () => {
    seedBeyondFirstPage();

    const candidates = await getOnThisDayCandidates();
    const result = getOnThisDayMatches(candidates, TODAY);

    // 25 篇今天的（包括今年今天的）都不算；只有第 0 页之外的 old-match 命中。
    expect(result.matches).toEqual([
      { id: 'old-match', title: '去年的今天', createdAt: OLD_MATCH, year: 2025 },
    ]);
  });

  it('空库返回空数组，仍只执行一条 SELECT', async () => {
    mockState.calls = [];
    const candidates = await getOnThisDayCandidates();

    expect(candidates).toEqual([]);
    expect(mockState.calls).toHaveLength(1);
    expect(mockState.calls[0].method).toBe('getAllAsync');
    expect(mockState.calls[0].rows).toBe(0);
  });

  it('只读查询：不改变 diary data version，也不产生任何写 SQL', async () => {
    seedBeyondFirstPage();
    const beforeVersion = getDiaryDataVersion();

    mockState.calls = [];
    await getOnThisDayCandidates();

    expect(getDiaryDataVersion()).toBe(beforeVersion);
    expect(mockState.calls.every((call) => call.method === 'getAllAsync')).toBe(true);
    expect(
      mockState.calls.some((call) =>
        /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i.test(call.sql),
      ),
    ).toBe(false);
  });
});

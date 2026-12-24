/**
 * E03.3 启动不干重活：完整性与孤儿清理挪到数据库就绪后的空闲。
 *
 * 用 node:sqlite 的内存库跑真实 database.ts SQL（与基线测量 / E03.2 同口径），
 * 只 mock expo-sqlite。adapter 记录每条 SQL 的文本、方法与参数，因此
 * 「启动路径没有维护 SQL」「空闲维护的 5 条 SQL 顺序不变」「孤儿被真实删除」
 * 都是对真实 SQL 行为的观察，而不是对 JS 结果的转述。
 */
import { DatabaseSync as MockDatabaseSync } from 'node:sqlite';

type DatabaseModule = typeof import('../src/services/database');

// 每个 test 都加载一份全新的 database.ts 模块（模块级 db / 一次性维护标记从零开始），
// 下面用 beforeEach 里的 isolateModules 赋值。
let initDatabase!: DatabaseModule['initDatabase'];
let runDatabaseMaintenance!: DatabaseModule['runDatabaseMaintenance'];

type SqlCall = {
  method: 'execAsync' | 'runAsync' | 'getAllAsync' | 'getFirstAsync' | 'withTransactionAsync';
  sql: string;
  params: unknown[];
};

const mockState: {
  db: MockDatabaseSync | null;
  calls: SqlCall[];
  integrityOverride: string | null;
  failIfSqlIncludes: string | null;
} = { db: null, calls: [], integrityOverride: null, failIfSqlIncludes: null };

const normalizeSql = (sql: string): string => sql.replace(/\s+/g, ' ').trim();

const record = (method: SqlCall['method'], sql: string, params: unknown[] = []): void => {
  mockState.calls.push({ method, sql: normalizeSql(sql), params });
};

const maybeFail = (sql: string): void => {
  if (mockState.failIfSqlIncludes && sql.includes(mockState.failIfSqlIncludes)) {
    throw new Error('mock db failure');
  }
};

const mockAdapter = {
  execAsync: async (sql: string) => {
    record('execAsync', sql);
    maybeFail(sql);
    mockState.db!.exec(sql);
  },
  runAsync: async (sql: string, params: unknown[] = []) => {
    record('runAsync', sql, params);
    maybeFail(sql);
    return mockState.db!.prepare(sql).run(...(params as never[]));
  },
  getAllAsync: async (sql: string, params: unknown[] = []) => {
    record('getAllAsync', sql, params);
    maybeFail(sql);
    return mockState
      .db!.prepare(sql)
      .all(...(params as never[]))
      .map((row) => ({ ...row }));
  },
  getFirstAsync: async (sql: string, params: unknown[] = []) => {
    record('getFirstAsync', sql, params);
    // 模拟 integrity_check 返回非 ok（不真正破坏内存库）。
    if (mockState.integrityOverride !== null && sql.includes('PRAGMA integrity_check')) {
      return { integrity_check: mockState.integrityOverride };
    }
    maybeFail(sql);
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
  closeAsync: async () => {
    mockState.db?.close();
    mockState.db = null;
  },
};

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => {
    mockState.db ??= new MockDatabaseSync(':memory:');
    return mockAdapter;
  }),
}));

const NOW = 1_760_000_000_000;

const PRAGMA_INTEGRITY = 'PRAGMA integrity_check';

/** 原 runIntegrityCheck 的四条孤儿清理 SQL（顺序即执行顺序）。 */
const ORPHAN_DELETES = [
  'DELETE FROM drafts WHERE diaryId IS NOT NULL AND diaryId NOT IN (SELECT id FROM diaries)',
  'DELETE FROM media WHERE diaryId NOT IN (SELECT id FROM diaries)',
  'DELETE FROM diary_tags WHERE diaryId NOT IN (SELECT id FROM diaries)',
  'DELETE FROM diary_tags WHERE tagId NOT IN (SELECT id FROM tags)',
] as const;

/** 任何维护 SQL（PRAGMA 或四条 DELETE）出现在调用里？ */
const maintenanceCalls = (calls: readonly SqlCall[]): SqlCall[] =>
  calls.filter(
    (call) =>
      call.sql.includes(PRAGMA_INTEGRITY) || ORPHAN_DELETES.some((sql) => call.sql.includes(sql)),
  );

/** 换一个全新的内存库（不走 adapter，不产生调用记录）。 */
const freshDatabase = (): MockDatabaseSync => {
  mockState.db?.close();
  mockState.db = new MockDatabaseSync(':memory:');
  mockState.calls = [];
  return mockState.db;
};

const allIds = (raw: MockDatabaseSync, sql: string): string[] =>
  (raw.prepare(sql).all() as { id: string }[]).map((row) => row.id);

const insertDraft = (raw: MockDatabaseSync, id: string, diaryId: string | null): void => {
  raw
    .prepare(
      'INSERT INTO drafts (id, diaryId, title, content, date, media, tags, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(id, diaryId, `草稿 ${id}`, '草稿正文', '2026-12-19', '[]', '[]', NOW);
};

/** 正常数据：有效日记 + 媒体 + 标签 + 关联 + 两篇草稿（一篇挂日记，一篇无主）。 */
const seedHealthyRows = (raw: MockDatabaseSync): void => {
  raw
    .prepare(
      'INSERT INTO diaries (id, title, content, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
    )
    .run('diary-valid', '有效日记', '有效正文', NOW, NOW);
  raw
    .prepare(
      'INSERT INTO media (id, diaryId, type, uri, thumbnail, position) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run('media-valid', 'diary-valid', 'image', 'file:///valid.jpg', null, 0);
  raw
    .prepare('INSERT INTO tags (id, name, color, createdAt) VALUES (?, ?, ?, ?)')
    .run('tag-valid', '有效标签', '#c47030', NOW);
  raw
    .prepare('INSERT INTO diary_tags (diaryId, tagId) VALUES (?, ?)')
    .run('diary-valid', 'tag-valid');
  insertDraft(raw, 'draft-valid', 'diary-valid');
  insertDraft(raw, 'draft-inbox', null);
};

/**
 * 三类孤儿（关闭 foreign_keys 才能写进真实内存库）：
 * - draft / media 指向不存在的 diary；
 * - diary_tags 同时覆盖「diary 不存在」与「tag 不存在」两个方向（另加一个双缺失）。
 */
const seedOrphans = (raw: MockDatabaseSync): void => {
  raw.exec('PRAGMA foreign_keys = OFF;');
  try {
    insertDraft(raw, 'draft-orphan', 'ghost-diary');
    raw
      .prepare(
        'INSERT INTO media (id, diaryId, type, uri, thumbnail, position) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('media-orphan', 'ghost-diary', 'image', 'file:///orphan.jpg', null, 0);
    const insertLink = raw.prepare('INSERT INTO diary_tags (diaryId, tagId) VALUES (?, ?)');
    insertLink.run('ghost-diary', 'tag-valid');
    insertLink.run('diary-valid', 'ghost-tag');
    insertLink.run('ghost-diary', 'ghost-tag');
  } finally {
    raw.exec('PRAGMA foreign_keys = ON;');
  }
};

/** 升级前的旧库：diaries 存在，drafts 没有 diaryId 外键（会触发 ensureDraftTable 迁移）。 */
const createLegacyDatabase = (): MockDatabaseSync => {
  const raw = freshDatabase();
  raw.exec(`
    CREATE TABLE diaries (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE TABLE drafts (
      id TEXT PRIMARY KEY NOT NULL,
      diaryId TEXT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      date TEXT NOT NULL,
      media TEXT NOT NULL,
      tags TEXT NOT NULL,
      updatedAt INTEGER NOT NULL
    );
  `);
  raw
    .prepare(
      'INSERT INTO diaries (id, title, content, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
    )
    .run('diary-valid', '旧日记', '旧正文', NOW, NOW);
  insertDraft(raw, 'draft-valid', 'diary-valid');
  insertDraft(raw, 'draft-inbox', null);
  insertDraft(raw, 'draft-orphan', 'ghost-diary');
  return raw;
};

let consoleErrorSpy: jest.SpyInstance;

beforeEach(async () => {
  freshDatabase();
  mockState.integrityOverride = null;
  mockState.failIfSqlIncludes = null;
  await jest.isolateModulesAsync(async () => {
    const isolated = jest.requireActual<DatabaseModule>('../src/services/database');
    initDatabase = isolated.initDatabase;
    runDatabaseMaintenance = isolated.runDatabaseMaintenance;
  });
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
});

afterAll(() => {
  mockState.db?.close();
  mockState.db = null;
});

describe('启动路径不再跑完整性与孤儿清理（E03-REQ-12 / E03-REQ-13 / INV-5）', () => {
  it('首次打开：10 条 SQL；无 PRAGMA integrity_check、无孤儿 DELETE，建表与 schema 版本照旧', async () => {
    await initDatabase();
    const calls = mockState.calls;

    // 基线 first open = 15（含 1 次 integrity_check + 4 条孤儿 DELETE）→ 现在 10。
    expect(calls).toHaveLength(10);
    expect(calls.some((call) => call.sql.includes(PRAGMA_INTEGRITY))).toBe(false);
    expect(maintenanceCalls(calls)).toEqual([]);
    expect(calls.some((call) => /^DELETE /i.test(call.sql))).toBe(false);

    // 建表 / ensure* / schema 版本检查仍然在启动路径里（没有把初始化一起删掉）。
    const startupSql = calls.map((call) => call.sql).join('\n');
    for (const table of ['diaries', 'media', 'tags', 'diary_tags', 'drafts', 'schema_version']) {
      expect(startupSql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(calls.some((call) => call.sql === 'PRAGMA foreign_keys = ON;')).toBe(true);
    expect(calls.some((call) => call.sql.includes('PRAGMA table_info(media)'))).toBe(true);
    expect(calls.some((call) => call.sql.includes("PRAGMA foreign_key_list('drafts')"))).toBe(true);
    expect(calls.some((call) => call.sql.includes('SELECT version FROM schema_version'))).toBe(
      true,
    );

    const row = mockState
      .db!.prepare('SELECT version FROM schema_version ORDER BY version DESC LIMIT 1')
      .get() as { version: number };
    expect(row.version).toBe(3);
  });

  it('已有 schema 的暖启动：9 条 SQL（基线 14 → 9），5 条维护 SQL 全部不在启动路径', async () => {
    await initDatabase(); // 首次打开，建好 schema
    mockState.calls = [];
    await initDatabase(); // 暖启动：已有 schema

    const calls = mockState.calls;
    expect(calls).toHaveLength(9);
    // 与基线同口径：14 = 9 条启动 SQL + 1 integrity_check + 4 条孤儿 DELETE。
    expect(14 - calls.length).toBe(5);
    expect(calls.some((call) => call.sql.includes(PRAGMA_INTEGRITY))).toBe(false);
    expect(maintenanceCalls(calls)).toEqual([]);
    expect(calls.some((call) => /^DELETE /i.test(call.sql))).toBe(false);

    // 留下的 9 条里仍有 3 条非维护 PRAGMA：foreign_keys / table_info / foreign_key_list。
    expect(calls.filter((call) => call.sql.startsWith('PRAGMA '))).toHaveLength(3);
    expect(calls.some((call) => call.sql.includes('PRAGMA table_info(media)'))).toBe(true);
    expect(calls.some((call) => call.sql.includes("PRAGMA foreign_key_list('drafts')"))).toBe(true);
    expect(calls.some((call) => call.sql.includes('SELECT version FROM schema_version'))).toBe(
      true,
    );
    expect(
      calls.some((call) => call.method === 'getFirstAsync' && call.sql.includes('PRAGMA ')),
    ).toBe(false);
  });

  it('旧库 drafts 缺 FK：ensureDraftTable 的一次性迁移 DELETE 仍留在 init 内（豁免）', async () => {
    const legacy = createLegacyDatabase();

    await initDatabase();

    // 迁移跑在 ensureDraftTable 的 execAsync 里（含 DELETE + 重建表）——这是豁免的 DELETE。
    const migrationCall = mockState.calls.find(
      (call) =>
        call.method === 'execAsync' &&
        call.sql.includes('CREATE TABLE drafts_new') &&
        call.sql.includes(ORPHAN_DELETES[0]),
    );
    expect(migrationCall).toBeDefined();
    // 启动路径没有任何独立的清理 DELETE（runAsync），也没有 integrity_check。
    expect(
      mockState.calls.some((call) => call.method === 'runAsync' && /^DELETE /i.test(call.sql)),
    ).toBe(false);
    expect(mockState.calls.some((call) => call.sql.includes(PRAGMA_INTEGRITY))).toBe(false);
    expect(mockState.calls.some((call) => call.sql.includes(ORPHAN_DELETES[1]))).toBe(false);
    expect(mockState.calls.some((call) => call.sql.includes(ORPHAN_DELETES[2]))).toBe(false);
    expect(mockState.calls.some((call) => call.sql.includes(ORPHAN_DELETES[3]))).toBe(false);

    // 迁移 DELETE 仍有效：孤儿草稿被删，正常草稿 / 无主草稿保留；FK 建好了。
    expect(allIds(legacy, 'SELECT id FROM drafts ORDER BY id')).toEqual([
      'draft-inbox',
      'draft-valid',
    ]);
    const fkRows = legacy.prepare("PRAGMA foreign_key_list('drafts')").all() as {
      from: string;
      table: string;
    }[];
    expect(fkRows.some((fk) => fk.from === 'diaryId' && fk.table === 'diaries')).toBe(true);
  });

  it('initDatabase 失败后重试成功：失败不占用机会，首次就绪仍可空闲维护一次', async () => {
    mockState.failIfSqlIncludes = 'PRAGMA table_info(media)';
    await expect(initDatabase()).rejects.toThrow('mock db failure');
    mockState.failIfSqlIncludes = null;

    // 重试成功（模拟 App 的「重新尝试」）：此前维护从未执行，仍可执行一次。
    await initDatabase();
    const raw = mockState.db!;
    seedOrphans(raw);
    mockState.calls = [];
    await runDatabaseMaintenance();

    expect(mockState.calls).toHaveLength(5);
    expect(allIds(raw, 'SELECT id FROM drafts')).toEqual([]);
    expect(allIds(raw, 'SELECT id FROM media')).toEqual([]);
  });
});

describe('空闲维护：真实清理 + 完整性检查（E03-REQ-14 / E03-REQ-15 / E03-REQ-16）', () => {
  it('已有孤儿时再次 init 不清理；空闲维护按原顺序跑 5 条 SQL，清除三类孤儿并保留正常行', async () => {
    await initDatabase();
    const raw = mockState.db!;
    seedHealthyRows(raw);
    seedOrphans(raw);

    // 「冷启动」再次初始化：启动路径仍不清理，孤儿原样留着等空闲维护。
    mockState.calls = [];
    await initDatabase();
    expect(mockState.calls).toHaveLength(9);
    expect(mockState.calls.some((call) => call.sql.includes(PRAGMA_INTEGRITY))).toBe(false);
    expect(mockState.calls.some((call) => /^DELETE /i.test(call.sql))).toBe(false);
    expect(allIds(raw, 'SELECT id FROM drafts ORDER BY id')).toEqual([
      'draft-inbox',
      'draft-orphan',
      'draft-valid',
    ]);
    expect(allIds(raw, 'SELECT id FROM media ORDER BY id')).toEqual([
      'media-orphan',
      'media-valid',
    ]);
    expect(raw.prepare('SELECT COUNT(*) AS count FROM diary_tags').get()).toEqual({ count: 4 });

    mockState.calls = [];
    await runDatabaseMaintenance();
    const calls = mockState.calls;

    // 与旧 runIntegrityCheck 完全相同的 5 条 SQL、完全相同的顺序；PRAGMA 仍是 getFirstAsync。
    expect(calls).toHaveLength(5);
    expect(calls[0]).toMatchObject({ method: 'getFirstAsync', sql: PRAGMA_INTEGRITY, params: [] });
    expect(calls.slice(1).map((call) => call.sql)).toEqual([...ORPHAN_DELETES]);
    expect(calls.slice(1).every((call) => call.method === 'runAsync')).toBe(true);
    expect(calls.every((call) => call.params.length === 0)).toBe(true);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    // 孤儿 draft / media / diary_tags（diary 方向与 tag 方向）全部删掉。
    expect(allIds(raw, 'SELECT id FROM drafts ORDER BY id')).toEqual([
      'draft-inbox',
      'draft-valid',
    ]);
    expect(allIds(raw, 'SELECT id FROM media ORDER BY id')).toEqual(['media-valid']);
    const links = (
      raw.prepare('SELECT diaryId, tagId FROM diary_tags ORDER BY diaryId, tagId').all() as {
        diaryId: string;
        tagId: string;
      }[]
    ).map((row) => `${row.diaryId}:${row.tagId}`);
    expect(links).toEqual(['diary-valid:tag-valid']);

    // 正常日记 / 标签 / 无主草稿（diaryId IS NULL）不受影响。
    expect(allIds(raw, 'SELECT id FROM diaries')).toEqual(['diary-valid']);
    expect(allIds(raw, 'SELECT id FROM tags')).toEqual(['tag-valid']);
  });

  it('PRAGMA integrity_check 返回非 ok：console.error 记录结果，四条清理仍执行（E03-REQ-16）', async () => {
    await initDatabase();
    const raw = mockState.db!;
    seedHealthyRows(raw);
    seedOrphans(raw);

    mockState.integrityOverride =
      '*** in database main ***\nPage 4: btreeInitPage() returns error code 11';
    mockState.calls = [];
    await runDatabaseMaintenance();

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[DB Integrity] Database corruption detected:',
      mockState.integrityOverride,
    );
    expect(mockState.calls).toHaveLength(5);
    expect(mockState.calls[0]).toMatchObject({ method: 'getFirstAsync', sql: PRAGMA_INTEGRITY });
    expect(mockState.calls.slice(1).map((call) => call.sql)).toEqual([...ORPHAN_DELETES]);

    // 非 ok 只记录，不阻止后续清理。
    expect(allIds(raw, 'SELECT id FROM drafts ORDER BY id')).toEqual([
      'draft-inbox',
      'draft-valid',
    ]);
    expect(allIds(raw, 'SELECT id FROM media ORDER BY id')).toEqual(['media-valid']);
    expect(raw.prepare('SELECT COUNT(*) AS count FROM diary_tags').get()).toEqual({ count: 1 });
  });

  it('维护出错只记录日志、不向调用方抛错；本次冷启动不会反复重试', async () => {
    await initDatabase();
    mockState.failIfSqlIncludes = PRAGMA_INTEGRITY;
    mockState.calls = [];

    await expect(runDatabaseMaintenance()).resolves.toBeUndefined();

    expect(mockState.calls).toHaveLength(1);
    expect(mockState.calls[0]).toMatchObject({ method: 'getFirstAsync', sql: PRAGMA_INTEGRITY });
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy.mock.calls[0][0]).toBe('[DB Integrity] Failed to run integrity check:');
    expect(String(consoleErrorSpy.mock.calls[0][1])).toContain('mock db failure');

    // 与旧实现的 try/catch 语义一致：出错即停止本次维护；但本次冷启动已算「跑过」。
    mockState.calls = [];
    await runDatabaseMaintenance();
    expect(mockState.calls).toHaveLength(0);
  });

  it('每次冷启动只维护一次：并发调用共享一次执行，后续调用 0 SQL；再次 init 也不再执行', async () => {
    await initDatabase();
    const raw = mockState.db!;
    seedOrphans(raw);

    mockState.calls = [];
    await Promise.all([
      runDatabaseMaintenance(),
      runDatabaseMaintenance(),
      runDatabaseMaintenance(),
    ]);
    expect(mockState.calls).toHaveLength(5);
    expect(allIds(raw, 'SELECT id FROM drafts')).toEqual([]);
    expect(allIds(raw, 'SELECT id FROM media')).toEqual([]);
    expect(raw.prepare('SELECT COUNT(*) AS count FROM diary_tags').get()).toEqual({ count: 0 });

    // 同一轮已跑过：再调用不产生任何 SQL（不重复清理 / 不重复 integrity_check）。
    mockState.calls = [];
    await runDatabaseMaintenance();
    expect(mockState.calls).toHaveLength(0);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    // 同一冷启动内即使再次 initDatabase，也不会重新获得维护机会（一次性标记不随 init 重置）。
    await initDatabase();
    seedOrphans(raw);
    mockState.calls = [];
    await runDatabaseMaintenance();
    expect(mockState.calls).toHaveLength(0);
    expect(allIds(raw, 'SELECT id FROM drafts')).toEqual(['draft-orphan']);
  });

  it('数据库尚未初始化时调用是 no-op（不抛错、不产生 SQL），且不占用本次机会', async () => {
    mockState.calls = [];
    await expect(runDatabaseMaintenance()).resolves.toBeUndefined();
    expect(mockState.calls).toHaveLength(0);

    // no-op 没有把一次性机会用掉：随后初始化仍可正常维护一次。
    await initDatabase();
    const raw = mockState.db!;
    seedOrphans(raw);
    mockState.calls = [];
    await runDatabaseMaintenance();
    expect(mockState.calls).toHaveLength(5);
    expect(allIds(raw, 'SELECT id FROM drafts')).toEqual([]);
  });
});

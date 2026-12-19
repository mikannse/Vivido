/**
 * E02.1 首页数据版本：只有日记写路径成功提交后才 +1。
 *
 * 用 node:sqlite 的内存库跑真实 database.ts SQL（与基线测量同口径），
 * 仅 mock expo-sqlite。覆盖 create/update/delete/replaceAllData 的 bump，
 * 以及失败写、草稿写入（saveDraft / deleteDraft）不 bump。
 */
import { DatabaseSync as MockDatabaseSync } from 'node:sqlite';
import type { DiaryEntry, Tag } from '../src/types';
import {
  createDiary,
  deleteDiary,
  deleteDraft,
  getDiariesPaginated,
  getDiaryById,
  getDiaryDataVersion,
  getDraft,
  initDatabase,
  replaceAllData,
  saveDraft,
  updateDiary,
  getAllDiaries,
  type Draft,
} from '../src/services/database';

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

const NOW = 1_760_000_000_000;

const makeDiary = (
  id: string,
  title = `日记 ${id}`,
  overrides: Partial<DiaryEntry> = {},
): DiaryEntry => ({
  id,
  title,
  content: `${title} 的正文`,
  media: [],
  tags: [],
  createdAt: NOW,
  updatedAt: NOW,
  ...overrides,
});

const importedTag: Tag = {
  id: 'tag-imported',
  name: '导入标签',
  color: '#2f7d6d',
  createdAt: NOW,
};

/** 直接清空业务表（不经过写路径，因此不影响版本计数）。 */
const clearTables = (): void => {
  const raw = mockState.db!;
  raw.exec(
    'DELETE FROM diary_tags; DELETE FROM media; DELETE FROM diaries; DELETE FROM tags; DELETE FROM drafts;',
  );
};

/** 断言一次写路径成功后版本恰好 +1。 */
const expectBumpsOnce = async (write: () => Promise<void>): Promise<void> => {
  const before = getDiaryDataVersion();
  await write();
  expect(getDiaryDataVersion()).toBe(before + 1);
};

/** 断言一次操作（失败写 / 草稿写）不改变版本。 */
const expectNoBump = async (write: () => Promise<unknown>): Promise<void> => {
  const before = getDiaryDataVersion();
  await write();
  expect(getDiaryDataVersion()).toBe(before);
};

let consoleErrorSpy: jest.SpyInstance;

beforeAll(async () => {
  await initDatabase();
});

beforeEach(() => {
  clearTables();
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
});

afterAll(() => {
  mockState.db?.close();
  mockState.db = null;
});

describe('日记数据版本（E02.1）', () => {
  it('新 JS 会话从 0 开始；initDatabase 不 bump；已有日记仍可读（INV-1）', async () => {
    // 在第一次写之前断言：这是本测试文件里唯一的绝对计数断言。
    expect(getDiaryDataVersion()).toBe(0);

    // 模拟升级前就存在的数据：直接写入 diaries 表，不经写路径。
    mockState
      .db!.prepare(
        'INSERT INTO diaries (id, title, content, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
      )
      .run('legacy-diary', '旧日记', '升级前写下的内容', NOW, NOW);

    const beforeReinit = getDiaryDataVersion();
    await initDatabase(); // 再次初始化（迁移/完整性检查）不改变版本
    expect(getDiaryDataVersion()).toBe(beforeReinit);

    const page = await getDiariesPaginated(20, 0);
    expect(page.diaries.map((diary) => diary.id)).toEqual(['legacy-diary']);
    expect(page.diaries[0].title).toBe('旧日记');
  });

  it('createDiary 成功后 +1，新日记可读', async () => {
    const entry = makeDiary('diary-create', '新建日记');
    await expectBumpsOnce(() => createDiary(entry));

    const saved = await getDiaryById('diary-create');
    expect(saved?.title).toBe('新建日记');
    expect(saved?.content).toBe('新建日记 的正文');
  });

  it('updateDiary 成功后 +1，内容更新', async () => {
    const entry = makeDiary('diary-update', '改前标题');
    await createDiary(entry);

    await expectBumpsOnce(() =>
      updateDiary({ ...entry, title: '改后标题', content: '改后正文', updatedAt: NOW + 1 }),
    );

    const saved = await getDiaryById('diary-update');
    expect(saved?.title).toBe('改后标题');
    expect(saved?.content).toBe('改后正文');
  });

  it('deleteDiary 成功后 +1，日记被移除', async () => {
    const entry = makeDiary('diary-delete');
    await createDiary(entry);

    await expectBumpsOnce(() => deleteDiary('diary-delete'));

    expect(await getDiaryById('diary-delete')).toBeNull();
    expect(await getAllDiaries()).toEqual([]);
  });

  it('replaceAllData（备份整库替换路径）成功后 +1，导入的日记与标签可读（INV-1）', async () => {
    await createDiary(makeDiary('diary-before-import', '导入前'));

    const imported = makeDiary('diary-imported', '备份里的日记', {
      tags: [importedTag],
      media: [
        {
          id: 'media-imported',
          type: 'image',
          uri: 'file:///media/imported.jpg',
          position: 0,
        },
      ],
    });
    await expectBumpsOnce(() => replaceAllData([imported], [importedTag]));

    const all = await getAllDiaries();
    expect(all.map((diary) => diary.id)).toEqual(['diary-imported']);
    expect(all[0].title).toBe('备份里的日记');
    expect(all[0].tags.map((tag) => tag.name)).toEqual(['导入标签']);
    expect(all[0].media.map((media) => media.uri)).toEqual(['file:///media/imported.jpg']);
    expect(await getDiaryById('diary-before-import')).toBeNull();
  });

  it('saveDraft / deleteDraft 不 bump（草稿写入不是日记列表数据变化）', async () => {
    const entry = makeDiary('diary-with-draft', '有草稿的日记');
    await createDiary(entry);

    const draft: Draft = {
      id: 'draft-1',
      diaryId: entry.id,
      title: '草稿标题',
      content: '草稿正文',
      date: '2026-12-19',
      media: [],
      tags: [],
      updatedAt: NOW + 1,
    };

    await expectNoBump(() => saveDraft(draft));
    await expectNoBump(() => saveDraft({ ...draft, title: '草稿标题 2', updatedAt: NOW + 2 }));
    expect((await getDraft('draft-1'))?.title).toBe('草稿标题 2');

    await expectNoBump(() => deleteDraft('draft-1'));
    expect(await getDraft('draft-1')).toBeNull();
  });

  it('失败的写不 bump：重复主键 create、NOT NULL 失败的 update、失败的 delete 与 replace', async () => {
    const entry = makeDiary('diary-failure', '原始标题');
    await createDiary(entry);

    // 重复主键：事务回滚，不 bump
    await expectNoBump(() => expect(createDiary(entry)).rejects.toThrow());
    expect((await getDiaryById('diary-failure'))?.title).toBe('原始标题');

    // update 违反 NOT NULL：事务回滚，不 bump
    await expectNoBump(() =>
      expect(updateDiary({ ...entry, title: null as unknown as string })).rejects.toThrow(),
    );
    expect((await getDiaryById('diary-failure'))?.title).toBe('原始标题');

    // replaceAllData 中途失败（坏数据）：回滚，不 bump
    await expectNoBump(() =>
      expect(
        replaceAllData([{ ...makeDiary('diary-bad'), title: null as unknown as string }], []),
      ).rejects.toThrow(),
    );
    expect((await getDiaryById('diary-failure'))?.title).toBe('原始标题');

    // deleteDiary 的 SQL 失败：回滚，不 bump
    const runSpy = jest.spyOn(mockAdapter, 'runAsync').mockRejectedValueOnce(new Error('boom'));
    await expectNoBump(() => expect(deleteDiary('diary-failure')).rejects.toThrow('boom'));
    runSpy.mockRestore();
    expect((await getDiaryById('diary-failure'))?.title).toBe('原始标题');

    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

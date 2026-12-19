/**
 * E05.2 数据库辅助：updateMediaThumbnail 只改 media.thumbnail 行。
 * - 返回 true = media 行存在且已指向该 thumbnail；false = 行已不存在（生成期间被删）。
 * - 不 bump E02.1 diaryDataVersion：thumbnail 不是日记文本，不能让 Discovery 词频
 *   缓存 / Home 列表无谓失效（快速评审 #8）。
 * 用 node:sqlite 内存库跑真实 SQL，仅 mock expo-sqlite。
 */
import { DatabaseSync as MockDatabaseSync } from 'node:sqlite';
import type { DiaryEntry } from '../src/types';
import {
  createDiary,
  deleteDiary,
  getDiaryById,
  getDiaryDataVersion,
  initDatabase,
  updateMediaThumbnail,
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

const makeDiary = (overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: 'diary-video',
  title: '有视频的日记',
  content: '正文',
  media: [],
  tags: [],
  createdAt: NOW,
  updatedAt: NOW,
  ...overrides,
});

const clearTables = (): void => {
  mockState.db!.exec(
    'DELETE FROM diary_tags; DELETE FROM media; DELETE FROM diaries; DELETE FROM tags; DELETE FROM drafts;',
  );
};

const V1 = 'media-video-1';
const V2 = 'media-video-2';
const POSTER_1 = 'file:///documents/media/video-poster-6d656469612d766964656f2d31.jpg';

const seedTwoVideos = async (): Promise<void> => {
  await createDiary(
    makeDiary({
      media: [
        {
          id: V1,
          type: 'video',
          uri: 'file:///documents/media/clip-1.mp4',
          position: 0,
        },
        {
          id: V2,
          type: 'video',
          uri: 'file:///documents/media/clip-2.mp4',
          position: 1,
        },
      ],
    }),
  );
};

beforeAll(async () => {
  await initDatabase();
});

beforeEach(() => {
  clearTables();
  mockState.calls.length = 0;
});

afterAll(() => {
  mockState.db?.close();
  mockState.db = null;
});

describe('updateMediaThumbnail（E05.2）', () => {
  it('只更新目标 media 行的 thumbnail；行存在时返回 true', async () => {
    await seedTwoVideos();

    await expect(updateMediaThumbnail(V1, POSTER_1)).resolves.toBe(true);

    const diary = await getDiaryById('diary-video');
    expect(
      diary?.media.map((item) => ({
        id: item.id,
        type: item.type,
        uri: item.uri,
        thumbnail: item.thumbnail ?? null,
        position: item.position,
      })),
    ).toEqual([
      {
        id: V1,
        type: 'video',
        uri: 'file:///documents/media/clip-1.mp4',
        thumbnail: POSTER_1,
        position: 0,
      },
      {
        id: V2,
        type: 'video',
        uri: 'file:///documents/media/clip-2.mp4',
        thumbnail: null,
        position: 1,
      },
    ]);
    // 不改内容/更新时间/media 顺序。
    expect(diary?.title).toBe('有视频的日记');
    expect(diary?.content).toBe('正文');
    expect(diary?.updatedAt).toBe(NOW);
  });

  it('不 bump E02.1 diaryDataVersion（避免 Discovery 词频缓存 / Home 列表无谓失效）', async () => {
    await seedTwoVideos();
    const beforeVersion = getDiaryDataVersion();

    await updateMediaThumbnail(V1, POSTER_1);

    expect(getDiaryDataVersion()).toBe(beforeVersion);
  });

  it('同值重复写入仍返回 true（行存在、DB 引用该海报），但依旧不 bump 版本', async () => {
    await seedTwoVideos();
    await updateMediaThumbnail(V1, POSTER_1);
    const versionAfterFirst = getDiaryDataVersion();

    await expect(updateMediaThumbnail(V1, POSTER_1)).resolves.toBe(true);
    expect(getDiaryDataVersion()).toBe(versionAfterFirst);
  });

  it('media 行不存在（生成期间日记被删）→ 返回 false 且不 bump；调用方据此删孤儿海报', async () => {
    await seedTwoVideos();
    const beforeVersion = getDiaryDataVersion();

    await expect(updateMediaThumbnail('not-a-row', POSTER_1)).resolves.toBe(false);
    expect(getDiaryDataVersion()).toBe(beforeVersion);

    // 真实删除路径：deleteDiary 之后同一 media id 的更新返回 false。
    await deleteDiary('diary-video');
    await expect(updateMediaThumbnail(V1, POSTER_1)).resolves.toBe(false);
  });

  it('不同 thumbnail 可再次更新（修复/替换路径）', async () => {
    await seedTwoVideos();
    await updateMediaThumbnail(V1, POSTER_1);
    const nextPoster =
      'file:///documents/media/video-poster-6d656469612d766964656f2d312d6e6577.jpg';

    await expect(updateMediaThumbnail(V1, nextPoster)).resolves.toBe(true);
    expect((await getDiaryById('diary-video'))?.media[0].thumbnail).toBe(nextPoster);
  });

  it('SQL 失败时抛错且不留下半更新（调用方按未提交处理）', async () => {
    await seedTwoVideos();
    const runSpy = jest.spyOn(mockAdapter, 'runAsync').mockRejectedValueOnce(new Error('boom'));

    await expect(updateMediaThumbnail(V1, POSTER_1)).rejects.toThrow('boom');
    expect((await getDiaryById('diary-video'))?.media[0].thumbnail ?? null).toBeNull();
    runSpy.mockRestore();
  });
});

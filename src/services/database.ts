import * as SQLite from 'expo-sqlite';
import { DiaryEntry, MediaItem, Tag, TimeFilter, MonthFilter } from '../types';
import { getDateRangeForKey } from '../utils/date';
import { generateId } from '../utils/uuid';
import { accumulateWordFrequency, type WordCount } from '../utils/wordcloud';
import type { OnThisDayCandidate } from '../utils/onThisDay';

const DB_NAME = 'diary.db';
export const SCHEMA_VERSION = 3;

let db: SQLite.SQLiteDatabase | null = null;

// 日记列表数据版本：只在 createDiary / updateDiary / deleteDiary / replaceAllData
// 成功提交后 +1。Home 用它判断「数据是否真的变过」；草稿写入不计入。
// 模块级计数不落盘：新的 JS 会话从 0 开始，Home 首次加载本来也要取第 0 页。
let diaryDataVersion = 0;

export const getDiaryDataVersion = (): number => diaryDataVersion;

const bumpDiaryDataVersion = (): void => {
  diaryDataVersion += 1;
};

type DiaryRow = Omit<DiaryEntry, 'media' | 'tags'>;
type MediaRow = MediaItem & { diaryId: string };
type TagRow = Tag;

const ensureMediaColumns = async (db: SQLite.SQLiteDatabase): Promise<void> => {
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(media)');
  const hasPosition = columns.some((column) => column.name === 'position');

  if (!hasPosition) {
    await db.execAsync('ALTER TABLE media ADD COLUMN position INTEGER NOT NULL DEFAULT 0;');
  }
};

const ensureTagTables = async (db: SQLite.SQLiteDatabase): Promise<void> => {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL UNIQUE,
      color TEXT DEFAULT '#c47030',
      createdAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS diary_tags (
      diaryId TEXT NOT NULL,
      tagId TEXT NOT NULL,
      PRIMARY KEY (diaryId, tagId),
      FOREIGN KEY (diaryId) REFERENCES diaries(id) ON DELETE CASCADE,
      FOREIGN KEY (tagId) REFERENCES tags(id) ON DELETE CASCADE
    );
  `);
};

const ensureDraftTable = async (db: SQLite.SQLiteDatabase): Promise<void> => {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS drafts (
      id TEXT PRIMARY KEY NOT NULL,
      diaryId TEXT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      date TEXT NOT NULL,
      media TEXT NOT NULL,
      tags TEXT NOT NULL,
      updatedAt INTEGER NOT NULL,
      FOREIGN KEY (diaryId) REFERENCES diaries(id) ON DELETE CASCADE
    );
  `);

  // SQLite cannot ALTER TABLE ADD FOREIGN KEY; migrate via table rebuild if needed
  const fkList = await db.getAllAsync<{ table: string; from: string }>(
    "PRAGMA foreign_key_list('drafts')",
  );
  const hasFk = fkList.some((fk) => fk.from === 'diaryId' && fk.table === 'diaries');

  if (!hasFk) {
    await db.execAsync(`
      DELETE FROM drafts WHERE diaryId IS NOT NULL AND diaryId NOT IN (SELECT id FROM diaries);

      CREATE TABLE drafts_new (
        id TEXT PRIMARY KEY NOT NULL,
        diaryId TEXT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        date TEXT NOT NULL,
        media TEXT NOT NULL,
        tags TEXT NOT NULL,
        updatedAt INTEGER NOT NULL,
        FOREIGN KEY (diaryId) REFERENCES diaries(id) ON DELETE CASCADE
      );

      INSERT INTO drafts_new SELECT * FROM drafts;
      DROP TABLE drafts;
      ALTER TABLE drafts_new RENAME TO drafts;
    `);
  }

  await db.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_drafts_diaryId ON drafts(diaryId);
    CREATE INDEX IF NOT EXISTS idx_drafts_updatedAt ON drafts(updatedAt DESC);
  `);
};

/**
 * 数据库空闲维护：完整性检查 + 孤儿清理。
 *
 * 以前这段逻辑在 initDatabase 末尾、会阻塞冷启动；现在由
 * useIdleDatabaseMaintenance 在「数据库就绪 + 完成渲染」后的空闲时机调用。
 * PRAGMA integrity_check 与四条孤儿 DELETE 的语义保持原样：处理 FK CASCADE
 * 可能静默失败留下的记录（如删除途中崩溃、foreign_keys 关闭）。
 *
 * 每次冷启动（一个 JS 会话）最多执行一次（并发调用复用同一个 Promise），
 * 错误只记录不抛出。此前失败重试后首次就绪仍可执行（那时从未执行过）。
 */
let maintenanceCompleted = false;
let maintenanceInFlight: Promise<void> | null = null;

const performDatabaseMaintenance = async (): Promise<void> => {
  if (!db) return;

  try {
    // Verify the database file is not corrupted (lightweight check)
    const integrityResult = await db.getFirstAsync<{ integrity_check: string }>(
      'PRAGMA integrity_check',
    );
    if (integrityResult && integrityResult.integrity_check !== 'ok') {
      console.error(
        '[DB Integrity] Database corruption detected:',
        integrityResult.integrity_check,
      );
    }

    // Clean up orphaned drafts: drafts referencing diaries that no longer exist
    await db.runAsync(
      'DELETE FROM drafts WHERE diaryId IS NOT NULL AND diaryId NOT IN (SELECT id FROM diaries)',
    );

    // Clean up orphaned media: media referencing diaries that no longer exist
    await db.runAsync('DELETE FROM media WHERE diaryId NOT IN (SELECT id FROM diaries)');

    // Clean up orphaned diary_tags: tags referencing diaries or tags that no longer exist
    await db.runAsync('DELETE FROM diary_tags WHERE diaryId NOT IN (SELECT id FROM diaries)');
    await db.runAsync('DELETE FROM diary_tags WHERE tagId NOT IN (SELECT id FROM tags)');
  } catch (error) {
    console.error('[DB Integrity] Failed to run integrity check:', error);
  }
};

/**
 * 空闲维护入口：跑一次完整性检查 + 四条孤儿清理，不向调用方抛错。
 * - 数据库尚未初始化（db 为 null）时直接 no-op，不占用本次机会；
 * - 每次冷启动只执行一次；进行中的调用共享同一个 Promise；
 * - 无论成功或失败，本次冷启动都不会再重复执行（下一次 JS 会话从头开始）。
 */
export const runDatabaseMaintenance = (): Promise<void> => {
  if (!db || maintenanceCompleted) return Promise.resolve();
  if (maintenanceInFlight) return maintenanceInFlight;

  maintenanceInFlight = performDatabaseMaintenance().finally(() => {
    maintenanceCompleted = true;
    maintenanceInFlight = null;
  });
  return maintenanceInFlight;
};

const configureDatabase = async (db: SQLite.SQLiteDatabase): Promise<void> => {
  await db.execAsync(`PRAGMA foreign_keys = ON;`);

  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS diaries (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY NOT NULL,
      diaryId TEXT NOT NULL,
      type TEXT NOT NULL,
      uri TEXT NOT NULL,
      thumbnail TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (diaryId) REFERENCES diaries(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_diaries_createdAt ON diaries(createdAt DESC);
    CREATE INDEX IF NOT EXISTS idx_media_diaryId ON media(diaryId);
  `);

  await ensureMediaColumns(db);
  await ensureTagTables(db);
  await ensureDraftTable(db);
  await ensureSchemaVersion(db);
};

// Android 的缓存连接可能被另一个 JS 包装对象释放。只发布完成初始化的独立连接。
let opening: Promise<void> | null = null;

const openDatabase = async (): Promise<void> => {
  if (recovery) await recovery;
  if (db) return configureDatabase(db);
  const connection = await SQLite.openDatabaseAsync(DB_NAME, { useNewConnection: true });
  try {
    await configureDatabase(connection);
    db = connection;
  } catch (error) {
    await connection.closeAsync().catch(() => {});
    throw error;
  }
};

export const initDatabase = (): Promise<void> => {
  opening ??= openDatabase().finally(() => {
    opening = null;
  });
  return opening;
};

const isNativePrepareFailure = (error: unknown): boolean =>
  String(error).includes('NativeDatabase.prepareAsync') &&
  String(error).includes('java.lang.NullPointerException');

let recovery: Promise<void> | null = null;

const recoverConnection = async (failed: SQLite.SQLiteDatabase): Promise<void> => {
  // 用无参数查询区分单条 SQL 失败与整个连接失效。
  try {
    await failed.getFirstAsync('SELECT 1');
    return;
  } catch (error) {
    if (!isNativePrepareFailure(error)) throw error;
  }
  const fresh = await SQLite.openDatabaseAsync(DB_NAME, { useNewConnection: true });
  try {
    await fresh.execAsync('PRAGMA foreign_keys = ON;');
    await fresh.getFirstAsync('SELECT id FROM diaries LIMIT 1');
  } catch (error) {
    await fresh.closeAsync().catch(() => {});
    throw error;
  }
  db = fresh;
  console.warn('[SQLite] Connection replaced after SELECT 1 failed');
  await failed.closeAsync().catch(() => {});
};

// 只重试只读查询一次，避免重复写入。诊断日志不输出搜索词或日记内容。
const readRows = async <T>(
  operation: string,
  sql: string,
  params: SQLite.SQLiteBindValue[] = [],
): Promise<T[]> => {
  const connection = db;
  if (!connection) throw new Error('Database not initialized');
  try {
    return await connection.getAllAsync<T>(sql, params);
  } catch (error) {
    if (!isNativePrepareFailure(error)) throw error;
    if (db === connection && !recovery) {
      console.warn(`[SQLite] ${operation}: prepareAsync failed, checking connection`);
      recovery = recoverConnection(connection).finally(() => {
        recovery = null;
      });
    }
    await recovery;
    return (db ?? connection).getAllAsync<T>(sql, params);
  }
};

const MIGRATIONS: Record<number, string[]> = {
  2: [], // Version 2 is baseline; structural additions handled by ensure* helpers
  3: [], // Version 3 adds audio media type; media.type is a TEXT column, no ALTER TABLE needed
};

const ensureSchemaVersion = async (db: SQLite.SQLiteDatabase): Promise<void> => {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS schema_version (
      version INTEGER PRIMARY KEY,
      description TEXT,
      appliedAt INTEGER NOT NULL
    );
  `);

  const row = await db.getFirstAsync<{ version: number }>(
    'SELECT version FROM schema_version ORDER BY version DESC LIMIT 1',
  );

  const currentVersion = row?.version ?? 0;

  if (currentVersion === 0) {
    await db.runAsync(
      'INSERT INTO schema_version (version, description, appliedAt) VALUES (?, ?, ?)',
      [SCHEMA_VERSION, 'Initial schema', Date.now()],
    );
  } else if (currentVersion < SCHEMA_VERSION) {
    for (let v = currentVersion + 1; v <= SCHEMA_VERSION; v++) {
      const migrations = MIGRATIONS[v];
      if (migrations) {
        for (const sql of migrations) {
          await db.execAsync(sql);
        }
      }
      await db.runAsync(
        'INSERT INTO schema_version (version, description, appliedAt) VALUES (?, ?, ?)',
        [v, `Migration to version ${v}`, Date.now()],
      );
    }
  }
};

export const getSchemaVersion = async (): Promise<number> => {
  if (!db) throw new Error('Database not initialized');

  const row = await db.getFirstAsync<{ version: number }>(
    'SELECT version FROM schema_version ORDER BY version DESC LIMIT 1',
  );

  return row?.version ?? 0;
};

// Tag operations
export const createTag = async (name: string, color: string = '#c47030'): Promise<Tag> => {
  if (!db) throw new Error('Database not initialized');

  const id = generateId();
  const createdAt = Date.now();

  await db.runAsync('INSERT INTO tags (id, name, color, createdAt) VALUES (?, ?, ?, ?)', [
    id,
    name,
    color,
    createdAt,
  ]);

  return { id, name, color, createdAt };
};

export const getAllTags = async (): Promise<Tag[]> => {
  if (!db) throw new Error('Database not initialized');

  return readRows<TagRow>('tags', 'SELECT * FROM tags ORDER BY name ASC');
};

export const deleteTag = async (id: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  await db.runAsync('DELETE FROM diary_tags WHERE tagId = ?', [id]);
  await db.runAsync('DELETE FROM tags WHERE id = ?', [id]);
};

export const addTagToDiary = async (diaryId: string, tagId: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  await db.runAsync('INSERT OR IGNORE INTO diary_tags (diaryId, tagId) VALUES (?, ?)', [
    diaryId,
    tagId,
  ]);
};

export const removeTagFromDiary = async (diaryId: string, tagId: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  await db.runAsync('DELETE FROM diary_tags WHERE diaryId = ? AND tagId = ?', [diaryId, tagId]);
};

export const getTagsForDiary = async (diaryId: string): Promise<Tag[]> => {
  if (!db) throw new Error('Database not initialized');

  return db.getAllAsync<TagRow>(
    `SELECT t.* FROM tags t
     INNER JOIN diary_tags dt ON t.id = dt.tagId
     WHERE dt.diaryId = ?`,
    [diaryId],
  );
};

export const getDiariesByTag = async (tagId: string): Promise<string[]> => {
  if (!db) throw new Error('Database not initialized');

  const rows = await db.getAllAsync<{ diaryId: string }>(
    'SELECT diaryId FROM diary_tags WHERE tagId = ?',
    [tagId],
  );
  return rows.map((r) => r.diaryId);
};

// Get tags for multiple diaries at once
const getTagsForDiaries = async (diaryIds: string[]): Promise<Map<string, Tag[]>> => {
  if (!db || diaryIds.length === 0) return new Map();

  const placeholders = diaryIds.map(() => '?').join(',');
  const rows = await readRows<TagRow & { diaryId: string }>(
    'diaryTags',
    `SELECT t.*, dt.diaryId FROM tags t
     INNER JOIN diary_tags dt ON t.id = dt.tagId
     WHERE dt.diaryId IN (${placeholders})`,
    diaryIds,
  );

  const map = new Map<string, Tag[]>();
  for (const row of rows) {
    const existing = map.get(row.diaryId) ?? [];
    existing.push({ id: row.id, name: row.name, color: row.color, createdAt: row.createdAt });
    map.set(row.diaryId, existing);
  }
  return map;
};

// Diary operations with tags
export const getAllDiaries = async (): Promise<DiaryEntry[]> => {
  if (!db) throw new Error('Database not initialized');

  const diaries = await db.getAllAsync<DiaryRow>('SELECT * FROM diaries ORDER BY createdAt DESC');

  const mediaRows = await db.getAllAsync<MediaRow>(
    'SELECT * FROM media ORDER BY diaryId ASC, position ASC, rowid ASC',
  );

  const diaryIds = diaries.map((d) => d.id);
  const tagsMap = await getTagsForDiaries(diaryIds);

  const mediaByDiaryId = new Map<string, MediaItem[]>();
  for (const media of mediaRows) {
    const existing = mediaByDiaryId.get(media.diaryId) ?? [];
    existing.push({
      id: media.id,
      type: media.type,
      uri: media.uri,
      thumbnail: media.thumbnail,
      position: media.position,
    });
    mediaByDiaryId.set(media.diaryId, existing);
  }

  return diaries.map((diary) => ({
    ...diary,
    media: mediaByDiaryId.get(diary.id) ?? [],
    tags: tagsMap.get(diary.id) ?? [],
  }));
};

// Paginated diary loading for better performance.
// Home only needs "does this page have 20 rows?" to decide hasMore, so there is
// no COUNT(*) here; the page query alone answers it.
// Media is capped per diary in SQL (not in JS) so the DB never returns rows the
// UI will discard. Kept at 10 to prevent audio attachments from being silently
// dropped when a diary has >=3 visual media items plus audio (see #2).
const MAX_MEDIA_PER_DIARY = 10;

/** 每次翻页实际取回的媒体上限：永远不超过 10（非有限数回落为 10）。 */
const clampMediaLimitPerDiary = (mediaLimitPerDiary: number): number => {
  if (!Number.isFinite(mediaLimitPerDiary)) return MAX_MEDIA_PER_DIARY;
  return Math.min(Math.max(Math.floor(mediaLimitPerDiary), 0), MAX_MEDIA_PER_DIARY);
};

export const getDiariesPaginated = async (
  limit: number,
  offset: number,
  mediaLimitPerDiary: number = 10,
): Promise<{ diaries: DiaryEntry[] }> => {
  if (!db) throw new Error('Database not initialized');

  // Get paginated diaries
  const diaries = await readRows<DiaryRow>(
    'home.diaries',
    'SELECT * FROM diaries ORDER BY createdAt DESC LIMIT ? OFFSET ?',
    [limit, offset],
  );

  // 空页不查标签 / 媒体；Home 以「本页是否满 20 条」判断 hasMore。
  if (diaries.length === 0) {
    return { diaries: [] };
  }

  const diaryIds = diaries.map((d) => d.id);
  const tagsMap = await getTagsForDiaries(diaryIds);

  // Only fetch limited media for the diaries we got (not all media).
  // row_number ranks each diary's media, and the outer WHERE filters inside
  // SQLite: at most `effectiveMediaLimit` rows per diary reach JS. Ordering by
  // diaryId keeps rows grouped; position + mediaRowId gives a deterministic
  // position ASC, rowid ASC order for ties inside each diary.
  const effectiveMediaLimit = clampMediaLimitPerDiary(mediaLimitPerDiary);
  const mediaPlaceholders = diaryIds.map(() => '?').join(',');
  const mediaRows = await readRows<MediaRow>(
    'home.media',
    `WITH ranked_media AS (
       SELECT m.*, m.rowid AS mediaRowId,
              ROW_NUMBER() OVER (
                PARTITION BY m.diaryId ORDER BY m.position ASC, m.rowid ASC
              ) AS rowNum
       FROM media m
       WHERE m.diaryId IN (${mediaPlaceholders})
     )
     SELECT id, diaryId, type, uri, thumbnail, position
     FROM ranked_media
     WHERE rowNum <= ?
     ORDER BY diaryId ASC, position ASC, mediaRowId ASC`,
    [...diaryIds, effectiveMediaLimit],
  );

  const mediaByDiaryId = new Map<string, MediaItem[]>();
  for (const media of mediaRows) {
    const existing = mediaByDiaryId.get(media.diaryId) ?? [];
    existing.push({
      id: media.id,
      type: media.type,
      uri: media.uri,
      thumbnail: media.thumbnail,
      position: media.position,
    });
    mediaByDiaryId.set(media.diaryId, existing);
  }

  return {
    diaries: diaries.map((diary) => ({
      ...diary,
      media: mediaByDiaryId.get(diary.id) ?? [],
      tags: tagsMap.get(diary.id) ?? [],
    })),
  };
};

/**
 * E07.1 「那年今日」候选：整库只取 id / title / createdAt 三列。
 *
 * 这是 E02.1「无变化 focus 不重查列表」的显式例外：只做一次很轻的全表读，
 * 不 join media / tags、不带 LIMIT（不受首页已加载页限制，E07-REQ-15），
 * 也不改变首页分页、排序与缓存逻辑。日期匹配与排序交给纯函数
 * `getOnThisDayMatches`（src/utils/onThisDay.ts）在 JS 里用本地日历完成。
 */
export const getOnThisDayCandidates = async (): Promise<OnThisDayCandidate[]> => {
  if (!db) throw new Error('Database not initialized');

  return readRows<OnThisDayCandidate>(
    'onThisDay',
    'SELECT id, title, createdAt FROM diaries ORDER BY createdAt DESC',
  );
};

export const getDiaryById = async (id: string): Promise<DiaryEntry | null> => {
  if (!db) throw new Error('Database not initialized');

  const diary = await db.getFirstAsync<DiaryRow>('SELECT * FROM diaries WHERE id = ?', [id]);

  if (!diary) return null;

  const media = await db.getAllAsync<MediaItem>(
    'SELECT * FROM media WHERE diaryId = ? ORDER BY position ASC, rowid ASC',
    [id],
  );

  const tags = await getTagsForDiary(id);

  return { ...diary, media, tags };
};

// Get adjacent diary IDs (previous and next) for navigation
// Optimized: uses LIMIT 1 instead of loading all IDs into memory
export const getAdjacentDiaryIds = async (
  diaryId: string,
): Promise<{ prevId: string | null; nextId: string | null }> => {
  if (!db) throw new Error('Database not initialized');

  // Get the createdAt of the current diary
  const current = await db.getFirstAsync<{ createdAt: number }>(
    'SELECT createdAt FROM diaries WHERE id = ?',
    [diaryId],
  );

  if (!current) {
    return { prevId: null, nextId: null };
  }

  // prevId: older diary (createdAt > current, i.e., higher timestamp = older in time)
  // Ordered ASC so we get the closest older entry
  const prev = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM diaries WHERE createdAt > ? ORDER BY createdAt ASC LIMIT 1',
    [current.createdAt],
  );

  // nextId: newer diary (createdAt < current, i.e., lower timestamp = newer in time)
  // Ordered DESC so we get the closest newer entry
  const next = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM diaries WHERE createdAt < ? ORDER BY createdAt DESC LIMIT 1',
    [current.createdAt],
  );

  return { prevId: prev?.id ?? null, nextId: next?.id ?? null };
};

const buildDiscoveryWhereClause = (
  query: string,
  tagIds: string[],
  timeFilter: TimeFilter,
  selectedDate?: string | null,
  monthFilter?: MonthFilter | null,
): { whereSql: string; params: (string | number)[] } => {
  let whereSql = ' WHERE 1=1';
  const params: (string | number)[] = [];

  if (query.trim()) {
    whereSql += ' AND (title LIKE ? OR content LIKE ?)';
    const searchTerm = `%${query.trim()}%`;
    params.push(searchTerm, searchTerm);
  }

  if (selectedDate) {
    const range = getDateRangeForKey(selectedDate);
    if (range) {
      whereSql += ' AND createdAt >= ? AND createdAt <= ?';
      params.push(range.start, range.end);
    }
  } else if (monthFilter) {
    const startOfMonth = new Date(monthFilter.year, monthFilter.month - 1, 1).getTime();
    const endOfMonth = new Date(monthFilter.year, monthFilter.month, 0, 23, 59, 59, 999).getTime();
    whereSql += ' AND createdAt >= ? AND createdAt <= ?';
    params.push(startOfMonth, endOfMonth);
  } else {
    const now = new Date();
    if (timeFilter === 'week') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      whereSql += ' AND createdAt >= ?';
      params.push(weekAgo.getTime());
    } else if (timeFilter === 'month') {
      const monthAgo = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());
      whereSql += ' AND createdAt >= ?';
      params.push(monthAgo.getTime());
    }
  }

  if (tagIds.length > 0) {
    // OR logic: diary must have ANY of the selected tags
    whereSql += ` AND EXISTS (
      SELECT 1 FROM diary_tags dt
      WHERE dt.diaryId = diaries.id AND dt.tagId IN (${tagIds.map(() => '?').join(',')})
    )`;
    params.push(...tagIds);
  }

  return { whereSql, params };
};

// Search and filter diaries
export const searchDiaries = async (
  query: string,
  tagIds: string[],
  timeFilter: TimeFilter,
  selectedDate?: string | null,
  monthFilter?: MonthFilter | null,
): Promise<DiaryEntry[]> => {
  if (!db) throw new Error('Database not initialized');

  const { whereSql, params } = buildDiscoveryWhereClause(
    query,
    tagIds,
    timeFilter,
    selectedDate,
    monthFilter,
  );
  const diaries = await readRows<DiaryRow>(
    'discovery.diaries',
    `SELECT * FROM diaries${whereSql} ORDER BY createdAt DESC`,
    params,
  );

  const diaryIds = diaries.map((d) => d.id);
  const mediaRows =
    diaryIds.length > 0
      ? await readRows<MediaRow>(
          'discovery.media',
          `SELECT * FROM media WHERE diaryId IN (${diaryIds.map(() => '?').join(',')}) ORDER BY diaryId ASC, position ASC`,
          diaryIds,
        )
      : [];

  const tagsMap = await getTagsForDiaries(diaryIds);

  const mediaByDiaryId = new Map<string, MediaItem[]>();
  for (const media of mediaRows) {
    const existing = mediaByDiaryId.get(media.diaryId) ?? [];
    existing.push({
      id: media.id,
      type: media.type,
      uri: media.uri,
      thumbnail: media.thumbnail,
      position: media.position,
    });
    mediaByDiaryId.set(media.diaryId, existing);
  }

  return diaries.map((diary) => ({
    ...diary,
    media: mediaByDiaryId.get(diary.id) ?? [],
    tags: tagsMap.get(diary.id) ?? [],
  }));
};

const WORD_FREQUENCY_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 词频统计窗口：`now` 往前 30 天所在本地自然日 00:00 起，到 `now` 所在本地自然日
 * 23:59:59.999 为止。窗口是「本地自然日」的纯函数（同一天任何时刻都相同），
 * 与只含本地日期的词频缓存键一致；若上界取 `now`，同一天里未来时间戳的日记会
 * 随着时间推移先被排除、后被包含，却仍命中同一份按日缓存。
 * 起点与基线实现保持同一口径（毫秒减法 + setHours(0,0,0,0) 避免 setMonth 跨月回滚，#7）；
 * 明天及以后的日记仍被排除，自然日滚动后才会进入窗口。
 */
export const getWordFrequencyWindow = (now: Date = new Date()): { start: number; end: number } => {
  const start = new Date(now.getTime() - WORD_FREQUENCY_WINDOW_DAYS * DAY_MS);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return { start: start.getTime(), end: end.getTime() };
};

// Get word frequency from diary content (all diaries in the last 30 days, regardless of filters)
export const getWordFrequency = async (): Promise<Map<string, WordCount>> => {
  if (!db) throw new Error('Database not initialized');

  // 词云口径固定为「近 30 天全部日记」，与搜索词/标签/时间/日期/月份筛选无关（INV-4）。
  const { start, end } = getWordFrequencyWindow();

  const diaries = await readRows<{ content: string }>(
    'discovery.words',
    'SELECT content FROM diaries WHERE createdAt >= ? AND createdAt <= ?',
    [start, end],
  );

  // 分词/词频启发式收敛在 utils/wordcloud（零依赖、无 AI），不外溢到组件
  const wordCount = new Map<string, WordCount>();

  for (const diary of diaries) {
    accumulateWordFrequency(diary.content, wordCount);
  }

  return wordCount;
};

export const createDiary = async (entry: DiaryEntry): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  const connection = db;
  await connection.withTransactionAsync(async () => {
    await connection.runAsync(
      'INSERT INTO diaries (id, title, content, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
      [entry.id, entry.title, entry.content, entry.createdAt, entry.updatedAt],
    );

    for (const media of entry.media) {
      await connection.runAsync(
        'INSERT INTO media (id, diaryId, type, uri, thumbnail, position) VALUES (?, ?, ?, ?, ?, ?)',
        [media.id, entry.id, media.type, media.uri, media.thumbnail || null, media.position ?? 0],
      );
    }

    for (const tag of entry.tags) {
      await connection.runAsync('INSERT OR IGNORE INTO diary_tags (diaryId, tagId) VALUES (?, ?)', [
        entry.id,
        tag.id,
      ]);
    }
  });

  bumpDiaryDataVersion();
};

export const updateDiary = async (entry: DiaryEntry): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  const connection = db;
  await connection.withTransactionAsync(async () => {
    await connection.runAsync(
      'UPDATE diaries SET title = ?, content = ?, createdAt = ?, updatedAt = ? WHERE id = ?',
      [entry.title, entry.content, entry.createdAt, entry.updatedAt, entry.id],
    );

    await connection.runAsync('DELETE FROM media WHERE diaryId = ?', [entry.id]);

    for (const media of entry.media) {
      await connection.runAsync(
        'INSERT INTO media (id, diaryId, type, uri, thumbnail, position) VALUES (?, ?, ?, ?, ?, ?)',
        [media.id, entry.id, media.type, media.uri, media.thumbnail || null, media.position ?? 0],
      );
    }

    await connection.runAsync('DELETE FROM diary_tags WHERE diaryId = ?', [entry.id]);

    for (const tag of entry.tags) {
      await connection.runAsync('INSERT OR IGNORE INTO diary_tags (diaryId, tagId) VALUES (?, ?)', [
        entry.id,
        tag.id,
      ]);
    }
  });

  bumpDiaryDataVersion();
};

/**
 * 只更新 media 行的 thumbnail（视频海报落盘后调用），不触碰日记内容/媒体顺序。
 *
 * 不 bump E02.1 的 diaryDataVersion：thumbnail 不是日记文本，不应让 Discovery 的
 * 词频缓存（按 diary data version + 本地日窗口缓存）失效，也不应让 Home 列表为了
 * 一张封面整组重载；显示侧靠本地 poster 状态 + 确定性文件回退复用即可。
 * 返回 true 表示 media 行存在、已指向 thumbnailUri（SQLite changes 统计匹配行，
 * 同值更新也返回 1）；false 表示该行已不存在（例如生成期间日记被删除）——
 * 调用方据此删掉刚写入的海报文件，避免留下无主海报。
 * 未保存的 Editor 新媒体在 media 表中还没有行，Editor 不调用本 helper。
 */
export const updateMediaThumbnail = async (
  mediaId: string,
  thumbnailUri: string,
): Promise<boolean> => {
  if (!db) throw new Error('Database not initialized');

  const result = await db.runAsync('UPDATE media SET thumbnail = ? WHERE id = ?', [
    thumbnailUri,
    mediaId,
  ]);
  return (result.changes ?? 0) > 0;
};

export const deleteDiary = async (id: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  const connection = db;
  await connection.withTransactionAsync(async () => {
    await connection.runAsync('DELETE FROM diary_tags WHERE diaryId = ?', [id]);
    await connection.runAsync('DELETE FROM media WHERE diaryId = ?', [id]);
    await connection.runAsync('DELETE FROM drafts WHERE diaryId = ?', [id]);
    await connection.runAsync('DELETE FROM drafts WHERE id = ?', [id]);
    await connection.runAsync('DELETE FROM diaries WHERE id = ?', [id]);
  });

  bumpDiaryDataVersion();
};

export const replaceAllData = async (entries: DiaryEntry[], tags: Tag[]): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  const connection = db;
  await connection.withTransactionAsync(async () => {
    await connection.runAsync('DELETE FROM diary_tags');
    await connection.runAsync('DELETE FROM media');
    await connection.runAsync('DELETE FROM diaries');
    await connection.runAsync('DELETE FROM tags');

    for (const tag of tags) {
      await connection.runAsync(
        'INSERT INTO tags (id, name, color, createdAt) VALUES (?, ?, ?, ?)',
        [tag.id, tag.name, tag.color, tag.createdAt],
      );
    }

    for (const entry of entries) {
      await connection.runAsync(
        'INSERT INTO diaries (id, title, content, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
        [entry.id, entry.title, entry.content, entry.createdAt, entry.updatedAt],
      );

      for (const media of entry.media) {
        await connection.runAsync(
          'INSERT INTO media (id, diaryId, type, uri, thumbnail, position) VALUES (?, ?, ?, ?, ?, ?)',
          [media.id, entry.id, media.type, media.uri, media.thumbnail || null, media.position ?? 0],
        );
      }

      for (const tag of entry.tags) {
        await connection.runAsync(
          'INSERT OR IGNORE INTO diary_tags (diaryId, tagId) VALUES (?, ?)',
          [entry.id, tag.id],
        );
      }
    }
  });

  bumpDiaryDataVersion();
};

export const cleanupUnusedTags = async (): Promise<number> => {
  if (!db) throw new Error('Database not initialized');

  const result = await db.runAsync(
    'DELETE FROM tags WHERE id NOT IN (SELECT DISTINCT tagId FROM diary_tags)',
  );

  return result.changes ?? 0;
};

// Draft operations
export interface Draft {
  id: string;
  diaryId: string | null;
  title: string;
  content: string;
  date: string;
  media: MediaItem[];
  tags: Tag[];
  updatedAt: number;
}

export const saveDraft = async (draft: Draft): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  await db.runAsync(
    'INSERT OR REPLACE INTO drafts (id, diaryId, title, content, date, media, tags, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [
      draft.id,
      draft.diaryId,
      draft.title,
      draft.content,
      draft.date,
      JSON.stringify(draft.media),
      JSON.stringify(draft.tags),
      draft.updatedAt,
    ],
  );
};

export const getDraft = async (id: string): Promise<Draft | null> => {
  if (!db) throw new Error('Database not initialized');

  const row = await db.getFirstAsync<{
    id: string;
    diaryId: string | null;
    title: string;
    content: string;
    date: string;
    media: string;
    tags: string;
    updatedAt: number;
  }>('SELECT * FROM drafts WHERE id = ?', [id]);

  if (!row) return null;

  return {
    ...row,
    media: JSON.parse(row.media) as MediaItem[],
    tags: JSON.parse(row.tags) as Tag[],
  };
};

export const getDraftForDiary = async (diaryId: string): Promise<Draft | null> => {
  if (!db) throw new Error('Database not initialized');

  const row = await db.getFirstAsync<{
    id: string;
    diaryId: string | null;
    title: string;
    content: string;
    date: string;
    media: string;
    tags: string;
    updatedAt: number;
  }>('SELECT * FROM drafts WHERE diaryId = ?', [diaryId]);

  if (!row) return null;

  return {
    ...row,
    media: JSON.parse(row.media) as MediaItem[],
    tags: JSON.parse(row.tags) as Tag[],
  };
};

export const deleteDraft = async (id: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized');

  await db.runAsync('DELETE FROM drafts WHERE id = ?', [id]);
};

export const getAllDrafts = async (): Promise<Draft[]> => {
  if (!db) throw new Error('Database not initialized');

  const rows = await db.getAllAsync<{
    id: string;
    diaryId: string | null;
    title: string;
    content: string;
    date: string;
    media: string;
    tags: string;
    updatedAt: number;
  }>('SELECT * FROM drafts ORDER BY updatedAt DESC');

  return rows.map((row) => ({
    ...row,
    media: JSON.parse(row.media) as MediaItem[],
    tags: JSON.parse(row.tags) as Tag[],
  }));
};

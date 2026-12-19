/**
 * E05.2 备份回归：video poster 只是 media.thumbnail（现有字段），因此导出/导入
 * 备份的 thumbnail 往返语义不变（INV-1）。同时验证无 thumbnail 的旧备份仍可导入。
 *
 * 用内存文件系统 + 内存 zip 模拟原生模块，跑真实的 exportBackup/importBackup。
 */
import type { DiaryEntry, Tag } from '../src/types';
import * as DocumentPicker from 'expo-document-picker';
import { exportBackup, importBackup } from '../src/services/backup';
import { getVideoPosterUri } from '../src/services/storage';
import { getMediaFileExtension } from '../src/utils/media';
import { getAllDiaries, getAllTags, replaceAllData } from '../src/services/database';

const mockFiles = new Map<string, string>();
const mockDirs = new Set<string>();
const mockZips = new Map<string, Map<string, string>>();
let mockDbDiaries: DiaryEntry[] = [];
let mockDbTags: Tag[] = [];

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(async (uri: string) => ({
    exists: mockFiles.has(uri) || mockDirs.has(uri) || uri.endsWith('/'),
  })),
  makeDirectoryAsync: jest.fn(async (uri: string) => {
    mockDirs.add(uri);
  }),
  copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    if (!mockFiles.has(from)) throw new Error(`missing source: ${from}`);
    mockFiles.set(to, mockFiles.get(from)!);
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    if (uri.endsWith('/')) {
      for (const key of [...mockFiles.keys()]) {
        if (key.startsWith(uri)) mockFiles.delete(key);
      }
      mockDirs.delete(uri);
      return;
    }
    mockFiles.delete(uri);
  }),
  readAsStringAsync: jest.fn(async (uri: string) => {
    const content = mockFiles.get(uri);
    if (content === undefined) throw new Error(`missing file: ${uri}`);
    return content;
  }),
  writeAsStringAsync: jest.fn(async (uri: string, content: string) => {
    mockFiles.set(uri, content);
  }),
  readDirectoryAsync: jest.fn(async (dir: string) => {
    const names: string[] = [];
    for (const key of mockFiles.keys()) {
      if (!key.startsWith(dir)) continue;
      const rest = key.slice(dir.length);
      if (!rest.includes('/')) names.push(rest);
    }
    return names;
  }),
  documentDirectory: 'file:///documents/',
  cacheDirectory: 'file:///cache/',
}));

jest.mock('react-native-zip-archive', () => ({
  zip: jest.fn(async (sourceDir: string, zipPath: string) => {
    const entries = new Map<string, string>();
    for (const [path, content] of mockFiles) {
      if (path.startsWith(sourceDir)) entries.set(path.slice(sourceDir.length), content);
    }
    mockZips.set(zipPath, entries);
    // 让 exportBackup 的「zip 文件存在且非 0 字节」校验通过。
    mockFiles.set(zipPath, 'zip-bytes');
  }),
  unzip: jest.fn(async (zipPath: string, targetDir: string) => {
    const entries = mockZips.get(zipPath);
    if (!entries) throw new Error(`zip not found: ${zipPath}`);
    for (const [rel, content] of entries) mockFiles.set(targetDir + rel, content);
  }),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => false),
  shareAsync: jest.fn(),
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('../src/services/database', () => ({
  getAllDiaries: jest.fn(),
  getAllTags: jest.fn(),
  replaceAllData: jest.fn(),
  SCHEMA_VERSION: 3,
}));

const mockedGetAllDiaries = jest.mocked(getAllDiaries);
const mockedGetAllTags = jest.mocked(getAllTags);
const mockedReplaceAllData = jest.mocked(replaceAllData);
const mockedGetDocumentAsync = jest.mocked(DocumentPicker.getDocumentAsync);

const NOW = 1_760_000_000_000;
const VIDEO_URI = 'file:///documents/media/clip-1.mp4';
const VIDEO2_URI = 'file:///documents/media/clip-2.mp4';
const POSTER_URI = getVideoPosterUri('video-1');
// video-2 没有 thumbnail，但旧数据里可能仍留有同名确定性海报文件（应被导入清理）。
const DETERMINISTIC_POSTER_2 = getVideoPosterUri('video-2');

const videoMedia = () => ({
  id: 'video-1',
  type: 'video' as const,
  uri: VIDEO_URI,
  thumbnail: POSTER_URI,
  position: 0,
});

const video2Media = () => ({
  id: 'video-2',
  type: 'video' as const,
  uri: VIDEO2_URI,
  position: 1,
});

const makeDiary = (media = [videoMedia(), video2Media()]): DiaryEntry => ({
  id: 'diary-1',
  title: '有视频的日记',
  content: '正文',
  media,
  tags: [],
  createdAt: NOW,
  updatedAt: NOW,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockDirs.clear();
  mockZips.clear();
  mockDbDiaries = [makeDiary()];
  mockDbTags = [];
  mockFiles.set(VIDEO_URI, 'video-bytes');
  mockFiles.set(VIDEO2_URI, 'video-2-bytes');
  mockFiles.set(POSTER_URI, 'poster-jpeg-bytes');
  mockFiles.set(DETERMINISTIC_POSTER_2, 'video-2-deterministic-jpeg');

  mockedGetAllDiaries.mockImplementation(async () => mockDbDiaries);
  mockedGetAllTags.mockImplementation(async () => mockDbTags);
  mockedReplaceAllData.mockResolvedValue(undefined);
});

describe('E05.2 备份 thumbnail 往返不变', () => {
  it('export 把 video thumbnail 作为 media/<id>_thumb.<ext> 写入 zip；import 还原为新文件并写回 media.thumbnail', async () => {
    const exported = await exportBackup();

    // 导出：manifest 仍用 thumbnailRelativePath 记录海报，zip 里有视频 + 海报两份文件。
    const zipEntries = mockZips.get(exported.uri);
    expect(zipEntries).toBeDefined();
    const manifest = JSON.parse(zipEntries!.get('backup-manifest.json') ?? '{}') as {
      diaries: { media: { thumbnailRelativePath?: string; relativePath: string }[] }[];
    };
    const ext = getMediaFileExtension(videoMedia());
    expect(manifest.diaries[0].media).toHaveLength(2);
    expect(manifest.diaries[0].media[0].relativePath).toBe('media/video-1.mp4');
    expect(manifest.diaries[0].media[0].thumbnailRelativePath).toBe(`media/video-1_thumb.${ext}`);
    expect(zipEntries!.get('media/video-1_thumb.' + ext)).toBe('poster-jpeg-bytes');
    expect(manifest.diaries[0].media[1].relativePath).toBe('media/video-2.mp4');
    expect(manifest.diaries[0].media[1].thumbnailRelativePath).toBeUndefined();

    // 导入同一份备份（选择器返回刚导出的 zip）。
    mockedGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: exported.uri, name: 'backup.zip', size: 1 }],
    } as never);

    await importBackup();

    expect(mockedReplaceAllData).toHaveBeenCalledTimes(1);
    const [entries] = mockedReplaceAllData.mock.calls[0];
    expect(entries).toHaveLength(1);
    expect(entries[0].media).toHaveLength(2);
    const importedMedia = entries[0].media[0];
    expect(importedMedia.id).toBe('video-1');
    expect(importedMedia.type).toBe('video');
    // 导入的 thumbnail 是复制进 media 目录的新文件（*_thumb.jpg），内容仍是海报 JPEG。
    expect(importedMedia.thumbnail).toBeDefined();
    expect(importedMedia.thumbnail).not.toBe(POSTER_URI);
    expect(importedMedia.thumbnail!.startsWith('file:///documents/media/')).toBe(true);
    expect(importedMedia.thumbnail!.endsWith('_thumb.jpg')).toBe(true);
    expect(mockFiles.get(importedMedia.thumbnail!)).toBe('poster-jpeg-bytes');
    // 无 thumbnail 的第二个视频仍正常导入。
    const importedMedia2 = entries[0].media[1];
    expect(importedMedia2.id).toBe('video-2');
    expect(importedMedia2.thumbnail).toBeUndefined();
    expect(mockFiles.has(importedMedia2.uri)).toBe(true);

    // 导入后旧媒体文件被清理：旧视频 + 旧 thumbnail，以及每个旧视频的确定性海报
    // 文件（含没有 thumbnail 的 video-2 的 video-poster-<hex>.jpg —— 快速评审 #7）。
    expect(mockFiles.has(VIDEO_URI)).toBe(false);
    expect(mockFiles.has(VIDEO2_URI)).toBe(false);
    expect(mockFiles.has(POSTER_URI)).toBe(false);
    expect(mockFiles.has(DETERMINISTIC_POSTER_2)).toBe(false);
    expect(mockFiles.has(importedMedia.uri)).toBe(true);
  });

  it('旧备份（无 thumbnailRelativePath）仍能导入：media.thumbnail 为空，不阻塞（INV-1）', async () => {
    const legacyZip = 'file:///cache/legacy-backup.zip';
    mockZips.set(
      legacyZip,
      new Map<string, string>([
        [
          'backup-manifest.json',
          JSON.stringify({
            version: 2,
            schemaVersion: 3,
            exportedAt: new Date(NOW).toISOString(),
            appVersion: '1.0.0',
            tags: [],
            diaries: [
              {
                id: 'legacy-diary',
                title: '旧视频日记',
                content: '旧内容',
                createdAt: NOW,
                updatedAt: NOW,
                tags: [],
                media: [
                  {
                    id: 'legacy-video',
                    type: 'video',
                    relativePath: 'media/legacy-video.mp4',
                    mimeType: 'video/mp4',
                    position: 0,
                  },
                ],
              },
            ],
          }),
        ],
        ['media/legacy-video.mp4', 'legacy-video-bytes'],
      ]),
    );
    mockDbDiaries = [];
    mockedGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: legacyZip, name: 'legacy.zip', size: 1 }],
    } as never);

    await importBackup();

    expect(mockedReplaceAllData).toHaveBeenCalledTimes(1);
    const [entries] = mockedReplaceAllData.mock.calls[0];
    expect(entries[0].id).toBe('legacy-diary');
    expect(entries[0].media[0].id).toBe('legacy-video');
    expect(entries[0].media[0].thumbnail).toBeUndefined();
    expect(mockFiles.has(entries[0].media[0].uri)).toBe(true);
  });
});

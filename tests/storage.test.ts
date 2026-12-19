import {
  deleteDiaryMedia,
  deleteMedia,
  deleteVideoPoster,
  ensureMediaDir,
  getMediaDir,
  getVideoPosterFileName,
  getVideoPosterUri,
  saveMedia,
  saveVideoPoster,
} from '../src/services/storage';
import type { MediaItem } from '../src/types';

// Mock expo-file-system/legacy，用内存对象记录调用与目录状态。
const mockGetInfoAsync = jest.fn();
const mockCopyAsync = jest.fn();
const mockDeleteAsync = jest.fn();
const mockMoveAsync = jest.fn();
const mockMakeDirectoryAsync = jest.fn();

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: (...args: unknown[]) => mockGetInfoAsync(...args),
  copyAsync: (...args: unknown[]) => mockCopyAsync(...args),
  deleteAsync: (...args: unknown[]) => mockDeleteAsync(...args),
  moveAsync: (...args: unknown[]) => mockMoveAsync(...args),
  makeDirectoryAsync: (...args: unknown[]) => mockMakeDirectoryAsync(...args),
  documentDirectory: 'file:///documents/',
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('getMediaDir', () => {
  it('返回 documentDirectory + media/ 路径', () => {
    expect(getMediaDir()).toBe('file:///documents/media/');
  });
});

describe('ensureMediaDir', () => {
  it('目录已存在时不创建', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    await ensureMediaDir();
    expect(mockMakeDirectoryAsync).not.toHaveBeenCalled();
  });

  it('目录不存在时创建', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: false });
    await ensureMediaDir();
    expect(mockMakeDirectoryAsync).toHaveBeenCalledWith('file:///documents/media/', {
      intermediates: true,
    });
  });
});

describe('saveMedia', () => {
  it('确保目录存在并复制到 media/ 下', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    mockCopyAsync.mockResolvedValue(undefined);

    const result = await saveMedia('file:///tmp/src.jpg', 'abc123.jpg');

    expect(mockCopyAsync).toHaveBeenCalledWith({
      from: 'file:///tmp/src.jpg',
      to: 'file:///documents/media/abc123.jpg',
    });
    expect(result).toBe('file:///documents/media/abc123.jpg');
  });
});

describe('deleteMedia', () => {
  it('文件存在时删除', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    await deleteMedia('file:///documents/media/a.jpg');
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///documents/media/a.jpg');
  });

  it('文件不存在时跳过删除', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: false });
    await deleteMedia('file:///documents/media/a.jpg');
    expect(mockDeleteAsync).not.toHaveBeenCalled();
  });

  it('getInfoAsync 抛错时不抛出（吞掉并 warn）', async () => {
    mockGetInfoAsync.mockRejectedValue(new Error('boom'));
    await expect(deleteMedia('file:///documents/media/a.jpg')).resolves.toBeUndefined();
  });
});

describe('deleteDiaryMedia', () => {
  it('删除每条媒体的 uri 与缩略图，并清理视频的确定性海报文件', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    const media: MediaItem[] = [
      { id: '1', type: 'image', uri: 'file:///a.jpg', thumbnail: 'file:///a_thumb.jpg' },
      { id: '2', type: 'video', uri: 'file:///b.mp4' },
    ];

    await deleteDiaryMedia(media);

    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///a.jpg');
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///a_thumb.jpg');
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///b.mp4');
    // E05.2：即使 thumbnail 为空，也按确定性文件名清掉可能存在的海报（id '2' → hex '32'）。
    expect(mockDeleteAsync).toHaveBeenCalledWith(getVideoPosterUri('2'));
    expect(mockDeleteAsync).toHaveBeenCalledTimes(4);
  });

  it('视频 thumbnail 就是确定性海报路径时不会重复删除同一个文件', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    const poster = getVideoPosterUri('v1');
    const media: MediaItem[] = [
      { id: 'v1', type: 'video', uri: 'file:///b.mp4', thumbnail: poster },
    ];

    await deleteDiaryMedia(media);

    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///b.mp4');
    expect(mockDeleteAsync).toHaveBeenCalledWith(poster);
    expect(mockDeleteAsync).toHaveBeenCalledTimes(2);
  });
});

describe('视频海报路径与文件助手（E05.2）', () => {
  it('getVideoPosterUri 对完整 media id 做 UTF-8 十六进制编码（文件安全且无碰撞）', () => {
    // 'abc-123' 的 UTF-8 字节：61 62 63 2d 31 32 33
    expect(getVideoPosterFileName('abc-123')).toBe('video-poster-6162632d313233.jpg');
    expect(getVideoPosterUri('abc-123')).toBe(
      'file:///documents/media/video-poster-6162632d313233.jpg',
    );
    // 'a/b:c*' → 61 2f 62 3a 63 2a
    expect(getVideoPosterFileName('a/b:c*')).toBe('video-poster-612f623a632a.jpg');
    expect(getVideoPosterUri('a/b:c*')).toBe(
      'file:///documents/media/video-poster-612f623a632a.jpg',
    );
  });

  it('不同 media id 不会因有损字符清洗或大小写折叠而共用同一个文件名', () => {
    const ids = ['a/b', 'a_b', 'a:b', 'a?b', 'Ab', 'ab', 'video-1', 'video_1', '视频', 'a', ''];
    const names = ids.map((id) => getVideoPosterFileName(id).toLowerCase());
    expect(new Set(names).size).toBe(ids.length);

    expect(getVideoPosterUri('a/b')).not.toBe(getVideoPosterUri('a_b'));
    expect(getVideoPosterUri('Ab').toLowerCase()).not.toBe(getVideoPosterUri('ab'));
    expect(getVideoPosterFileName('视频')).toMatch(/^video-poster-[0-9a-f]+\.jpg$/);
  });

  it('saveVideoPoster 先写 .part 临时文件再 move 到确定性路径，并总是删除临时截图', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    mockCopyAsync.mockResolvedValue(undefined);
    mockMoveAsync.mockResolvedValue(undefined);

    const uri = await saveVideoPoster('v1', 'file:///tmp/capture-1.jpg');
    const dest = getVideoPosterUri('v1');

    expect(uri).toBe(dest);
    expect(mockCopyAsync).toHaveBeenCalledWith({
      from: 'file:///tmp/capture-1.jpg',
      to: `${dest}.part`,
    });
    // 覆盖前清理目标（部分平台 move 到已存在路径会失败）。
    expect(mockDeleteAsync).toHaveBeenCalledWith(dest, { idempotent: true });
    expect(mockMoveAsync).toHaveBeenCalledWith({ from: `${dest}.part`, to: dest });
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///tmp/capture-1.jpg', { idempotent: true });
  });

  it('saveVideoPoster 复制中途失败：只留下 .part 半成品并被清掉，最终路径不出现坏海报', async () => {
    const files = new Set<string>(['file:///documents/media/']);
    mockGetInfoAsync.mockImplementation(async (uri: string) => ({ exists: files.has(uri) }));
    mockCopyAsync.mockImplementation(async ({ to }: { to: string }) => {
      files.add(to); // 模拟 copy 写了半截 .part 后失败
      throw new Error('disk full');
    });
    mockDeleteAsync.mockImplementation(async (uri: string) => {
      files.delete(uri);
    });
    mockMoveAsync.mockResolvedValue(undefined);

    await expect(saveVideoPoster('v1', 'file:///tmp/capture-1.jpg')).rejects.toThrow('disk full');

    const dest = getVideoPosterUri('v1');
    expect(files.has(dest)).toBe(false);
    expect(files.has(`${dest}.part`)).toBe(false);
    expect(mockMoveAsync).not.toHaveBeenCalled();
    // 临时截图照常清理。
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///tmp/capture-1.jpg', { idempotent: true });
  });

  it('saveVideoPoster 在 move 阶段失败：清掉 .part 并抛出（不留下可被信任的最终文件）', async () => {
    const files = new Set<string>();
    mockGetInfoAsync.mockImplementation(async (uri: string) => ({ exists: files.has(uri) }));
    mockCopyAsync.mockImplementation(async ({ to }: { to: string }) => {
      files.add(to);
    });
    mockMoveAsync.mockRejectedValue(new Error('rename failed'));
    mockDeleteAsync.mockImplementation(async (uri: string) => {
      files.delete(uri);
    });

    await expect(saveVideoPoster('v1', 'file:///tmp/capture-1.jpg')).rejects.toThrow(
      'rename failed',
    );
    const dest = getVideoPosterUri('v1');
    expect(files.has(dest)).toBe(false);
    expect(files.has(`${dest}.part`)).toBe(false);
  });

  it('saveVideoPoster 覆盖旧海报：新文件完整就位后才替换旧文件', async () => {
    const files = new Map<string, string>();
    const dest = getVideoPosterUri('v1');
    files.set('file:///tmp/capture-2.jpg', 'new-jpeg');
    files.set(dest, 'old-jpeg');
    mockGetInfoAsync.mockImplementation(async (uri: string) => ({ exists: files.has(uri) }));
    mockCopyAsync.mockImplementation(async ({ from, to }: { from: string; to: string }) => {
      files.set(to, files.get(from)!);
    });
    mockDeleteAsync.mockImplementation(async (uri: string) => {
      files.delete(uri);
    });
    mockMoveAsync.mockImplementation(async ({ from, to }: { from: string; to: string }) => {
      files.set(to, files.get(from)!);
      files.delete(from);
    });

    const uri = await saveVideoPoster('v1', 'file:///tmp/capture-2.jpg');

    expect(uri).toBe(dest);
    expect(files.get(dest)).toBe('new-jpeg');
    expect(files.has(`${dest}.part`)).toBe(false);
    expect(files.has('file:///tmp/capture-2.jpg')).toBe(false);
  });

  it('deleteVideoPoster 只删除确定性海报文件，文件不存在时静默', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    await deleteVideoPoster('v1');
    expect(mockDeleteAsync).toHaveBeenCalledWith(getVideoPosterUri('v1'));

    mockDeleteAsync.mockClear();
    mockGetInfoAsync.mockResolvedValue({ exists: false });
    await expect(deleteVideoPoster('v1')).resolves.toBeUndefined();
    expect(mockDeleteAsync).not.toHaveBeenCalled();
  });
});

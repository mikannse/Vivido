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
const mockMakeDirectoryAsync = jest.fn();

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: (...args: unknown[]) => mockGetInfoAsync(...args),
  copyAsync: (...args: unknown[]) => mockCopyAsync(...args),
  deleteAsync: (...args: unknown[]) => mockDeleteAsync(...args),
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
    // E05.2：即使 thumbnail 为空，也按确定性文件名清掉可能存在的 video-poster-2.jpg。
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///documents/media/video-poster-2.jpg');
    expect(mockDeleteAsync).toHaveBeenCalledTimes(4);
  });

  it('视频 thumbnail 就是确定性海报路径时不会重复删除同一个文件', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    const poster = 'file:///documents/media/video-poster-v1.jpg';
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
  it('getVideoPosterUri 由 media id 派生确定性文件名并清理非法字符', () => {
    expect(getVideoPosterFileName('abc-123')).toBe('video-poster-abc-123.jpg');
    expect(getVideoPosterUri('abc-123')).toBe('file:///documents/media/video-poster-abc-123.jpg');
    expect(getVideoPosterFileName('a/b:c*')).toBe('video-poster-a_b_c_.jpg');
    expect(getVideoPosterUri('a/b:c*')).toBe('file:///documents/media/video-poster-a_b_c_.jpg');
  });

  it('saveVideoPoster 确保目录、复制到确定性路径并总是删除临时截图', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    mockCopyAsync.mockResolvedValue(undefined);

    const uri = await saveVideoPoster('v1', 'file:///tmp/capture-1.jpg');

    expect(uri).toBe('file:///documents/media/video-poster-v1.jpg');
    expect(mockCopyAsync).toHaveBeenCalledWith({
      from: 'file:///tmp/capture-1.jpg',
      to: 'file:///documents/media/video-poster-v1.jpg',
    });
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///tmp/capture-1.jpg', {
      idempotent: true,
    });
  });

  it('saveVideoPoster 复制失败时仍清理临时截图并抛出（由调用方回退）', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    mockCopyAsync.mockRejectedValue(new Error('disk full'));

    await expect(saveVideoPoster('v1', 'file:///tmp/capture-1.jpg')).rejects.toThrow('disk full');
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///tmp/capture-1.jpg', {
      idempotent: true,
    });
  });

  it('deleteVideoPoster 只删除确定性海报文件，文件不存在时静默', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    await deleteVideoPoster('v1');
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///documents/media/video-poster-v1.jpg');

    mockDeleteAsync.mockClear();
    mockGetInfoAsync.mockResolvedValue({ exists: false });
    await expect(deleteVideoPoster('v1')).resolves.toBeUndefined();
    expect(mockDeleteAsync).not.toHaveBeenCalled();
  });
});

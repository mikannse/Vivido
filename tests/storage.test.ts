import {
  deleteDiaryMedia,
  deleteMedia,
  ensureMediaDir,
  getMediaDir,
  saveMedia,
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
  it('删除每条媒体的 uri 与缩略图', async () => {
    mockGetInfoAsync.mockResolvedValue({ exists: true });
    const media: MediaItem[] = [
      { id: '1', type: 'image', uri: 'file:///a.jpg', thumbnail: 'file:///a_thumb.jpg' },
      { id: '2', type: 'video', uri: 'file:///b.mp4' },
    ];

    await deleteDiaryMedia(media);

    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///a.jpg');
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///a_thumb.jpg');
    expect(mockDeleteAsync).toHaveBeenCalledWith('file:///b.mp4');
    expect(mockDeleteAsync).toHaveBeenCalledTimes(3);
  });
});

import {
  assignMediaPositions,
  getExtensionFromValue,
  getMediaFileExtension,
  getOrderedMedia,
  isGif,
} from '../src/utils/media';
import type { MediaItem } from '../src/types';

const media = (overrides: Partial<MediaItem> = {}): MediaItem => ({
  id: '1',
  type: 'image',
  uri: 'file:///media/1.jpg',
  ...overrides,
});

describe('getExtensionFromValue', () => {
  it('从 URI 提取扩展名并转为小写', () => {
    expect(getExtensionFromValue('file:///media/photo.JPG')).toBe('jpg');
  });

  it('剥离查询串后再提取', () => {
    expect(getExtensionFromValue('file:///media/a.png?foo=bar')).toBe('png');
  });

  it('无扩展名返回 null', () => {
    expect(getExtensionFromValue('file:///media/noext')).toBeNull();
  });

  it('空值返回 null', () => {
    expect(getExtensionFromValue(null)).toBeNull();
    expect(getExtensionFromValue(undefined)).toBeNull();
    expect(getExtensionFromValue('')).toBeNull();
  });
});

describe('assignMediaPositions', () => {
  it('按数组顺序写入 position', () => {
    const result = assignMediaPositions([media({ id: 'a' }), media({ id: 'b' })]);
    expect(result.map((m) => m.position)).toEqual([0, 1]);
  });
});

describe('getOrderedMedia', () => {
  it('按 position 升序排序', () => {
    const input = [
      media({ id: 'c', position: 2 }),
      media({ id: 'a', position: 0 }),
      media({ id: 'b', position: 1 }),
    ];
    expect(getOrderedMedia(input).map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });

  it('无 position 时回退到原始 index', () => {
    const input = [media({ id: 'x' }), media({ id: 'y' })];
    expect(getOrderedMedia(input).map((m) => m.id)).toEqual(['x', 'y']);
  });

  it('不修改原数组', () => {
    const input = [media({ id: 'b', position: 1 }), media({ id: 'a', position: 0 })];
    getOrderedMedia(input);
    expect(input.map((m) => m.id)).toEqual(['b', 'a']);
  });
});

describe('isGif', () => {
  it('识别 mimeType 含 gif', () => {
    expect(isGif({ uri: 'file:///a', mimeType: 'image/gif' })).toBe(true);
  });

  it('识别 fileName 以 .gif 结尾', () => {
    expect(isGif({ uri: 'file:///a', fileName: 'anim.gif' })).toBe(true);
  });

  it('识别 uri 以 .gif 结尾', () => {
    expect(isGif({ uri: 'file:///anim.gif' })).toBe(true);
  });

  it('非 GIF 返回 false', () => {
    expect(isGif({ uri: 'file:///a.jpg', mimeType: 'image/jpeg' })).toBe(false);
  });
});

describe('getMediaFileExtension', () => {
  it('优先返回 GIF', () => {
    const item = {
      type: 'image' as const,
      uri: 'file:///a.gif',
      fileName: 'a.jpg',
      mimeType: 'image/jpeg',
    };
    expect(getMediaFileExtension(item)).toBe('gif');
  });

  it('优先使用 fileName 扩展名', () => {
    const item = { type: 'image' as const, uri: 'file:///x', fileName: 'photo.png' };
    expect(getMediaFileExtension(item)).toBe('png');
  });

  it('fileName 缺省时回退到 uri', () => {
    const item = { type: 'image' as const, uri: 'file:///photo.webp' };
    expect(getMediaFileExtension(item)).toBe('webp');
  });

  it('fileName/uri 均无扩展名时回退到 mimeType', () => {
    const item = { type: 'image' as const, uri: 'file:///noext', mimeType: 'image/heic' };
    expect(getMediaFileExtension(item)).toBe('heic');
  });

  it('全部缺省时按 type 给默认扩展名', () => {
    expect(getMediaFileExtension({ type: 'video', uri: 'file:///noext' })).toBe('mp4');
    expect(getMediaFileExtension({ type: 'audio', uri: 'file:///noext' })).toBe('m4a');
    expect(getMediaFileExtension({ type: 'image', uri: 'file:///noext' })).toBe('jpg');
  });

  it('导入的音频优先使用文件名扩展名', () => {
    const item = { type: 'audio' as const, uri: 'file:///cache/tmp', fileName: 'song.MP3' };
    expect(getMediaFileExtension(item)).toBe('mp3');
  });

  it('导入的音频无扩展名线索时回退到 mimeType', () => {
    expect(
      getMediaFileExtension({ type: 'audio', uri: 'file:///cache/tmp', mimeType: 'audio/mpeg' }),
    ).toBe('mp3');
    expect(
      getMediaFileExtension({ type: 'audio', uri: 'file:///cache/tmp', mimeType: 'audio/x-wav' }),
    ).toBe('wav');
    expect(
      getMediaFileExtension({ type: 'audio', uri: 'file:///cache/tmp', mimeType: 'audio/ogg' }),
    ).toBe('ogg');
  });
});

import {
  getInfoAsync,
  copyAsync,
  deleteAsync,
  makeDirectoryAsync,
  moveAsync,
  documentDirectory,
} from 'expo-file-system/legacy';
import { MediaItem } from '../types';

const MEDIA_DIR = documentDirectory + 'media/';

export const MEDIA_DIR_PATH = MEDIA_DIR;

export const VIDEO_POSTER_FILE_PREFIX = 'video-poster-';

/**
 * media id → 文件名安全的无碰撞编码：UTF-8 字节的十六进制（只含 0-9a-f）。
 * 不能用「非法字符替换成 _」这类有损清洗：backup 导入的任意 id 里 a/b、a_b 会
 * 映射到同一文件名；全小写十六进制同时满足 iOS/Android 大小写不敏感文件系统。
 */
const encodeMediaIdForFileName = (mediaId: string): string => {
  let hex = '';
  const pushByte = (byte: number): void => {
    hex += byte.toString(16).padStart(2, '0');
  };

  for (let index = 0; index < mediaId.length; index += 1) {
    let codePoint = mediaId.charCodeAt(index);
    if (codePoint >= 0xd800 && codePoint <= 0xdbff && index + 1 < mediaId.length) {
      const next = mediaId.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint = ((codePoint - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        index += 1;
      } else {
        codePoint = 0xfffd;
      }
    } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
      codePoint = 0xfffd;
    }

    if (codePoint < 0x80) {
      pushByte(codePoint);
    } else if (codePoint < 0x800) {
      pushByte(0xc0 | (codePoint >> 6));
      pushByte(0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      pushByte(0xe0 | (codePoint >> 12));
      pushByte(0x80 | ((codePoint >> 6) & 0x3f));
      pushByte(0x80 | (codePoint & 0x3f));
    } else {
      pushByte(0xf0 | (codePoint >> 18));
      pushByte(0x80 | ((codePoint >> 12) & 0x3f));
      pushByte(0x80 | ((codePoint >> 6) & 0x3f));
      pushByte(0x80 | (codePoint & 0x3f));
    }
  }

  return hex;
};

// 视频海报的确定性文件名：由 media id 无碰撞编码派生（video-poster-<hex>.jpg），
// 重复生成/清理都指向同一个文件；编码对完整 id 是单射的。
export const getVideoPosterFileName = (mediaId: string): string =>
  `${VIDEO_POSTER_FILE_PREFIX}${encodeMediaIdForFileName(mediaId)}.jpg`;

export const getVideoPosterUri = (mediaId: string): string =>
  MEDIA_DIR + getVideoPosterFileName(mediaId);

export const ensureMediaDir = async (): Promise<void> => {
  const dirInfo = await getInfoAsync(MEDIA_DIR);
  if (!dirInfo.exists) {
    await makeDirectoryAsync(MEDIA_DIR, { intermediates: true });
  }
};

export const saveMedia = async (sourceUri: string, fileName: string): Promise<string> => {
  await ensureMediaDir();
  const destUri = MEDIA_DIR + fileName;
  await copyAsync({ from: sourceUri, to: destUri });
  return destUri;
};

export const deleteMedia = async (uri: string): Promise<void> => {
  try {
    const fileInfo = await getInfoAsync(uri);
    if (fileInfo.exists) {
      await deleteAsync(uri);
    }
  } catch (error) {
    console.warn('Failed to delete media:', error);
  }
};

/**
 * 把 view-shot 捕获的临时海报文件迁入 media 目录（确定性路径）。
 *
 * 先复制到同目录的 `.part` 临时文件，确认复制成功后再替换最终文件：copy 中途失败
 * 只会在 `.part` 留半成品并在这里清掉，不会让「存在即有效」的确定性海报路径
 * 被一个损坏/不完整文件永久占据。临时捕获文件无论成功失败都会删除；
 * 成功返回持久化的 file:// URI。
 */
export const saveVideoPoster = async (mediaId: string, sourceUri: string): Promise<string> => {
  const destUri = getVideoPosterUri(mediaId);
  const stagingUri = `${destUri}.part`;
  try {
    await ensureMediaDir();
    try {
      await copyAsync({ from: sourceUri, to: stagingUri });
      // 目标可能存在旧的损坏海报：先删再 move（部分平台 move 到已存在路径会失败）。
      await deleteAsync(destUri, { idempotent: true });
      await moveAsync({ from: stagingUri, to: destUri });
      return destUri;
    } catch (error) {
      await deleteMedia(stagingUri);
      throw error;
    }
  } finally {
    try {
      await deleteAsync(sourceUri, { idempotent: true });
    } catch (error) {
      console.warn('Failed to clean up temporary video poster:', error);
    }
  }
};

/** 删除某个视频的持久化海报；文件不存在时静默（deleteMedia 已吞掉错误）。 */
export const deleteVideoPoster = async (mediaId: string): Promise<void> => {
  await deleteMedia(getVideoPosterUri(mediaId));
};

export const deleteDiaryMedia = async (media: MediaItem[]): Promise<void> => {
  const deleted = new Set<string>();
  const deleteOnce = async (uri: string | undefined): Promise<void> => {
    if (!uri || deleted.has(uri)) return;
    deleted.add(uri);
    await deleteMedia(uri);
  };

  for (const item of media) {
    await deleteOnce(item.uri);
    await deleteOnce(item.thumbnail);
    // 即使旧视频的 thumbnail 为空（或在别处），也按确定性文件名清掉可能存在的海报。
    if (item.type === 'video') {
      await deleteOnce(getVideoPosterUri(item.id));
    }
  }
};

export const getMediaDir = (): string => MEDIA_DIR;

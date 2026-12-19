import {
  getInfoAsync,
  copyAsync,
  deleteAsync,
  makeDirectoryAsync,
  documentDirectory,
} from 'expo-file-system/legacy';
import { MediaItem } from '../types';

const MEDIA_DIR = documentDirectory + 'media/';

export const MEDIA_DIR_PATH = MEDIA_DIR;

export const VIDEO_POSTER_FILE_PREFIX = 'video-poster-';

// 视频海报的确定性文件名：由 media id 派生，重复生成/清理都指向同一个文件。
// 只保留文件名安全字符，避免 media id 里的分隔符破坏 media 目录结构。
export const getVideoPosterFileName = (mediaId: string): string => {
  const safeId = mediaId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${VIDEO_POSTER_FILE_PREFIX}${safeId}.jpg`;
};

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
 * 临时文件无论成功失败都会删除；成功返回持久化的 file:// URI。
 */
export const saveVideoPoster = async (mediaId: string, sourceUri: string): Promise<string> => {
  try {
    await ensureMediaDir();
    const destUri = getVideoPosterUri(mediaId);
    await copyAsync({ from: sourceUri, to: destUri });
    return destUri;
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

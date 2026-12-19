import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer } from 'expo-video';
import type { SharedRefType } from 'expo';
import { captureRef } from 'react-native-view-shot';
import { updateMediaThumbnail } from '../services/database';
import { deleteMedia, deleteVideoPoster, saveVideoPoster } from '../services/storage';
import { findStoredVideoPoster, runVideoPosterTask } from '../services/videoPoster';

interface VideoPosterProps {
  thumbnailUri?: string;
  videoUri?: string;
  /**
   * media 行 id。提供时海报按该 id 持久化（video-poster-<id>.jpg）并共用去重表；
   * 旧视频首见补全需要它把文件 URI 写回 media.thumbnail。缺省时保持旧的
   * 「仅内存缩略图」行为（不落盘）。
   */
  mediaId?: string;
  style?: StyleProp<ViewStyle>;
  label?: string;
  enableGeneratedThumbnail?: boolean;
  /**
   * 海报落盘后是否顺手写 media.thumbnail。已发布到 media 表的视频（卡片/详情）为
   * true；Editor 里尚未保存的新选视频还没有 media 行，由 Editor 更新状态、保存时
   * createDiary/updateDiary 一并写入，故传 false（不产生无效 SQL / 版本变化）。
   */
  persistThumbnailToDatabase?: boolean;
  /** 海报已落盘（新生成，或发现确定性文件已存在）时触发，用于同步调用方状态。 */
  onPosterPersisted?: (thumbnailUri: string) => void;
  /** 一次补全尝试结束（成功 URI / 失败 null）；Editor 选片队列用它收尾。 */
  onPosterSettled?: (thumbnailUri: string | null) => void;
}

const VIDEO_POSTER_DISPLAY_TIMEOUT_MS = 8000;

type DisplayGate = {
  promise: Promise<boolean>;
  resolve: (displayed: boolean) => void;
};

const releaseSharedRef = (sharedRef: unknown): void => {
  const thumbnail = sharedRef as { release?: () => void } | null;
  thumbnail?.release?.();
};

const PosterFallback: React.FC<{ label: string }> = ({ label }) => (
  <View style={styles.fallback} testID="video-poster-fallback">
    <Text style={styles.fallbackTitle}>{label}</Text>
    <Text style={styles.fallbackSubtitle}>点击播放</Text>
  </View>
);

// 播放按钮只是 UI 覆盖层，放在捕获节点之外，避免被截进海报。
const PlayOverlay: React.FC = () => (
  <View style={styles.overlay} testID="video-poster-overlay">
    <View style={styles.playButton}>
      <Text style={styles.playIcon}>▶</Text>
    </View>
  </View>
);

interface GeneratingVideoPosterProps {
  mediaId?: string;
  videoUri: string;
  label: string;
  persistThumbnailToDatabase: boolean;
  onPersisted: (thumbnailUri: string) => void;
  onSettled: (thumbnailUri: string | null) => void;
}

/**
 * 只在「缺海报且开启生成」时挂载：有已存海报时外层根本不会渲染它，所以不会创建
 * 带视频源的 player，也不会调用 generateThumbnailsAsync。
 *
 * 生成流程：generateThumbnailsAsync → 把 SharedRef 放进 expo-image 等 onDisplay
 * （真实渲染后）→ view-shot 截取纯图片节点 → 复制到 media/ 下确定性文件 →
 * 写 media.thumbnail。任何一步失败都回到外层 fallback。
 */
const GeneratingVideoPoster: React.FC<GeneratingVideoPosterProps> = ({
  mediaId,
  videoUri,
  label,
  persistThumbnailToDatabase,
  onPersisted,
  onSettled,
}) => {
  const player = useVideoPlayer(videoUri);
  const [generatedThumbnail, setGeneratedThumbnail] = useState<SharedRefType<'image'> | null>(null);
  const generatedThumbnailRef = useRef<unknown>(null);
  const captureNodeRef = useRef<View | null>(null);
  const settledRef = useRef(false);
  const displayGateRef = useRef<DisplayGate | null>(null);
  const displayTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPersistedRef = useRef(onPersisted);
  onPersistedRef.current = onPersisted;
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  const releaseGenerated = useCallback(() => {
    const current = generatedThumbnailRef.current;
    generatedThumbnailRef.current = null;
    releaseSharedRef(current);
  }, []);

  const clearGenerated = useCallback(() => {
    releaseGenerated();
    setGeneratedThumbnail(null);
  }, [releaseGenerated]);

  const handleImageDisplay = useCallback(() => {
    const gate = displayGateRef.current;
    if (!gate) return;
    if (displayTimeoutRef.current !== null) {
      clearTimeout(displayTimeoutRef.current);
      displayTimeoutRef.current = null;
    }
    gate.resolve(true);
  }, []);

  useEffect(() => {
    settledRef.current = false;
    // 本次 effect 自己的取消标记：mediaId 变化时旧任务不会误读新任务的状态。
    let cancelled = false;

    const createDisplayGate = (): DisplayGate => {
      let resolve!: (displayed: boolean) => void;
      const promise = new Promise<boolean>((res) => {
        resolve = res;
      });
      displayTimeoutRef.current = setTimeout(() => {
        displayTimeoutRef.current = null;
        resolve(false);
      }, VIDEO_POSTER_DISPLAY_TIMEOUT_MS);
      return { promise, resolve };
    };

    const settle = (thumbnailUri: string | null): void => {
      if (settledRef.current) return;
      settledRef.current = true;
      if (thumbnailUri) {
        onPersistedRef.current(thumbnailUri);
        onSettledRef.current(thumbnailUri);
        return;
      }
      // 失败：撤掉内存缩略图（若已显示）并回到 fallback。
      clearGenerated();
      onSettledRef.current(null);
    };

    const task = async (): Promise<string | null> => {
      try {
        // 排队期间前一个请求可能已经写完文件；以确定性文件为事实来源，避免重复生成。
        if (mediaId) {
          const existing = await findStoredVideoPoster(mediaId);
          if (existing) {
            if (persistThumbnailToDatabase) {
              try {
                await updateMediaThumbnail(mediaId, existing);
              } catch (error) {
                console.warn('Failed to persist existing video poster thumbnail:', error);
              }
            }
            return existing;
          }
        }
        if (cancelled) return null;

        const thumbnails = await player.generateThumbnailsAsync([0.1], {
          maxWidth: 1200,
          maxHeight: 1200,
        });
        const firstThumbnail = (thumbnails[0] ?? null) as SharedRefType<'image'> | null;
        if (!firstThumbnail) return null;
        if (cancelled) {
          releaseSharedRef(firstThumbnail);
          return null;
        }

        generatedThumbnailRef.current = firstThumbnail;

        if (!mediaId) {
          // 旧的无 mediaId 调用方：只展示内存缩略图，不落盘。
          setGeneratedThumbnail(firstThumbnail);
          return null;
        }

        // 先建好 onDisplay 闸门再渲染 Image，避免错过事件。
        const gate = createDisplayGate();
        displayGateRef.current = gate;
        setGeneratedThumbnail(firstThumbnail);
        const displayed = await gate.promise;
        displayGateRef.current = null;
        if (!displayed || cancelled) return null;

        const node = captureNodeRef.current;
        if (!node) return null;
        const tempUri = await captureRef(captureNodeRef, {
          format: 'jpg',
          quality: 0.9,
          result: 'tmpfile',
        });
        if (cancelled) {
          await deleteMedia(tempUri);
          return null;
        }

        const posterUri = await saveVideoPoster(mediaId, tempUri);
        if (cancelled) {
          // 卸载后才写完的文件不能留成孤儿（下一次挂载会重新生成）。
          await deleteVideoPoster(mediaId);
          return null;
        }

        if (persistThumbnailToDatabase) {
          try {
            await updateMediaThumbnail(mediaId, posterUri);
          } catch (error) {
            console.warn('Failed to persist video poster thumbnail:', error);
          }
        }
        if (cancelled) {
          await deleteVideoPoster(mediaId);
          return null;
        }
        return posterUri;
      } catch (error) {
        console.warn('Failed to generate video poster:', error);
        return null;
      }
    };

    // 并发请求同一 media id 共享一次 task；没有 media id 时保持旧的仅内存路径。
    const run = mediaId ? runVideoPosterTask(mediaId, task) : task();
    void run.then((thumbnailUri) => {
      if (cancelled) return;
      if (!mediaId && generatedThumbnailRef.current) {
        // legacy 内存缩略图：保留显示，不再走「已落盘」回调。
        settledRef.current = true;
        return;
      }
      settle(thumbnailUri);
    });

    return () => {
      cancelled = true;
      const gate = displayGateRef.current;
      displayGateRef.current = null;
      if (displayTimeoutRef.current !== null) {
        clearTimeout(displayTimeoutRef.current);
        displayTimeoutRef.current = null;
      }
      gate?.resolve(false);
    };
    // 回调统一走 ref；仅在 mediaId / videoUri / 落库开关变化时重新开始补全。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId, videoUri, persistThumbnailToDatabase]);

  useEffect(() => {
    return () => {
      releaseGenerated();
    };
  }, [releaseGenerated]);

  return (
    <View style={StyleSheet.absoluteFillObject}>
      {generatedThumbnail ? (
        // 捕获节点只包住 Image（不含播放按钮覆盖层），并设置 collapsable={false}
        // 让 Android 保留真实 View 供 view-shot 截取。
        <View
          ref={captureNodeRef}
          collapsable={false}
          style={StyleSheet.absoluteFillObject}
          testID="video-poster-capture"
        >
          <Image
            testID="video-poster-generated-image"
            source={generatedThumbnail}
            style={styles.captureImage}
            contentFit="cover"
            transition={0}
            onDisplay={handleImageDisplay}
          />
        </View>
      ) : (
        <PosterFallback label={label} />
      )}
    </View>
  );
};

type LookupState = { key: string; found: boolean };

export const VideoPoster: React.FC<VideoPosterProps> = ({
  thumbnailUri,
  videoUri,
  mediaId,
  style,
  label = '视频',
  enableGeneratedThumbnail = false,
  persistThumbnailToDatabase = true,
  onPosterPersisted,
  onPosterSettled,
}) => {
  // 生成成功后先本地显示，再把 URI 交给调用方（Detail/Editor 更新各自状态）。
  // 记录 URI 属于哪个 media/video：同一组件实例被复用换视频时不会显示上一个视频的海报。
  const posterKey = mediaId && videoUri ? `${mediaId}\u0000${videoUri}` : null;
  const [localPoster, setLocalPoster] = useState<{ key: string | null; uri: string } | null>(null);
  const [lookupState, setLookupState] = useState<LookupState | null>(null);
  const persistedCallbackRef = useRef(onPosterPersisted);
  persistedCallbackRef.current = onPosterPersisted;
  const settledCallbackRef = useRef(onPosterSettled);
  settledCallbackRef.current = onPosterSettled;

  const localPosterUri = localPoster && localPoster.key === posterKey ? localPoster.uri : null;
  const storedPosterUri = thumbnailUri ?? localPosterUri;
  const lookupKey = posterKey;
  const canLookUpStoredPoster =
    enableGeneratedThumbnail &&
    !storedPosterUri &&
    Boolean(videoUri) &&
    Boolean(mediaId) &&
    Platform.OS !== 'web';
  const currentLookup = lookupState && lookupState.key === lookupKey ? lookupState : null;
  const lookupPending = canLookUpStoredPoster && currentLookup === null;
  const lookupFound = currentLookup?.found === true;
  const shouldGenerate =
    enableGeneratedThumbnail &&
    !storedPosterUri &&
    !lookupPending &&
    !lookupFound &&
    Boolean(videoUri) &&
    Platform.OS !== 'web';

  // 缺 thumbnail 的旧视频先按确定性文件名找一找是否已有海报（不创建 player、不生成）。
  useEffect(() => {
    if (!canLookUpStoredPoster || !mediaId || !lookupKey) return;
    let active = true;

    findStoredVideoPoster(mediaId)
      .then((storedUri) => {
        if (!active) return;
        setLookupState({ key: lookupKey, found: Boolean(storedUri) });
        if (!storedUri) return;
        setLocalPoster({ key: lookupKey, uri: storedUri });
        if (persistThumbnailToDatabase) {
          void updateMediaThumbnail(mediaId, storedUri).catch((error: unknown) => {
            console.warn('Failed to persist existing video poster thumbnail:', error);
          });
        }
        persistedCallbackRef.current?.(storedUri);
        settledCallbackRef.current?.(storedUri);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.warn('Failed to look up stored video poster:', error);
        setLookupState({ key: lookupKey, found: false });
      });

    return () => {
      active = false;
    };
  }, [canLookUpStoredPoster, lookupKey, mediaId, persistThumbnailToDatabase]);

  const handlePersisted = useCallback(
    (nextThumbnailUri: string) => {
      setLocalPoster({ key: posterKey, uri: nextThumbnailUri });
      persistedCallbackRef.current?.(nextThumbnailUri);
    },
    [posterKey],
  );

  const handleSettled = useCallback((nextThumbnailUri: string | null) => {
    settledCallbackRef.current?.(nextThumbnailUri);
  }, []);

  return (
    <View style={[styles.container, style]} testID="video-poster">
      {storedPosterUri ? (
        <Image
          testID="video-poster-image"
          source={{ uri: storedPosterUri }}
          style={StyleSheet.absoluteFillObject}
          contentFit="cover"
        />
      ) : shouldGenerate && videoUri ? (
        <GeneratingVideoPoster
          mediaId={mediaId}
          videoUri={videoUri}
          label={label}
          persistThumbnailToDatabase={persistThumbnailToDatabase}
          onPersisted={handlePersisted}
          onSettled={handleSettled}
        />
      ) : (
        <PosterFallback label={label} />
      )}

      <PlayOverlay />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: '#231b16',
  },
  captureImage: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#231b16',
  },
  fallbackTitle: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 4,
  },
  fallbackSubtitle: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 12,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(196, 112, 48, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 6,
  },
  playIcon: {
    color: '#fff',
    fontSize: 24,
    marginLeft: 4,
  },
});

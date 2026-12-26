import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer } from 'expo-video';
import type { SharedRefType } from 'expo';
import { captureRef } from 'react-native-view-shot';
import { updateMediaThumbnail } from '../services/database';
import { deleteMedia, deleteVideoPoster, saveVideoPoster } from '../services/storage';
import {
  findStoredVideoPoster,
  isVideoPosterFileAvailable,
  runVideoPosterTask,
  VIDEO_POSTER_TASK_TIMEOUT_MS,
} from '../services/videoPoster';
import { fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface VideoPosterProps {
  thumbnailUri?: string;
  videoUri?: string;
  /**
   * media 行 id。提供时海报按该 id 持久化（video-poster-<hex id>.jpg）并共用去重表；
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
   * createDiary/updateDiary 一并写入，故传 false（不产生无效 SQL）。
   */
  persistThumbnailToDatabase?: boolean;
  /** 海报已落盘（新生成，或发现确定性文件已存在）时触发，用于同步调用方状态。 */
  onPosterPersisted?: (thumbnailUri: string) => void;
  /** 一次补全尝试结束（成功 URI / 失败 null）；Editor 选片队列用它收尾。 */
  onPosterSettled?: (thumbnailUri: string | null) => void;
}

const VIDEO_POSTER_DISPLAY_TIMEOUT_MS = 8000;
// 单次尝试的整体上限：generate / 显示 / 截屏 / 文件 / DB 任一环节卡住都要能收尾，
// 与 videoPoster 服务的任务超时一致（Editor 的保存/离开等待依赖它 settle）。
const VIDEO_POSTER_ATTEMPT_TIMEOUT_MS = VIDEO_POSTER_TASK_TIMEOUT_MS;

type DisplayGate = {
  promise: Promise<boolean>;
  resolve: (displayed: boolean) => void;
};

type AttemptToken = { aborted: boolean };

const releaseSharedRef = (sharedRef: unknown): void => {
  const thumbnail = sharedRef as { release?: () => void } | null;
  thumbnail?.release?.();
};

const PosterFallback: React.FC<{ label: string }> = ({ label }) => {
  const styles = useStyles();
  return (
    <View style={styles.fallback} testID="video-poster-fallback">
      <Text style={styles.fallbackTitle}>{label}</Text>
      <Text style={styles.fallbackSubtitle}>点击播放</Text>
    </View>
  );
};

// 播放按钮只是 UI 覆盖层，放在捕获节点之外，避免被截进海报。
const PlayOverlay: React.FC = () => {
  const styles = useStyles();
  return (
    <View style={styles.overlay} testID="video-poster-overlay">
      <View style={styles.playButton}>
        <Text style={styles.playIcon}>▶</Text>
      </View>
    </View>
  );
};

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
 * 写 media.thumbnail。任何一步失败/超时都回到外层 fallback。
 *
 * 并发：同一 mediaId 的多个视图共享 `runVideoPosterTask` 的一次尝试（只 generate
 * 一次）。若共享尝试的发起方卸载/失败导致结果为 null，仍挂载的跟随者会先看确定性
 * 文件是否已经落盘，没有则以自己为新发起方重试一次（recover），不会永久停在 fallback。
 */
const GeneratingVideoPoster: React.FC<GeneratingVideoPosterProps> = ({
  mediaId,
  videoUri,
  label,
  persistThumbnailToDatabase,
  onPersisted,
  onSettled,
}) => {
  const styles = useStyles();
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
    // 共享尝试被别人（发起方）卸载/失败中止后，跟随者只重试一次，避免无限循环。
    let recovered = false;
    let attemptTimer: ReturnType<typeof setTimeout> | null = null;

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
      // 失败/超时：撤掉内存缩略图（若已显示）并回到 fallback。
      clearGenerated();
      onSettledRef.current(null);
    };

    /**
     * 一次真正的补全尝试（只由 owner 执行）。关键不变量：
     * - 写入最终海报文件后，只有「DB 行已指向该海报」或「未取消的 Editor 会话」
     *   才保留文件；media 行已不存在（生成期间被删）必须删文件，避免孤儿。
     * - 取消发生在 DB 写入之后时，不得删掉 DB 现已引用的海报（否则下次挂载 blank）。
     */
    const runAttempt = async (token: AttemptToken): Promise<string | null> => {
      const aborted = (): boolean => cancelled || token.aborted;

      try {
        // 排队期间前一个请求可能已经写完文件；以确定性文件为事实来源，避免重复生成。
        if (mediaId) {
          const existing = await findStoredVideoPoster(mediaId);
          if (existing) {
            if (persistThumbnailToDatabase) {
              let rowExists = true;
              try {
                rowExists = await updateMediaThumbnail(mediaId, existing);
              } catch (error) {
                console.warn('Failed to persist existing video poster thumbnail:', error);
                return aborted() ? null : existing;
              }
              if (!rowExists) {
                // media 行已不存在（生成期间日记被删）→ 这个确定性文件是孤儿。
                await deleteVideoPoster(mediaId);
                return null;
              }
            }
            return existing;
          }
        }
        if (aborted()) return null;

        const thumbnails = await player.generateThumbnailsAsync([0.1], {
          maxWidth: 1200,
          maxHeight: 1200,
        });
        const firstThumbnail = (thumbnails[0] ?? null) as SharedRefType<'image'> | null;
        if (!firstThumbnail) return null;
        if (aborted()) {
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
        if (!displayed || aborted()) return null;

        const node = captureNodeRef.current;
        if (!node) return null;
        const tempUri = await captureRef(captureNodeRef, {
          format: 'jpg',
          quality: 0.9,
          result: 'tmpfile',
        });
        if (aborted()) {
          await deleteMedia(tempUri);
          return null;
        }

        const posterUri = await saveVideoPoster(mediaId, tempUri);
        if (aborted()) {
          // 尚未写 DB：没有任何记录引用这张海报 → 清掉刚写入的文件。
          await deleteVideoPoster(mediaId);
          return null;
        }

        let rowReferencesPoster = false;
        if (persistThumbnailToDatabase) {
          let updated = false;
          try {
            updated = await updateMediaThumbnail(mediaId, posterUri);
          } catch (error) {
            console.warn('Failed to persist video poster thumbnail:', error);
            updated = false;
          }
          if (!updated) {
            // media 行已不存在（生成期间日记/媒体被删）：不能留下无主海报。
            await deleteVideoPoster(mediaId);
            return null;
          }
          rowReferencesPoster = true;
        }

        if (aborted()) {
          // 取消发生在落盘之后：只有在没有任何持久化引用时才清理文件。
          // - Detail/Home：DB 行已指向该海报 → 必须保留（下次挂载/lookup 直接复用）。
          // - Editor（persist=false）：仅内存状态引用，取消的会话不会应用它 → 删掉。
          if (!rowReferencesPoster) {
            await deleteVideoPoster(mediaId);
            return null;
          }
          return posterUri;
        }
        return posterUri;
      } catch (error) {
        console.warn('Failed to generate video poster:', error);
        return null;
      }
    };

    /**
     * 发起/加入一次共享尝试，并给它加上整体超时。返回 `owned` 表示本次是否真的
     * 由这个组件执行了 runAttempt（用于区分「自己失败」和「跟随的共享尝试被中止」）。
     */
    const attemptOnce = (): Promise<{ uri: string | null; owned: boolean }> => {
      const token: AttemptToken = { aborted: false };
      let owned = false;
      const task = async (): Promise<string | null> => {
        owned = true;
        return runAttempt(token);
      };
      const shared = mediaId ? runVideoPosterTask(mediaId, task) : runAttempt(token);
      if (!mediaId) owned = true;

      return new Promise((resolve) => {
        let done = false;
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          attemptTimer = null;
          token.aborted = true;
          // 释放 onDisplay 闸门，让底层 runAttempt 能尽快退出并自行清理。
          const gate = displayGateRef.current;
          displayGateRef.current = null;
          if (displayTimeoutRef.current !== null) {
            clearTimeout(displayTimeoutRef.current);
            displayTimeoutRef.current = null;
          }
          gate?.resolve(false);
          resolve({ uri: null, owned });
        }, VIDEO_POSTER_ATTEMPT_TIMEOUT_MS);
        attemptTimer = timer;

        const doneWith = (uri: string | null): void => {
          if (done) return;
          done = true;
          if (attemptTimer === timer) attemptTimer = null;
          clearTimeout(timer);
          // 共享任务超时或失败时 runAttempt 可能还在等一个卡住的 native Promise；
          // 标记 aborted，让它日后 resolve 时自行清理（删临时截图/未提交的海报），
          // 不在已经 fallback 之后偷偷落盘。
          if (uri === null) token.aborted = true;
          resolve({ uri, owned });
        };
        shared.then(
          (uri) => doneWith(uri),
          () => doneWith(null),
        );
      });
    };

    const ensurePoster = async (): Promise<string | null> => {
      const first = await attemptOnce();
      if (cancelled) return null;
      if (first.uri) return first.uri;
      // 自己执行的任务失败/超时：按旧语义回退，下一次挂载再试（不在这里自动重试）。
      if (!mediaId || first.owned || recovered) return null;

      // 跟随的共享尝试由别的视图发起，但它卸载/失败了 —— 我们仍挂载着，必须恢复：
      // 先看海报文件是否已经落盘（发起方写完文件后才卸载），否则由自己重试一次。
      recovered = true;
      const stored = await findStoredVideoPoster(mediaId);
      if (cancelled) return null;
      if (stored) {
        if (persistThumbnailToDatabase) {
          try {
            const rowExists = await updateMediaThumbnail(mediaId, stored);
            if (!rowExists) {
              await deleteVideoPoster(mediaId);
              return null;
            }
          } catch (error) {
            console.warn('Failed to persist existing video poster thumbnail:', error);
          }
        }
        return stored;
      }
      if (cancelled) return null;
      const retry = await attemptOnce();
      if (cancelled) return null;
      return retry.uri;
    };

    // 并发请求同一 media id 共享一次 task；没有 media id 时保持旧的仅内存路径。
    void ensurePoster().then((thumbnailUri) => {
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
      if (attemptTimer !== null) {
        clearTimeout(attemptTimer);
        attemptTimer = null;
      }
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

type LookupState = { key: string; uri: string | null };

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
  const styles = useStyles();
  // 生成成功后先本地显示，再把 URI 交给调用方（Detail/Editor 更新各自状态）。
  // 记录 URI 属于哪个 media/video：同一组件实例被复用换视频时不会显示上一个视频的海报。
  const posterKey = mediaId && videoUri ? `${mediaId}\u0000${videoUri}` : null;
  const [localPoster, setLocalPoster] = useState<{ key: string | null; uri: string } | null>(null);
  const [lookupState, setLookupState] = useState<LookupState | null>(null);
  // 已确认不可用的海报 URI，分两类：
  // - missing：文件不存在（外部清理/旧数据）。重新生成并写出同名文件后可以恢复信任。
  // - decodeError：文件存在但图片加载失败（损坏）。本次挂载内不再信任（避免 onError↔
  //   重新生成死循环），下次挂载/确定性文件检查会重新尝试。
  // 两类在显示与复用判断里都当作「没有海报」：走确定性文件查找/重新生成，最后回退
  // fallback，绝不把坏引用渲染成空白。
  const [missingPosterUris, setMissingPosterUris] = useState<ReadonlySet<string>>(() => new Set());
  const [decodeErrorPosterUris, setDecodeErrorPosterUris] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const invalidPosterUris = new Set<string>([...missingPosterUris, ...decodeErrorPosterUris]);
  const invalidPosterUrisRef = useRef<ReadonlySet<string>>(invalidPosterUris);
  invalidPosterUrisRef.current = invalidPosterUris;
  const persistedCallbackRef = useRef(onPosterPersisted);
  persistedCallbackRef.current = onPosterPersisted;
  const settledCallbackRef = useRef(onPosterSettled);
  settledCallbackRef.current = onPosterSettled;

  const markPosterMissing = useCallback((uri: string | null | undefined) => {
    if (!uri) return;
    setMissingPosterUris((previous) => {
      if (previous.has(uri)) return previous;
      const next = new Set(previous);
      next.add(uri);
      return next;
    });
  }, []);

  const markPosterDecodeError = useCallback((uri: string | null | undefined) => {
    if (!uri) return;
    setDecodeErrorPosterUris((previous) => {
      if (previous.has(uri)) return previous;
      const next = new Set(previous);
      next.add(uri);
      return next;
    });
  }, []);

  const isInvalidPosterUri = (uri: string | null | undefined): boolean =>
    Boolean(uri && invalidPosterUris.has(uri));

  const localPosterUri =
    localPoster && localPoster.key === posterKey && !isInvalidPosterUri(localPoster.uri)
      ? localPoster.uri
      : null;
  const usableThumbnailUri =
    thumbnailUri && !isInvalidPosterUri(thumbnailUri) ? thumbnailUri : null;
  const storedPosterUri = usableThumbnailUri ?? localPosterUri;
  const lookupKey = posterKey;
  const canLookUpStoredPoster =
    enableGeneratedThumbnail &&
    !storedPosterUri &&
    Boolean(videoUri) &&
    Boolean(mediaId) &&
    Platform.OS !== 'web';
  const currentLookup = lookupState && lookupState.key === lookupKey ? lookupState : null;
  const lookupPending = canLookUpStoredPoster && currentLookup === null;
  const lookupFoundUri =
    currentLookup?.uri && !isInvalidPosterUri(currentLookup.uri) ? currentLookup.uri : null;
  const lookupFound = lookupFoundUri !== null;
  const shouldGenerate =
    enableGeneratedThumbnail &&
    !storedPosterUri &&
    !lookupPending &&
    !lookupFound &&
    Boolean(videoUri) &&
    Platform.OS !== 'web';

  // 旧 diary 对象 / 旧数据的 thumbnail 可能指向已不存在的文件：先确认文件存在，
  // 缺失就把它记为不可用（外层会转去确定性文件查找/重新生成/fallback）。
  useEffect(() => {
    if (!thumbnailUri || invalidPosterUrisRef.current.has(thumbnailUri)) return;
    let active = true;
    void isVideoPosterFileAvailable(thumbnailUri).then((available) => {
      if (!active || available) return;
      markPosterMissing(thumbnailUri);
    });
    return () => {
      active = false;
    };
  }, [thumbnailUri, markPosterMissing]);

  // 缺 thumbnail 的旧视频先按确定性文件名找一找是否已有海报（不创建 player、不生成）。
  useEffect(() => {
    if (!canLookUpStoredPoster || !mediaId || !lookupKey) return;
    let active = true;

    findStoredVideoPoster(mediaId)
      .then((storedUri) => {
        if (!active) return;
        // 已确认不可用的文件（例如加载失败）不再当作有效海报复用。
        const usableUri =
          storedUri && !invalidPosterUrisRef.current.has(storedUri) ? storedUri : null;
        setLookupState({ key: lookupKey, uri: usableUri });
        if (!usableUri) return;
        setLocalPoster({ key: lookupKey, uri: usableUri });
        if (persistThumbnailToDatabase) {
          void updateMediaThumbnail(mediaId, usableUri).catch((error: unknown) => {
            console.warn('Failed to persist existing video poster thumbnail:', error);
          });
        }
        persistedCallbackRef.current?.(usableUri);
        settledCallbackRef.current?.(usableUri);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.warn('Failed to look up stored video poster:', error);
        setLookupState({ key: lookupKey, uri: null });
      });

    return () => {
      active = false;
    };
  }, [canLookUpStoredPoster, lookupKey, mediaId, persistThumbnailToDatabase]);

  const handlePersisted = useCallback(
    (nextThumbnailUri: string) => {
      // 刚写出的文件可以恢复信任：之前因「文件缺失」被标记的同一路径要清掉
      // （确定性文件名与 thumbnail 常是同一路径：缺失 → 原地重新生成 → 应显示）。
      setMissingPosterUris((previous) => {
        if (!previous.has(nextThumbnailUri)) return previous;
        const next = new Set(previous);
        next.delete(nextThumbnailUri);
        return next;
      });
      setLocalPoster({ key: posterKey, uri: nextThumbnailUri });
      persistedCallbackRef.current?.(nextThumbnailUri);
    },
    [posterKey],
  );

  const handleSettled = useCallback((nextThumbnailUri: string | null) => {
    settledCallbackRef.current?.(nextThumbnailUri);
  }, []);

  const handleStoredImageError = useCallback(() => {
    markPosterDecodeError(storedPosterUri);
  }, [markPosterDecodeError, storedPosterUri]);

  return (
    <View style={[styles.container, style]} testID="video-poster">
      {storedPosterUri ? (
        <Image
          testID="video-poster-image"
          source={{ uri: storedPosterUri }}
          style={StyleSheet.absoluteFillObject}
          contentFit="cover"
          onError={handleStoredImageError}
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

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  container: {
    overflow: 'hidden',
    backgroundColor: colors.posterSurface,
  },
  captureImage: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.posterSurface,
  },
  fallbackTitle: {
    color: alpha(colors.white, 0.9),
    fontSize: fontSizes[18],
    fontWeight: '600',
    marginBottom: spacing[4],
  },
  fallbackSubtitle: {
    color: alpha(colors.white, 0.6),
    fontSize: fontSizes[12],
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: radius[32],
    backgroundColor: alpha(colors.primary, 0.92),
    justifyContent: 'center',
    alignItems: 'center',
    ...shadows.playPoster,
  },
  playIcon: {
    color: colors.onPrimary,
    fontSize: fontSizes[24],
    marginLeft: spacing[4],
  },
}));

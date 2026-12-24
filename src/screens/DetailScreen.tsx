import React, { useState, useCallback, useRef, useEffect, useLayoutEffect } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  FlatList,
  StatusBar,
} from 'react-native';
import { Text } from '../components/FontText';
import { useNavigation, useRoute, RouteProp, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { RootStackParamList, DiaryEntry, MediaItem } from '../types';
import { getDiaryById, deleteDiary, getAdjacentDiaryIds } from '../services/database';
import { deleteDiaryMedia } from '../services/storage';
import { FullScreenGallery } from '../components/FullScreenGallery';
import { StyledDialog } from '../components/StyledDialog';
import { getOrderedMedia } from '../utils/media';
import { VideoPoster } from '../components/VideoPoster';
import { DiaryContent } from '../components/DiaryContent';
import { AudioPlayer } from '../components/AudioPlayer';
import { usePreference } from '../hooks/usePreference';
import { PREF_KEYS } from '../services/preferences';
import {
  colors,
  fontFamilies,
  fontSizes,
  lineHeights,
  spacing,
  radius,
  shadows,
  alpha,
} from '../theme';

type NavigationProp = NativeStackNavigationProp<RootStackParamList, 'Detail'>;
type DetailRouteProp = RouteProp<RootStackParamList, 'Detail'>;

type DetailMode = 'refined' | 'quick';

type LoadError = {
  targetId: string;
  message: string;
};

const { width } = Dimensions.get('window');
const BRAND_GOLD = colors.primary;

const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 50 };
const TEXT_PRIMARY = colors.text;
const TEXT_SECONDARY = colors.textWarm;
const TEXT_MUTED = colors.textMuted;
const PAPER_BG = colors.paper;

const formatDateFull = (timestamp: number): string => {
  const date = new Date(timestamp);
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const weekDay = weekdays[date.getDay()];
  return `${year}年${month}月${day}日 ${weekDay}`;
};

// Artistic date header component
const ArtisticDateHeader = ({ timestamp }: { timestamp: number }) => {
  const date = new Date(timestamp);
  const day = date.getDate();
  const month = date.toLocaleDateString('zh-CN', { month: 'long' });
  const year = date.getFullYear();

  return (
    <View style={styles.artisticDateContainer}>
      <View style={styles.dateLeftColumn}>
        <Text style={styles.artisticDay}>{day}</Text>
      </View>
      <View style={styles.dateDivider} />
      <View style={styles.artisticDateRight}>
        <Text style={styles.artisticMonth}>{month}</Text>
        <Text style={styles.artisticYear}>{year}</Text>
      </View>
    </View>
  );
};

// Watermark component
const VividoWatermark = () => (
  <View style={styles.watermark}>
    <Text style={styles.watermarkText}>Vivido</Text>
  </View>
);

export const DetailScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const route = useRoute<DetailRouteProp>();
  const { diaryId } = route.params;
  const insets = useSafeAreaInsets();

  const [diary, setDiary] = useState<DiaryEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [galleryVisible, setGalleryVisible] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [currentMediaIndex, setCurrentMediaIndex] = useState(0);
  const [prevDiaryId, setPrevDiaryId] = useState<string | null>(null);
  const [nextDiaryId, setNextDiaryId] = useState<string | null>(null);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [errorDialogVisible, setErrorDialogVisible] = useState(false);
  const [mode, setMode] = usePreference<DetailMode>(PREF_KEYS.detailMode, 'refined');

  const flatListRef = useRef<FlatList>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const requestSeqRef = useRef(0);
  const pendingDeleteRef = useRef<DiaryEntry | null>(null);
  const liveTargetRef = useRef<{ displayedId: string | null; requestedId: string }>({
    displayedId: null,
    requestedId: diaryId,
  });

  // Invalidate an in-flight request when the route commits a different target.
  // This runs after commit (never during render), so a discarded React 19 render
  // cannot cancel the committed request, while a late response for the previous
  // target still cannot land after the route has moved on. The focus effect
  // immediately starts the new target's request.
  const requestedDiaryIdRef = useRef(diaryId);
  useLayoutEffect(() => {
    if (requestedDiaryIdRef.current !== diaryId) {
      requestedDiaryIdRef.current = diaryId;
      requestSeqRef.current += 1;
    }
  }, [diaryId]);

  // Committed displayed/requested ids for the delete-confirmation guard (works
  // even for a stale handler captured before the diary changed).
  useLayoutEffect(() => {
    liveTargetRef.current = { displayedId: diary?.id ?? null, requestedId: diaryId };
  }, [diary?.id, diaryId]);

  // A confirmation is bound to the diary displayed when it was opened: any
  // change of the displayed or requested diary closes it, so it can never
  // confirm against another entry.
  useEffect(() => {
    pendingDeleteRef.current = null;
    setDeleteDialogVisible(false);
  }, [diary?.id, diaryId]);

  // 视频海报可能在删除确认框已打开后才落盘：让待删除快照跟上最新 diary，
  // 确认删除时 deleteDiaryMedia 才会把新写入的 thumbnail 文件一并删掉。
  useEffect(() => {
    if (pendingDeleteRef.current && diary && pendingDeleteRef.current.id === diary.id) {
      pendingDeleteRef.current = diary;
    }
  }, [diary]);

  // Reset media scroll and land at the top when a different diary arrives.
  // Reloading the same diary (e.g. returning from Editor) keeps the position.
  useEffect(() => {
    setCurrentMediaIndex(0);
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
    scrollViewRef.current?.scrollTo({ y: 0, animated: false });
  }, [diary?.id]);

  const loadDiary = useCallback(async () => {
    const requestId = requestSeqRef.current + 1;
    requestSeqRef.current = requestId;
    const targetDiaryId = diaryId;
    setLoading(true);
    setLoadError(null);

    try {
      const [data, adjacentIds] = await Promise.all([
        getDiaryById(targetDiaryId),
        getAdjacentDiaryIds(targetDiaryId),
      ]);

      // A late response for an older target must never overwrite a newer one.
      if (requestId !== requestSeqRef.current) return;

      if (!data) {
        // A failure for another diary must not leave the previous frame as a
        // persistent mismatched state: keep the frame only when reloading the
        // same diary (e.g. returning from Editor).
        setDiary((previous) => (previous?.id === targetDiaryId ? previous : null));
        setLoadError({ targetId: targetDiaryId, message: '这篇日记不存在或已被删除' });
        return;
      }

      setDiary(data);
      setPrevDiaryId(adjacentIds.prevId);
      setNextDiaryId(adjacentIds.nextId);
    } catch (error) {
      if (requestId !== requestSeqRef.current) return;
      console.error('Failed to load diary:', error);
      setDiary((previous) => (previous?.id === targetDiaryId ? previous : null));
      setLoadError({ targetId: targetDiaryId, message: '无法加载这篇日记' });
    } finally {
      if (requestId === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [diaryId]);

  useFocusEffect(
    useCallback(() => {
      loadDiary();
    }, [loadDiary]),
  );

  const openGallery = (index: number) => {
    setGalleryIndex(index);
    setGalleryVisible(true);
  };

  const onViewableItemsChanged = useRef(({ viewableItems }: any) => {
    if (viewableItems.length > 0) {
      setCurrentMediaIndex(viewableItems[0].index || 0);
    }
  }).current;

  // Errors are scoped to the target they belong to: a stale error from a
  // previous target is ignored on the first render after a route switch.
  const currentError = loadError && loadError.targetId === diaryId ? loadError : null;

  if (!diary && loading) {
    return (
      <SafeAreaView style={styles.container} testID="detail-loading">
        <View style={styles.loading}>
          <Text style={styles.loadingText}>加载中...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!diary) {
    return (
      <SafeAreaView style={styles.container} testID="detail-error-view">
        <View style={styles.loading}>
          <Text testID="detail-error-message" style={styles.emptyTitle}>
            {currentError?.message ?? '这篇日记不存在或已被删除'}
          </Text>
          <View style={styles.errorActions}>
            <TouchableOpacity testID="detail-retry" style={styles.retryButton} onPress={loadDiary}>
              <Text style={styles.retryText}>重试</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="detail-error-back"
              style={styles.backButton}
              onPress={() => navigation.goBack()}
            >
              <Text style={styles.backButtonText}>返回</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const allMedia = getOrderedMedia(diary.media);
  const visualMedia = allMedia.filter((m) => m.type !== 'audio');
  const audioMedia = allMedia.filter((m) => m.type === 'audio');
  const hasMedia = visualMedia.length > 0;
  const isSameDiary = diary.id === diaryId;
  // `loading` flips inside the focus effect one render after the route changed;
  // `!isSameDiary && !currentError` covers that first frame (even after a stale
  // error from a previous same-id reload) so the progress bar still shows.
  const showProgress = loading || (!isSameDiary && !currentError);
  // Header actions and bottom navigation target the displayed diary; they are
  // disabled while a load is in flight or a different target is requested.
  const actionsDisabled = loading || !isSameDiary;

  const navigateToDiary = (targetId: string | null) => {
    if (actionsDisabled || !targetId) return;
    navigation.navigate('Detail', { diaryId: targetId });
  };

  const handleDelete = () => {
    if (actionsDisabled) return;
    pendingDeleteRef.current = diary;
    setDeleteDialogVisible(true);
  };

  const closeDeleteDialog = () => {
    pendingDeleteRef.current = null;
    setDeleteDialogVisible(false);
  };

  const confirmDelete = async () => {
    setDeleteDialogVisible(false);
    const target = pendingDeleteRef.current;
    pendingDeleteRef.current = null;
    const { displayedId, requestedId } = liveTargetRef.current;
    // Never delete anything except the diary that is currently displayed and
    // still the requested target (guards a stale confirmation).
    if (!target || target.id !== displayedId || displayedId !== requestedId) return;

    try {
      await deleteDiary(target.id);
      await deleteDiaryMedia(target.media);
      navigation.goBack();
    } catch (error) {
      console.error('Failed to delete diary:', error);
      setErrorDialogVisible(true);
    }
  };

  const handleVideoPosterPersisted = (mediaId: string, thumbnailUri: string) => {
    setDiary((previous) => {
      if (!previous) return previous;
      const target = previous.media.find((item) => item.id === mediaId);
      if (!target || target.thumbnail === thumbnailUri) return previous;
      return {
        ...previous,
        media: previous.media.map((item) =>
          item.id === mediaId ? { ...item, thumbnail: thumbnailUri } : item,
        ),
      };
    });
  };

  const renderMediaItem = ({ item, index }: { item: MediaItem; index: number }) => {
    if (item.type === 'video') {
      return (
        <TouchableOpacity
          testID={`detail-media-${item.id}`}
          style={styles.mediaItem}
          onPress={() => openGallery(index)}
          activeOpacity={0.95}
        >
          <VideoPoster
            mediaId={item.id}
            thumbnailUri={item.thumbnail}
            videoUri={item.uri}
            enableGeneratedThumbnail
            onPosterPersisted={(thumbnailUri) => handleVideoPosterPersisted(item.id, thumbnailUri)}
            style={styles.mediaImage}
          />
        </TouchableOpacity>
      );
    }

    return (
      <TouchableOpacity
        testID={`detail-media-${item.id}`}
        style={styles.mediaItem}
        onPress={() => openGallery(index)}
        activeOpacity={0.95}
      >
        <Image source={{ uri: item.uri }} style={styles.mediaImage} contentFit="cover" />
      </TouchableOpacity>
    );
  };

  const renderPageIndicator = () => {
    if (visualMedia.length <= 1) return null;

    return (
      <View style={styles.pageIndicator}>
        {visualMedia.map((_, index) => (
          <View key={index} style={[styles.dot, index === currentMediaIndex && styles.activeDot]} />
        ))}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {showProgress ? (
        <View
          testID="detail-loading-progress"
          pointerEvents="none"
          style={[styles.progressOverlay, { top: insets.top }]}
        >
          <View style={styles.progressBar} />
        </View>
      ) : null}

      <SafeAreaView style={styles.safeArea} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            testID="detail-back"
            style={styles.headerButton}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.backText}>← 返回</Text>
          </TouchableOpacity>
          <View style={styles.headerActions}>
            <TouchableOpacity
              testID="detail-share"
              onPress={() => {
                if (actionsDisabled) return;
                navigation.navigate('SharePreview', { diaryId: diary.id });
              }}
              disabled={actionsDisabled}
              style={[styles.actionButton, actionsDisabled && styles.actionButtonDisabled]}
              accessibilityLabel="分享长图"
            >
              <Text style={styles.editText}>分享</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="detail-mode-toggle"
              onPress={() => setMode(mode === 'refined' ? 'quick' : 'refined')}
              style={styles.actionButton}
              accessibilityLabel="切换呈现模式"
            >
              <Text style={styles.editText}>{mode === 'refined' ? '随手记' : '精致'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="detail-edit"
              onPress={() => {
                if (actionsDisabled) return;
                navigation.navigate('Editor', { diaryId: diary.id });
              }}
              disabled={actionsDisabled}
              style={[styles.actionButton, actionsDisabled && styles.actionButtonDisabled]}
            >
              <Text style={styles.editText}>编辑</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="detail-delete"
              onPress={handleDelete}
              disabled={actionsDisabled}
              style={[styles.actionButton, actionsDisabled && styles.actionButtonDisabled]}
            >
              <Text style={styles.deleteText}>删除</Text>
            </TouchableOpacity>
          </View>
        </View>

        {currentError ? (
          <View testID="detail-error" style={styles.errorBanner}>
            <Text testID="detail-error-message" style={styles.errorBannerText}>
              {currentError.message}
            </Text>
            <TouchableOpacity
              testID="detail-retry"
              style={styles.errorRetryButton}
              onPress={loadDiary}
            >
              <Text style={styles.errorRetryText}>重试</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <ScrollView
          ref={scrollViewRef}
          style={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContentContainer}
        >
          {/* Immersive media section */}
          {hasMedia && (
            <View style={styles.mediaSection}>
              <FlatList
                ref={flatListRef}
                data={visualMedia}
                renderItem={renderMediaItem}
                keyExtractor={(item) => item.id}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onViewableItemsChanged={onViewableItemsChanged}
                viewabilityConfig={VIEWABILITY_CONFIG}
              />
              {renderPageIndicator()}
            </View>
          )}

          {/* Content cards */}
          <View style={mode === 'refined' ? styles.contentStack : styles.contentStackQuick}>
            {mode === 'refined' ? (
              <>
                {/* Artistic date */}
                <ArtisticDateHeader timestamp={diary.createdAt} />

                {/* Title */}
                <View style={styles.titleSection}>
                  <Text style={styles.title}>{diary.title || '无标题'}</Text>
                </View>

                {/* Content */}
                {diary.content ? (
                  <View style={styles.contentSection}>
                    <DiaryContent content={diary.content} />
                    <Text style={styles.charCount}>{diary.content.length} 字</Text>
                  </View>
                ) : null}

                {/* Watermark */}
                <VividoWatermark />

                {/* Last modified */}
                {diary.updatedAt !== diary.createdAt && (
                  <Text style={styles.updatedText}>
                    最后修改: {formatDateFull(diary.updatedAt)}
                  </Text>
                )}
              </>
            ) : (
              <>
                {/* Quick note: compact 便签 style */}
                <Text style={styles.quickDate}>{formatDateFull(diary.createdAt)}</Text>
                {diary.title ? <Text style={styles.quickTitle}>{diary.title}</Text> : null}
                {diary.content ? <Text style={styles.quickContent}>{diary.content}</Text> : null}
              </>
            )}

            {/* Shared: Audio attachments (两模式共享，仅 compact 属性不同) */}
            {audioMedia.length > 0 && (
              <View style={styles.audioSection}>
                {audioMedia.map((item) => (
                  <AudioPlayer key={item.id} uri={item.uri} compact={mode !== 'refined'} />
                ))}
              </View>
            )}

            {/* Shared: Tags (两模式完全一致) */}
            {diary.tags.length > 0 && (
              <View style={styles.tagRow}>
                {diary.tags.map((tag) => (
                  <View key={tag.id} style={styles.tagPill}>
                    <View style={[styles.tagDot, { backgroundColor: tag.color }]} />
                    <Text style={styles.tagText}>{tag.name}</Text>
                  </View>
                ))}
              </View>
            )}

            {/* Navigation buttons at bottom */}
            <View style={styles.bottomNav}>
              <TouchableOpacity
                testID="detail-prev"
                onPress={() => navigateToDiary(prevDiaryId)}
                disabled={!prevDiaryId || actionsDisabled}
                style={[
                  styles.bottomNavButton,
                  (!prevDiaryId || actionsDisabled) && styles.bottomNavButtonDisabled,
                ]}
              >
                <Text
                  style={[
                    styles.bottomNavText,
                    (!prevDiaryId || actionsDisabled) && styles.bottomNavTextDisabled,
                  ]}
                >
                  ◀ 上一篇
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="detail-next"
                onPress={() => navigateToDiary(nextDiaryId)}
                disabled={!nextDiaryId || actionsDisabled}
                style={[
                  styles.bottomNavButton,
                  (!nextDiaryId || actionsDisabled) && styles.bottomNavButtonDisabled,
                ]}
              >
                <Text
                  style={[
                    styles.bottomNavText,
                    (!nextDiaryId || actionsDisabled) && styles.bottomNavTextDisabled,
                  ]}
                >
                  下一篇 ▶
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.bottomPadding} />
        </ScrollView>
      </SafeAreaView>

      <FullScreenGallery
        media={visualMedia}
        initialIndex={galleryIndex}
        visible={galleryVisible}
        onClose={() => setGalleryVisible(false)}
        dateInfo={formatDateFull(diary.createdAt)}
      />

      <StyledDialog
        visible={deleteDialogVisible}
        title="确认删除"
        message="确定要删除这篇日记吗？此操作不可恢复。"
        buttons={[
          { text: '取消', style: 'cancel', onPress: closeDeleteDialog },
          { text: '删除', style: 'destructive', onPress: confirmDelete },
        ]}
        onDismiss={closeDeleteDialog}
      />

      <StyledDialog
        visible={errorDialogVisible}
        title="错误"
        message="删除失败"
        buttons={[{ text: '确定', style: 'default', onPress: () => setErrorDialogVisible(false) }]}
        onDismiss={() => setErrorDialogVisible(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PAPER_BG,
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: fontSizes[16],
    color: TEXT_SECONDARY,
  },
  emptyTitle: {
    fontSize: fontSizes[16],
    color: TEXT_PRIMARY,
    marginBottom: spacing[16],
  },
  retryButton: {
    paddingHorizontal: spacing[18],
    paddingVertical: spacing[10],
    borderRadius: radius.pill,
    backgroundColor: BRAND_GOLD,
  },
  retryText: {
    fontSize: fontSizes[14],
    color: colors.white,
    fontWeight: '600',
  },
  errorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[12],
  },
  backButton: {
    paddingHorizontal: spacing[18],
    paddingVertical: spacing[10],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: alpha(colors.primary, 0.5),
  },
  backButtonText: {
    fontSize: fontSizes[14],
    color: BRAND_GOLD,
    fontWeight: '600',
  },
  progressOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    zIndex: 20,
    backgroundColor: alpha(colors.primary, 0.18),
  },
  progressBar: {
    height: 3,
    width: '45%',
    backgroundColor: BRAND_GOLD,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[12],
    marginHorizontal: spacing[16],
    marginBottom: spacing[8],
    paddingHorizontal: spacing[12],
    paddingVertical: spacing[8],
    borderRadius: radius[10],
    backgroundColor: alpha(colors.primary, 0.12),
  },
  errorBannerText: {
    flex: 1,
    fontSize: fontSizes[13],
    color: TEXT_PRIMARY,
  },
  errorRetryButton: {
    paddingHorizontal: spacing[14],
    paddingVertical: spacing[6],
    borderRadius: radius.pill,
    backgroundColor: BRAND_GOLD,
  },
  errorRetryText: {
    fontSize: fontSizes[13],
    color: colors.white,
    fontWeight: '600',
  },
  blurBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: -1,
  },
  blurImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  fallbackBg: {
    backgroundColor: colors.detailBackdrop,
  },
  blurOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: alpha(colors.black, 0.4),
  },
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[12],
  },
  headerButton: {
    paddingVertical: spacing[4],
  },
  backText: {
    fontSize: fontSizes[16],
    color: TEXT_PRIMARY,
    fontWeight: '500',
  },
  headerActions: {
    flexDirection: 'row',
    gap: spacing[20],
  },
  navButtons: {
    flexDirection: 'row',
    gap: spacing[12],
  },
  navButton: {
    paddingVertical: spacing[4],
  },
  navButtonDisabled: {
    opacity: 0.4,
  },
  navButtonText: {
    fontSize: fontSizes[14],
    color: BRAND_GOLD,
    fontWeight: '500',
  },
  navButtonTextDisabled: {
    color: TEXT_MUTED,
  },
  actionButton: {
    paddingVertical: spacing[4],
  },
  actionButtonDisabled: {
    opacity: 0.4,
  },
  editText: {
    fontSize: fontSizes[16],
    color: BRAND_GOLD,
  },
  deleteText: {
    fontSize: fontSizes[16],
    color: alpha(colors.text, 0.6),
  },
  scrollContent: {
    flex: 1,
  },
  scrollContentContainer: {
    flexGrow: 1,
  },
  mediaSection: {
    marginBottom: spacing[24],
  },
  mediaItem: {
    width: width,
    height: width * 0.75,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  videoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  goldPlayButton: {
    width: 72,
    height: 72,
    borderRadius: radius[36],
    backgroundColor: BRAND_GOLD,
    justifyContent: 'center',
    alignItems: 'center',
    ...shadows.play,
  },
  playIcon: {
    fontSize: fontSizes[28],
    color: colors.white,
    marginLeft: spacing[4],
  },
  pageIndicator: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingVertical: spacing[12],
    gap: spacing[8],
    position: 'absolute',
    bottom: 16,
    left: 0,
    right: 0,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: radius[3],
    backgroundColor: alpha(colors.white, 0.4),
  },
  activeDot: {
    backgroundColor: BRAND_GOLD,
    width: 20,
  },
  contentStack: {
    paddingHorizontal: spacing[28],
    paddingTop: spacing[12],
  },
  contentStackQuick: {
    paddingHorizontal: spacing[20],
    paddingTop: spacing[8],
  },
  quickDate: {
    fontSize: fontSizes[13],
    color: BRAND_GOLD,
    fontFamily: fontFamilies.body,
    marginBottom: spacing[10],
    letterSpacing: 0.5,
  },
  quickTitle: {
    fontSize: fontSizes[19],
    color: TEXT_PRIMARY,
    fontFamily: fontFamilies.body,
    fontWeight: '600',
    marginBottom: spacing[8],
    lineHeight: lineHeights[26],
  },
  quickContent: {
    fontSize: fontSizes[16],
    color: TEXT_PRIMARY,
    fontFamily: fontFamilies.body,
    lineHeight: lineHeights[27],
    letterSpacing: 0.2,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[8],
    marginTop: spacing[16],
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[5],
    paddingHorizontal: spacing[10],
    paddingVertical: spacing[5],
    borderRadius: radius.pill,
    backgroundColor: alpha(colors.primary, 0.08),
  },
  tagDot: {
    width: 7,
    height: 7,
    borderRadius: radius[4],
  },
  tagText: {
    fontSize: fontSizes[12],
    color: TEXT_SECONDARY,
    fontFamily: fontFamilies.body,
  },
  artisticDateContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing[24],
    paddingHorizontal: spacing[4],
  },
  dateLeftColumn: {
    alignItems: 'flex-end',
  },
  artisticDay: {
    fontSize: fontSizes[64],
    fontWeight: '700',
    color: BRAND_GOLD,
    fontFamily: fontFamilies.appName,
    lineHeight: lineHeights[72],
  },
  dateDivider: {
    width: 1,
    height: 48,
    backgroundColor: alpha(colors.primary, 0.2),
    marginHorizontal: spacing[14],
  },
  artisticDateRight: {
    paddingBottom: spacing[4],
  },
  artisticMonth: {
    fontSize: fontSizes[20],
    color: TEXT_SECONDARY,
    fontFamily: fontFamilies.body,
  },
  artisticYear: {
    fontSize: fontSizes[16],
    color: TEXT_MUTED,
    fontFamily: fontFamilies.body,
    marginTop: spacing[4],
  },
  titleSection: {
    marginBottom: spacing[24],
    paddingBottom: spacing[16],
    borderBottomWidth: 1,
    borderBottomColor: alpha(colors.primary, 0.15),
  },
  contentSection: {
    marginBottom: spacing[16],
  },
  audioSection: {
    marginTop: spacing[8],
    marginBottom: spacing[8],
    gap: spacing[10],
  },
  title: {
    fontSize: fontSizes[26],
    fontWeight: '600',
    color: TEXT_PRIMARY,
    lineHeight: lineHeights[38],
    fontFamily: fontFamilies.body,
    letterSpacing: 1,
  },
  contentText: {
    fontSize: fontSizes[17],
    color: TEXT_PRIMARY,
    lineHeight: lineHeights[32],
    fontFamily: fontFamilies.body,
    letterSpacing: 0.3,
  },
  watermark: {
    alignItems: 'center',
    marginTop: spacing[16],
    marginBottom: spacing[8],
  },
  watermarkText: {
    fontSize: fontSizes[14],
    color: alpha(colors.primary, 0.35),
    fontFamily: fontFamilies.appName,
    letterSpacing: 2,
  },
  updatedText: {
    fontSize: fontSizes[12],
    color: TEXT_MUTED,
    textAlign: 'center',
    marginTop: spacing[8],
    fontStyle: 'italic',
  },
  charCount: {
    fontSize: fontSizes[12],
    color: TEXT_MUTED,
    textAlign: 'right',
    marginTop: spacing[12],
  },
  bottomNav: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing[32],
    marginTop: spacing[32],
    marginBottom: spacing[8],
    paddingVertical: spacing[16],
    paddingHorizontal: spacing[20],
    borderTopWidth: 1,
    borderTopColor: alpha(colors.primary, 0.12),
  },
  bottomNavButton: {
    paddingVertical: spacing[8],
    paddingHorizontal: spacing[16],
  },
  bottomNavButtonDisabled: {
    opacity: 0.4,
  },
  bottomNavText: {
    fontSize: fontSizes[15],
    color: BRAND_GOLD,
    fontWeight: '500',
  },
  bottomNavTextDisabled: {
    color: TEXT_MUTED,
  },
  bottomPadding: {
    height: 40,
  },
});

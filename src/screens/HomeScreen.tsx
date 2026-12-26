import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import {
  View,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { Text } from '../components/FontText';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RootStackParamList, DiaryEntry } from '../types';
import { getDiariesPaginated, getDiaryDataVersion } from '../services/database';
import { getRelativeTimeGroup } from '../utils/date';
import { usePreference } from '../hooks/usePreference';
import { PREF_KEYS, setPreference } from '../services/preferences';
import { typography, fontSizes, spacing, radius } from '../theme';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';
import { TimelineCard } from '../components/TimelineCard';
import { CarouselCard } from '../components/CarouselCard';
import { HomeSkeleton } from '../components/HomeSkeleton';
import { OnThisDaySection } from '../components/OnThisDaySection';
import { AppIcon, APP_ICON_SIZE } from '../components/AppIcon';
import { useAppStartup } from '../contexts/AppStartupContext';
import { useOnThisDayMatches } from '../hooks/useOnThisDay';

type NavigationProp = NativeStackNavigationProp<RootStackParamList, 'Home'>;

type HomeLayout = 'timeline' | 'carousel';

// Pagination settings
const PAGE_SIZE = 20;
const { width: SCREEN_WIDTH } = Dimensions.get('window');

/** 整批替换时按 id 去重，保持首次出现的顺序。 */
const dedupeDiaries = (entries: DiaryEntry[]): DiaryEntry[] => {
  const seen = new Set<string>();
  const result: DiaryEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    result.push(entry);
  }
  return result;
};

/** 分页追加时按 id 去重，避免两次分页之间数据变化导致的重复条目。 */
const appendUniqueDiaries = (base: DiaryEntry[], incoming: DiaryEntry[]): DiaryEntry[] => {
  if (incoming.length === 0) return base;
  const seen = new Set(base.map((diary) => diary.id));
  const additions = incoming.filter((diary) => !seen.has(diary.id));
  if (additions.length === 0) return base;
  return [...base, ...additions];
};

/**
 * 待恢复的滚动偏移。`appliedTarget` 记录已经滚动到的目标（null = 尚未应用），
 * `contentSizeSeen` 表示重载后的新内容尺寸事件是否已经到达。
 */
type PendingScrollRestore = {
  offset: number;
  appliedTarget: number | null;
  contentSizeSeen: boolean;
};

export const HomeScreen: React.FC = () => {
  const styles = useStyles();
  const { colors } = useTheme();
  const navigation = useNavigation<NavigationProp>();
  // E04.1 启动状态：默认（无 Provider）视为已就绪，既有 Home 独立测试不受影响。
  const { databaseReady, fontsLoaded, fontsFailed } = useAppStartup();
  // 字体仍在加载或已加载失败时都用系统字体；只有真正 loaded 才叠自定义字体。
  const customFontsReady = fontsLoaded && !fontsFailed;
  // E07.1 「那年今日」：独立的 focus 驱动轻量查询（不占用 / 不影响 E02.1 的列表逻辑）。
  // DB 未就绪时由 hook 跳过；无匹配 / 未加载时返回空数组 → 下方不渲染该区。
  const onThisDayMatches = useOnThisDayMatches(databaseReady);
  const [diaries, setDiaries] = useState<DiaryEntry[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  // 首个列表请求是否已经结束（成功或失败）。结束前列表区显示骨架。
  // 只在首次加载（尚无版本基线）时置位；数据变更重载 / 下拉刷新保留旧列表，不回到骨架。
  const [initialLoadSettled, setInitialLoadSettled] = useState(false);
  const [layout, setLayout] = usePreference<HomeLayout>(PREF_KEYS.homeLayout, 'timeline');
  const [savedScrollY] = usePreference<string>(PREF_KEYS.homeScrollY, '0');

  // 列表加载/分页状态。setState 是异步的，连续滚动事件必须用 ref 做重入判断。
  const isLoadingRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const hasMoreRef = useRef(true);
  const currentPageRef = useRef(0);
  // 单调递增的请求序号：同一个列表最多只有最新请求的结果可以落到 state。
  const requestIdRef = useRef(0);
  // 当前 loadMore 请求的 token；被刷新/重载取代后置空，旧请求不能清掉新 append 的 spinner。
  const loadMoreRequestIdRef = useRef<number | null>(null);
  // 上一次「从第 0 页起整批加载成功」时捕获的数据版本；null = 尚未成功加载过。
  const lastLoadedVersionRef = useRef<number | null>(null);
  // 独立的刷新序号：并发刷新时只有最后一次刷新负责结束 refreshing。
  const refreshSeqRef = useRef(0);
  // focus 回调不能依赖 layout（否则切布局会重跑 focus effect 并重查）；
  // 清理时仍需要当前布局来决定是否持久化滚动位置，因此用 ref 读取。
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // Timeline scroll position (saved on blur, restored on focus)
  const listRef = useRef<FlatList<DiaryEntry>>(null);
  const scrollYRef = useRef(Number(savedScrollY) || 0);
  // 内容高度与视口高度：重载后把恢复偏移夹到内容范围内（内容变短时不越界）。
  const contentHeightRef = useRef(0);
  const viewportHeightRef = useRef(0);
  // 待恢复的滚动偏移：等新内容尺寸已知后应用（rAF 只做兜底）。
  const pendingScrollRestoreRef = useRef<PendingScrollRestore | null>(null);

  // 布局切换不做跨布局的偏移映射：作废尚未应用的待恢复偏移，避免切回时间线时误滚。
  useEffect(() => {
    pendingScrollRestoreRef.current = null;
  }, [layout]);

  // 为每个条目计算是否需要在其上方显示时间分隔线：与上一条不同分组时显示。
  // 数据按 createdAt DESC 拼接，分页追加后此比较天然延续、不重复不错位。
  const sectionHeaders = useMemo(() => {
    const now = Date.now();
    let prevGroup: string | null = null;
    return diaries.map((diary) => {
      const group = getRelativeTimeGroup(diary.createdAt, now);
      const header = group === prevGroup ? null : group;
      prevGroup = group;
      return header;
    });
  }, [diaries]);

  /**
   * 清除进行中的追加状态：刷新 / 数据变更重载会接管列表，旧的分页响应不能再追加。
   * 同时作废旧 loadMore 的 token，让它的 finally 不会误清新 append 的 spinner。
   */
  const clearPendingLoadMore = useCallback(() => {
    loadMoreRequestIdRef.current = null;
    loadingMoreRef.current = false;
    setLoadingMore(false);
  }, []);

  /** 按当前已知的内容高度/视口高度计算恢复目标；尺寸未知时退回原始偏移。 */
  const computeScrollRestoreTarget = useCallback((offset: number): number => {
    const contentHeight = contentHeightRef.current;
    const viewportHeight = viewportHeightRef.current;
    if (contentHeight <= 0 || viewportHeight <= 0) return offset;
    return Math.min(offset, Math.max(0, contentHeight - viewportHeight));
  }, []);

  /**
   * 应用待恢复的滚动偏移。`consume` 表示新内容尺寸已到达，可消费掉 pending；
   * rAF 兜底时先不消费，若之后才收到更小的内容高度，可再夹取一次。
   */
  const applyPendingScrollRestore = useCallback(
    (consume: boolean) => {
      const pending = pendingScrollRestoreRef.current;
      if (!pending) return;
      const target = computeScrollRestoreTarget(pending.offset);
      if (pending.appliedTarget !== target) {
        pending.appliedTarget = target;
        listRef.current?.scrollToOffset({ offset: target, animated: false });
      }
      if (consume && contentHeightRef.current > 0 && viewportHeightRef.current > 0) {
        pendingScrollRestoreRef.current = null;
      }
    },
    [computeScrollRestoreTarget],
  );

  // 数据变更后的重载：状态提交后等一帧恢复当前滚动偏移。
  // 新内容的 onContentSizeChange / onLayout 先到时直接夹取；否则 rAF 用已知尺寸兜底，
  // 之后新尺寸到达时若目标更小再修正一次。无变化 focus / 布局切换 / 下拉刷新不调用这里。
  const restoreScrollAfterReload = useCallback(() => {
    const offset = scrollYRef.current;
    if (offset <= 0 || layoutRef.current !== 'timeline') return;
    pendingScrollRestoreRef.current = { offset, appliedTarget: null, contentSizeSeen: false };
    // 等一帧，让列表先把新数据渲染出来，再恢复偏移。
    requestAnimationFrame(() => {
      const pending = pendingScrollRestoreRef.current;
      // 新内容尺寸已到达并应用/消费过 → 这一帧无需再滚动。
      if (!pending || pending.appliedTarget !== null) return;
      // 尺寸事件还没来：用已知尺寸做安全兜底（之后的尺寸事件会再夹取）。
      applyPendingScrollRestore(false);
    });
  }, [applyPendingScrollRestore]);

  /**
   * 从第 0 页起按顺序加载 requestedPages 页，全部成功后才整批替换列表。
   * 用于首次加载（1 页）与数据变更后的重载（页数 = 当前已加载页数）。
   * 失败或过期的请求不改变已显示的数据、页号与 hasMore。
   */
  const loadFirstPages = useCallback(
    async (requestedPages: number, version: number, restoreScroll: boolean) => {
      // 接管列表：作废进行中的追加（含 spinner 归属）与之前尚未应用的滚动恢复。
      pendingScrollRestoreRef.current = null;
      clearPendingLoadMore();
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      isLoadingRef.current = true;
      const isInitialLoad = lastLoadedVersionRef.current === null;

      try {
        const collected: DiaryEntry[] = [];
        let lastLoadedPage = 0;
        let nextHasMore = false;

        for (let page = 0; page < requestedPages; page += 1) {
          const { diaries: pageDiaries } = await getDiariesPaginated(PAGE_SIZE, page * PAGE_SIZE);
          // 过期响应：更新的请求已接管，直接丢弃。
          if (requestId !== requestIdRef.current) return;
          collected.push(...pageDiaries);
          lastLoadedPage = page;
          nextHasMore = pageDiaries.length === PAGE_SIZE;
          // 数据变短：遇到不满一页就停，不继续请求后面的空页。
          if (!nextHasMore) break;
        }

        setDiaries(dedupeDiaries(collected));
        currentPageRef.current = lastLoadedPage;
        hasMoreRef.current = nextHasMore;
        setHasMore(nextHasMore);
        // 记录「发起请求前」捕获的版本：请求期间若又有写入，下次 focus 仍会重载。
        lastLoadedVersionRef.current = version;
        if (isInitialLoad) setInitialLoadSettled(true);

        if (restoreScroll) restoreScrollAfterReload();
      } catch (error) {
        if (requestId !== requestIdRef.current) return;
        // 首次加载失败也结束骨架：显示既有空态，下次 focus 仍会重试第 0 页。
        if (isInitialLoad) setInitialLoadSettled(true);
        // 失败时保留旧列表与旧分页，且不记录版本 → 下次 focus / 下拉会重试。
        console.error('Failed to load diaries:', error);
      } finally {
        if (requestId === requestIdRef.current) isLoadingRef.current = false;
      }
    },
    [clearPendingLoadMore, restoreScrollAfterReload],
  );

  const syncListOnFocus = useCallback(() => {
    const version = getDiaryDataVersion();

    if (lastLoadedVersionRef.current === null) {
      // 首次加载：只取第 0 页；若持久化了上次的滚动位置，成功后就地恢复。
      void loadFirstPages(1, version, true);
      return;
    }

    if (lastLoadedVersionRef.current === version) {
      // 数据没变过：不查询、不滚动，保留已加载页与 FlatList 当前偏移。
      return;
    }

    // 数据变过：重载当前已加载的所有页，保留原页数与滚动位置。
    void loadFirstPages(currentPageRef.current + 1, version, true);
  }, [loadFirstPages]);

  // E04.1: 数据库回到未就绪（重试 / 重新初始化）时丢掉上一次的列表基线，
  // 下次 databaseReady true 必须重新从第 0 页加载；首次挂载未就绪时只是空值归位。
  useEffect(() => {
    if (databaseReady) return;
    requestIdRef.current += 1;
    refreshSeqRef.current += 1;
    isLoadingRef.current = false;
    pendingScrollRestoreRef.current = null;
    lastLoadedVersionRef.current = null;
    currentPageRef.current = 0;
    hasMoreRef.current = true;
    setHasMore(true);
    setRefreshing(false);
    setDiaries([]);
    setInitialLoadSettled(false);
    clearPendingLoadMore();
  }, [databaseReady, clearPendingLoadMore]);

  // 回到首页：只有数据版本变过才重载；切布局不再触发这里。
  // E04.1: DB 未就绪前不发起任何列表查询；databaseReady false→true 时 callback 变化
  // 会让 focus effect 重跑，从而在首次启动 / 重试成功后恰好触发一次首载。
  useFocusEffect(
    useCallback(() => {
      if (!databaseReady) return undefined;

      syncListOnFocus();

      return () => {
        if (layoutRef.current === 'timeline') {
          void setPreference(PREF_KEYS.homeScrollY, String(scrollYRef.current));
        }
      };
    }, [databaseReady, syncListOnFocus]),
  );

  // Load more when scrolling to bottom
  const loadMore = useCallback(async () => {
    // state 是异步的：连续 onEndReached 用 ref 挡住重入；首次加载未成功前不取后续页。
    // 数据版本必须与列表基线一致：重载/刷新失败后版本已变时，不能把新版本的分页
    // 混进旧快照的列表里（等 focus / 下拉刷新整批重载成功后再续页）。
    if (
      !databaseReady ||
      loadingMoreRef.current ||
      isLoadingRef.current ||
      !hasMore ||
      !hasMoreRef.current
    ) {
      return;
    }
    // 未就绪 / 首次加载未成功前不调用数据版本 getter（上面已挡掉）。
    const version = getDiaryDataVersion();
    if (lastLoadedVersionRef.current === null || version !== lastLoadedVersionRef.current) return;

    // 追加会改变内容高度：先作废尚未应用的滚动恢复，避免旧目标在这时被重新应用。
    pendingScrollRestoreRef.current = null;
    const page = currentPageRef.current + 1;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    loadMoreRequestIdRef.current = requestId;
    isLoadingRef.current = true;
    loadingMoreRef.current = true;
    setLoadingMore(true);

    try {
      const { diaries: newDiaries } = await getDiariesPaginated(PAGE_SIZE, page * PAGE_SIZE);
      if (requestId !== requestIdRef.current) return;

      setDiaries((prev) => appendUniqueDiaries(prev, newDiaries));
      const nextHasMore = newDiaries.length === PAGE_SIZE;
      hasMoreRef.current = nextHasMore;
      setHasMore(nextHasMore);
      currentPageRef.current = page;
      // loadMore 只追加后续页，不更新「第 0 页基线版本」：
      // 若请求前/期间数据已变过，下次 focus 仍会以版本差异整批重载（含第 0 页）。
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      // 失败：不追加、不推进页号、不改 hasMore → 下次触底重试同一页。
      console.error('Failed to load diaries:', error);
    } finally {
      // 只有仍拥有当前 append token 的 loadMore 才能清 spinner / 重入守卫；
      // 被刷新或重载取代的旧请求不能清掉后来新 append 的状态。
      if (loadMoreRequestIdRef.current === requestId) {
        loadMoreRequestIdRef.current = null;
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
      if (requestId === requestIdRef.current) isLoadingRef.current = false;
    }
  }, [databaseReady, hasMore]);

  // 下拉刷新是显式重载：无论数据版本是否变化，总是从第 0 页重新取并重置分页。
  const onRefresh = useCallback(async () => {
    if (!databaseReady) return;
    setRefreshing(true);
    // 接管列表：作废进行中的追加（含 spinner）与尚未应用的滚动恢复。
    pendingScrollRestoreRef.current = null;
    clearPendingLoadMore();
    const refreshSeq = refreshSeqRef.current + 1;
    refreshSeqRef.current = refreshSeq;
    const version = getDiaryDataVersion();
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    isLoadingRef.current = true;
    const isInitialLoad = lastLoadedVersionRef.current === null;

    try {
      const { diaries: freshDiaries } = await getDiariesPaginated(PAGE_SIZE, 0);
      if (requestId !== requestIdRef.current) return;

      setDiaries(dedupeDiaries(freshDiaries));
      currentPageRef.current = 0;
      const nextHasMore = freshDiaries.length === PAGE_SIZE;
      hasMoreRef.current = nextHasMore;
      setHasMore(nextHasMore);
      lastLoadedVersionRef.current = version;
      if (isInitialLoad) setInitialLoadSettled(true);
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      if (isInitialLoad) setInitialLoadSettled(true);
      // 失败：保留旧列表和旧分页（不重置页号）→ 下次触底仍可续取旧列表的下一页。
      console.error('Failed to load diaries:', error);
    } finally {
      if (requestId === requestIdRef.current) isLoadingRef.current = false;
      if (refreshSeq === refreshSeqRef.current) setRefreshing(false);
    }
  }, [clearPendingLoadMore, databaseReady]);

  const renderItem = ({ item, index }: { item: DiaryEntry; index: number }) => {
    const header = sectionHeaders[index];
    return (
      <View>
        {header ? (
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionHeaderText, customFontsReady && typography.body]}>
              {header}
            </Text>
          </View>
        ) : null}
        <TimelineCard
          diary={item}
          onPress={() => navigation.navigate('Detail', { diaryId: item.id })}
        />
      </View>
    );
  };

  const renderCarouselItem = ({ item }: { item: DiaryEntry }) => (
    <CarouselCard
      diary={item}
      width={SCREEN_WIDTH}
      onPress={() => navigation.navigate('Detail', { diaryId: item.id })}
    />
  );

  const toggleLayout = () => {
    setLayout(layout === 'timeline' ? 'carousel' : 'timeline');
  };

  const renderEmpty = () => (
    <View style={styles.emptyContainer}>
      <Text style={styles.emptyTitle}>还没有日记</Text>
      <Text style={styles.emptySubtitle}>点击右下角按钮开始写日记</Text>
    </View>
  );

  const renderFooter = () => {
    if (!loadingMore) return null;
    return (
      <View style={styles.footer}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.footerText}>加载更多...</Text>
      </View>
    );
  };

  // E04.1: 数据库未就绪或首个列表请求尚未结束时，用骨架占据列表区（不遮挡头部）。
  const showHomeSkeleton = !databaseReady || !initialLoadSettled;
  const emptyListComponent = showHomeSkeleton ? (
    <HomeSkeleton width={layout === 'carousel' ? SCREEN_WIDTH : undefined} />
  ) : (
    renderEmpty()
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        {/* 字体未就绪时沿用系统字体；加载完成后同一实例切到 PlayfairDisplay。 */}
        <Text
          style={[styles.headerTitle, customFontsReady && typography.appName]}
          testID="home-title"
        >
          Vivido
        </Text>
        <View style={styles.headerButtons}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={toggleLayout}
            accessibilityRole="button"
            accessibilityLabel="切换浏览布局"
            testID="home-layout-toggle"
          >
            <AppIcon
              name={layout === 'timeline' ? 'grid' : 'layers'}
              size={APP_ICON_SIZE}
              color={colors.textSecondary}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.headerButton, !databaseReady && styles.actionDisabled]}
            onPress={() => navigation.navigate('Discovery')}
            disabled={!databaseReady}
            accessibilityRole="button"
            accessibilityLabel="回顾岛"
            testID="home-discovery-button"
          >
            <AppIcon name="compass" size={APP_ICON_SIZE} color={colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.headerButton, !databaseReady && styles.actionDisabled]}
            onPress={() => navigation.navigate('Settings')}
            disabled={!databaseReady}
            accessibilityRole="button"
            accessibilityLabel="设置"
            testID="home-settings-button"
          >
            <AppIcon name="settings" size={APP_ICON_SIZE} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* E07.1 那年今日：只在有往年同月同日日记时出现，位于两套布局的列表之上。
          作为 FlatList 的兄弟节点渲染，不进入列表数据，所以不改变分页与滚动内容。 */}
      {onThisDayMatches.length > 0 ? (
        <OnThisDaySection
          matches={onThisDayMatches}
          onPress={(diaryId) => navigation.navigate('Detail', { diaryId })}
        />
      ) : null}

      {layout === 'carousel' ? (
        <FlatList
          testID="home-list"
          data={diaries}
          renderItem={renderCarouselItem}
          keyExtractor={(item) => item.id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.carouselList}
          ListEmptyComponent={emptyListComponent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.textSecondary}
            />
          }
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
        />
      ) : (
        <FlatList
          testID="home-list"
          ref={listRef}
          data={diaries}
          renderItem={renderItem}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={emptyListComponent}
          ListFooterComponent={renderFooter}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.textSecondary}
            />
          }
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          showsVerticalScrollIndicator={false}
          onLayout={(event) => {
            viewportHeightRef.current = event.nativeEvent.layout.height;
            const pending = pendingScrollRestoreRef.current;
            applyPendingScrollRestore(
              pending !== null && pending.contentSizeSeen && contentHeightRef.current > 0,
            );
          }}
          onContentSizeChange={(_width, height) => {
            contentHeightRef.current = height;
            const pending = pendingScrollRestoreRef.current;
            if (pending) pending.contentSizeSeen = true;
            applyPendingScrollRestore(viewportHeightRef.current > 0);
          }}
          onScroll={(e) => {
            scrollYRef.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
        />
      )}

      <TouchableOpacity
        style={[styles.fab, !databaseReady && styles.actionDisabled]}
        onPress={() => navigation.navigate('Editor', {})}
        activeOpacity={0.85}
        disabled={!databaseReady}
        accessibilityRole="button"
        accessibilityLabel="写日记"
        testID="home-add-button"
      >
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
};

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing[20],
    paddingVertical: spacing[16],
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    fontSize: fontSizes[32],
    fontWeight: '600',
    color: colors.text,
    letterSpacing: 2,
  },
  headerButtons: {
    flexDirection: 'row',
    gap: spacing[8],
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: radius[14],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  list: {
    paddingVertical: spacing[8],
    flexGrow: 1,
  },
  carouselList: {
    alignItems: 'center',
    paddingVertical: spacing[8],
    flexGrow: 1,
  },
  sectionHeader: {
    paddingHorizontal: spacing[20],
    paddingTop: spacing[16],
    paddingBottom: spacing[6],
  },
  sectionHeaderText: {
    fontSize: fontSizes[13],
    color: colors.textTertiary,
    letterSpacing: 1,
  },
  actionDisabled: {
    opacity: 0.4,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing[16],
    gap: spacing[8],
  },
  footerText: {
    fontSize: fontSizes[13],
    color: colors.textTertiary,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: spacing[120],
  },
  emptyTitle: {
    fontSize: fontSizes[18],
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing[8],
  },
  emptySubtitle: {
    fontSize: fontSizes[14],
    color: colors.textSecondary,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: radius[28],
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    ...shadows.fab,
  },
  fabText: {
    fontSize: fontSizes[28],
    color: colors.onPrimary,
    fontWeight: '300',
    marginTop: -spacing[2],
  },
}));

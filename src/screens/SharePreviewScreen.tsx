import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  View,
  StyleSheet,
  PixelRatio,
  ScrollView,
  Switch,
  TouchableOpacity,
  useWindowDimensions,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Text } from '../components/FontText';
import { useNavigation, usePreventRemove, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MeasureJournal, SharePaper } from '../components/SharePaper';
import { layoutJournal, captureLimit } from '../utils/shareLayout';
import { RootStackParamList, DiaryEntry } from '../types';
import { getDiaryById } from '../services/database';
import { StyledDialog } from '../components/StyledDialog';
import { getOrderedMedia } from '../utils/media';
import { typography, fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';
import {
  captureShareImage,
  saveImageToLibrary,
  shareImage,
  cleanupShareImage,
  cleanupStaleShareImages,
  relocateViewShotFile,
} from '../services/share';

type NavigationProp = NativeStackNavigationProp<RootStackParamList, 'SharePreview'>;
type SharePreviewRouteProp = RouteProp<RootStackParamList, 'SharePreview'>;

const MAX_CARD_WIDTH = 480;
const PAGE_GAP = spacing[16];

type DialogState = {
  visible: boolean;
  title: string;
  message: string;
  showSettingsButton: boolean;
};

const CLOSED_DIALOG: DialogState = {
  visible: false,
  title: '',
  message: '',
  showSettingsButton: false,
};

export const SharePreviewScreen: React.FC = () => {
  const { diaryId } = useRoute<SharePreviewRouteProp>().params;
  return <DiaryPreview key={diaryId} diaryId={diaryId} />;
};

function DiaryPreview({ diaryId }: { diaryId: string }) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(160, Math.min(width - spacing[16] * 2, MAX_CARD_WIDTH));
  const [imageRatios, setImageRatios] = useState<Record<string, number | null>>({});
  const { colors } = useTheme();
  const navigation = useNavigation<NavigationProp>();

  const [diary, setDiary] = useState<DiaryEntry | null>(null);
  const [includeTitle, setIncludeTitle] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  usePreventRemove(busy === 'save', () => {});
  const [dialog, setDialog] = useState<DialogState>(CLOSED_DIALOG);

  const cards = useRef<(View | null)[]>([]);
  const scroll = useRef<ScrollView>(null);
  const [current, setCurrent] = useState(0);
  const [displayed, setDisplayed] = useState<Record<string, boolean>>({});
  const [measure, setMeasure] = useState<{ width: number; body?: string[]; title?: string[] }>({
    width: 0,
  });
  const onDisplay = useCallback((id: string, ready: boolean) => {
    setDisplayed((prev) => (prev[id] === ready ? prev : { ...prev, [id]: ready }));
  }, []);
  const onRatio = useCallback((id: string, ratio: number | null) => {
    setImageRatios((prev) =>
      // 重新解码的采样尺寸可能相差一个像素，只取首次比例，仍允许报告失败。
      prev[id] === null || (prev[id] !== undefined && ratio !== null)
        ? prev
        : { ...prev, [id]: ratio },
    );
  }, []);
  const running = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    setIncludeTitle(true);
    cleanupStaleShareImages();
    getDiaryById(diaryId)
      .then(setDiary)
      .catch((error) => {
        console.error('Failed to load diary for share:', error);
        setDiary(null);
      })
      .finally(() => setLoading(false));
  }, [diaryId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const closeDialog = useCallback(() => setDialog(CLOSED_DIALOG), []);

  const title = diary?.title?.trim() ?? '';
  const body = diary?.content ?? '';
  const media = React.useMemo(() => getOrderedMedia(diary?.media ?? []), [diary]);
  const images = media.filter((item) => item.type === 'image');
  const orderedImages = images.filter((item) => imageRatios[item.id] !== null);
  const imagesPending = orderedImages.some((item) => !imageRatios[item.id] || !displayed[item.id]);
  const measured = measure.width === cardWidth ? measure : undefined;
  const measuring = !!((body && !measured?.body) || (includeTitle && title && !measured?.title));
  const incomplete =
    measured?.body?.length === 0 || (includeTitle && measured?.title?.length === 0);
  const actionsDisabled = busy !== null || imagesPending || measuring || incomplete;
  const scale = PixelRatio.get();
  const pages = React.useMemo(
    () =>
      layoutJournal(
        cardWidth,
        captureLimit(cardWidth, scale),
        includeTitle && title ? (measured?.title ?? []) : [],
        body ? (measured?.body ?? []) : [],
        media
          .filter((item) => item.type === 'image' && imageRatios[item.id] !== null)
          .map((item) => ({ ...item, ratio: imageRatios[item.id] ?? 4 / 3 })),
      ),
    [cardWidth, scale, includeTitle, title, body, measured, media, imageRatios],
  );
  // 滚动翻页时只更新控制栏，复用纸张及原生截图引用。
  const previewCards = React.useMemo(
    () =>
      diary &&
      pages.map((page, i) => (
        <View key={i} style={[styles.card, i > 0 && { marginTop: PAGE_GAP }]}>
          <SharePaper
            page={page}
            date={diary.createdAt}
            width={cardWidth}
            total={pages.length}
            index={i}
            cardRef={(view) => {
              cards.current[i] = view;
            }}
            onRatio={onRatio}
            onDisplay={onDisplay}
          />
        </View>
      )),
    [pages, diary, styles, cardWidth, onRatio, onDisplay],
  );
  const viewport = useRef({ offset: 0, height: 0 });
  const offsets = React.useMemo(() => {
    const starts = [0];
    for (const page of pages) starts.push(starts[starts.length - 1] + page.height + PAGE_GAP);
    return starts;
  }, [pages]);
  const visiblePage = useCallback(
    (offset: number, height: number) => {
      const total = offsets[pages.length] + spacing[24];
      if (height && offset + height >= total - 1) return pages.length - 1;
      const center = offset + height / 2 - spacing[16];
      let index = 0;
      while (index < pages.length - 1 && center >= offsets[index + 1]) index++;
      return index;
    },
    [offsets, pages.length],
  );
  const pageIndex = Math.min(current, pages.length - 1);
  const multiple = pages.length > 1;
  const activeLayout = useRef(pages);
  React.useLayoutEffect(() => {
    activeLayout.current = pages;
    // 测量和照片加载会重新分页，保留原生滚动位置。
    setCurrent(visiblePage(viewport.current.offset, viewport.current.height));
  }, [pages, visiblePage]);

  const jumpTo = (index: number) => {
    const y = offsets[index];
    viewport.current.offset = y;
    scroll.current?.scrollTo({ y, animated: false });
    setCurrent(index);
  };

  const exportPages = async (mode: 'save' | 'share') => {
    if (running.current || actionsDisabled) return;
    running.current = true;
    setBusy(mode);
    const saving = mode === 'save';
    let index = saving ? 0 : pageIndex;
    const remaining = () =>
      multiple && saving ? `第 ${index + 1} 页至第 ${pages.length} 页未保存。` : '';
    const report = (title: string, message: string, showSettingsButton = false) => {
      if (mountedRef.current) setDialog({ visible: true, title, message, showSettingsButton });
    };
    try {
      for (; index < pages.length; index++) {
        if (!mountedRef.current) return;
        const card = cards.current[index];
        if (!card || pages !== activeLayout.current) throw new Error('预览已改变');
        let uri: string | undefined;
        try {
          uri = await captureShareImage(card);
          if (!mountedRef.current) return;
          uri = await relocateViewShotFile(uri);
          if (!mountedRef.current) return;
          if (pages !== activeLayout.current) throw new Error('预览已改变');
          if (!saving) {
            if (!(await shareImage(uri))) report('无法分享', '当前设备不支持系统分享面板。');
            return;
          }
          const result = await saveImageToLibrary(uri);
          if (result.status === 'denied') {
            report(
              '无法保存',
              remaining() +
                (result.canAskAgain
                  ? '请允许 Vivido 写入相册后重试。'
                  : '请到系统设置中为 Vivido 开启相册权限后重试。'),
              !result.canAskAgain,
            );
            return;
          }
        } finally {
          if (uri) await cleanupShareImage(uri);
        }
      }
      report(
        '已保存',
        multiple ? `已将 ${pages.length} 页保存到系统相册。` : '长图已保存到系统相册。',
      );
    } catch (error) {
      console.error('Failed to export journal', error);
      report(saving ? '保存失败' : '分享失败', remaining() + '请检查预览后重试。');
    } finally {
      running.current = false;
      if (mountedRef.current) setBusy(null);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (!diary) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerState}>
          <Text style={styles.emptyText}>这篇日记不存在或已被删除</Text>
          <TouchableOpacity style={styles.primaryButton} onPress={() => navigation.goBack()}>
            <Text style={styles.primaryButtonText}>返回</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const nonImageMedia = media.filter((item) => item.type !== 'image');
  const warnings: string[] = [];
  if (orderedImages.length < images.length) warnings.push('有图片加载失败，已从长图中省略');
  if (nonImageMedia.length) {
    const types = [
      ...new Set(nonImageMedia.map((item) => (item.type === 'video' ? '视频' : '语音'))),
    ];
    warnings.push(types.join('、') + '无法加入长图');
  }
  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerButton}
            disabled={busy === 'save'}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.backText}>← 返回</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>分享长图</Text>
          <View style={styles.headerButton} />
        </View>

        <MeasureJournal
          key={cardWidth}
          width={cardWidth}
          title={title}
          body={body}
          onLines={(key, lines) => {
            setMeasure((prev) => {
              const old = prev.width === cardWidth ? prev : { width: cardWidth };
              return old[key]?.length === lines.length && old[key]?.every((v, i) => v === lines[i])
                ? prev
                : { ...old, [key]: lines };
            });
          }}
        />
        {incomplete && <Text style={styles.hint}>文字排版不完整，请返回后重新打开分享页</Text>}
        <ScrollView
          ref={scroll}
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          removeClippedSubviews={false}
          scrollEnabled={!busy}
          scrollEventThrottle={32}
          onScroll={({ nativeEvent: e }) => {
            const offset = e.contentOffset.y;
            const height = e.layoutMeasurement.height;
            viewport.current = { offset, height };
            if (!multiple || busy) return;
            const index = visiblePage(offset, height);
            if (index !== pageIndex) setCurrent(index);
          }}
        >
          {previewCards}

          {warnings.length > 0 && <Text style={styles.hint}>{warnings.join(' · ')}</Text>}
        </ScrollView>

        {/* 底部操作栏 */}
        <SafeAreaView edges={['bottom']} style={styles.controls}>
          {multiple && (
            <View style={styles.pager}>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={!!busy || pageIndex === 0}
                onPress={() => jumpTo(pageIndex - 1)}
                style={[styles.headerButton, pageIndex === 0 && styles.actionDisabled]}
              >
                <Text style={styles.backText}>上一页</Text>
              </TouchableOpacity>
              <Text style={styles.optionLabel}>
                第 {pageIndex + 1} / {pages.length} 页
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={!!busy || pageIndex === pages.length - 1}
                onPress={() => jumpTo(pageIndex + 1)}
                style={[
                  styles.headerButton,
                  pageIndex === pages.length - 1 && styles.actionDisabled,
                ]}
              >
                <Text style={styles.backText}>下一页</Text>
              </TouchableOpacity>
            </View>
          )}
          {title ? (
            <View style={styles.titleOption}>
              <Text style={styles.optionLabel}>包含日记标题</Text>
              <Switch
                accessibilityLabel="包含日记标题"
                value={includeTitle}
                onValueChange={setIncludeTitle}
                disabled={busy !== null}
                thumbColor={colors.sheet}
                trackColor={{ false: colors.inkMuted, true: colors.accent }}
                ios_backgroundColor={colors.inkMuted}
              />
            </View>
          ) : null}

          <View style={styles.actionBar}>
            <TouchableOpacity
              style={[
                styles.actionButton,
                styles.saveButton,
                actionsDisabled && styles.actionDisabled,
              ]}
              onPress={() => exportPages('save')}
              disabled={actionsDisabled}
              activeOpacity={0.85}
            >
              {busy === 'save' ? (
                <ActivityIndicator color={colors.onPrimary} size="small" />
              ) : (
                <Text style={styles.saveButtonText}>{multiple ? '保存全部' : '保存到相册'}</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.actionButton,
                styles.shareButton,
                actionsDisabled && styles.actionDisabled,
              ]}
              onPress={() => exportPages('share')}
              disabled={actionsDisabled}
              activeOpacity={0.85}
            >
              {busy === 'share' ? (
                <ActivityIndicator color={colors.primary} size="small" />
              ) : (
                <Text style={styles.shareButtonText}>
                  {imagesPending
                    ? '图片加载中…'
                    : measuring
                      ? '排版中…'
                      : multiple
                        ? '分享当前页'
                        : '分享'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </SafeAreaView>

      <StyledDialog
        visible={dialog.visible}
        title={dialog.title}
        message={dialog.message}
        buttons={
          dialog.showSettingsButton
            ? [
                { text: '取消', style: 'cancel', onPress: closeDialog },
                {
                  text: '去设置',
                  style: 'default',
                  onPress: () => {
                    closeDialog();
                    Linking.openSettings();
                  },
                },
              ]
            : [{ text: '好的', style: 'default', onPress: closeDialog }]
        }
        onDismiss={closeDialog}
      />
    </View>
  );
}

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
  },
  flex: {
    flex: 1,
  },
  centerState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing[16],
  },
  emptyText: {
    fontSize: fontSizes[16],
    color: colors.text,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing[16],
    backgroundColor: colors.surface,
  },
  headerButton: {
    minWidth: 60,
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: spacing[4],
  },
  backText: {
    fontSize: fontSizes[16],
    color: colors.text,
    fontWeight: '500',
  },
  headerTitle: {
    fontSize: fontSizes[16],
    color: colors.text,
    fontWeight: '600',
  },
  titleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[8],
  },
  optionLabel: {
    fontSize: fontSizes[15],
    color: colors.text,
    ...typography.body,
  },
  scrollContent: {
    alignItems: 'center',
    paddingVertical: spacing[16],
    paddingBottom: spacing[24],
  },
  card: { ...shadows.card },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hint: {
    ...typography.body,
    fontSize: fontSizes[13],
    color: colors.inkMuted,
    marginTop: spacing[14],
    paddingHorizontal: spacing[20],
    textAlign: 'center',
  },
  controls: {
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[10],
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  actionBar: {
    flexDirection: 'row',
    gap: spacing[12],
    paddingTop: spacing[4],
  },
  actionButton: {
    flex: 1,
    minHeight: spacing[50],
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionDisabled: {
    opacity: 0.6,
  },
  saveButton: {
    backgroundColor: colors.accent,
  },
  saveButtonText: {
    color: colors.onPrimary,
    fontSize: fontSizes[15],
    fontWeight: '600',
  },
  shareButton: {
    backgroundColor: alpha(colors.accent, 0.1),
  },
  shareButtonText: {
    color: colors.accent,
    fontSize: fontSizes[15],
    fontWeight: '600',
  },
  primaryButton: {
    paddingHorizontal: spacing[20],
    paddingVertical: spacing[12],
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  primaryButtonText: {
    color: colors.onPrimary,
    fontSize: fontSizes[15],
    fontWeight: '600',
  },
}));

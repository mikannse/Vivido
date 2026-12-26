import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Switch,
  TouchableOpacity,
  useWindowDimensions,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Text } from '../components/FontText';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { RootStackParamList, DiaryEntry } from '../types';
import { getDiaryById } from '../services/database';
import { StyledDialog } from '../components/StyledDialog';
import { getOrderedMedia } from '../utils/media';
import { typography, fontSizes, lineHeights, spacing, radius, alpha } from '../theme';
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

// 截断规则（Story 5.2）：控制长图最大高度，缓解截图内存压力
const MAX_CONTENT_LINES = 40;
const MAX_IMAGES = 6;
const MAX_CARD_WIDTH = 480;

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const formatShareDate = (timestamp: number): string => {
  const date = new Date(timestamp);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()]}`;
};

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
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width - spacing[16] * 2, MAX_CARD_WIDTH);
  const [imageRatios, setImageRatios] = useState<Record<string, number | null>>({});
  const { colors } = useTheme();
  const navigation = useNavigation<NavigationProp>();
  const route = useRoute<SharePreviewRouteProp>();
  const { diaryId } = route.params;

  const [diary, setDiary] = useState<DiaryEntry | null>(null);
  const [includeTitle, setIncludeTitle] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [dialog, setDialog] = useState<DialogState>(CLOSED_DIALOG);

  // 截图目标：预览卡片本身即被 captureRef 截取，保证「所见即所得」
  const cardRef = useRef<View>(null);
  // 已生成未清理的临时长图，页面卸载时兜底删除
  const pendingImageUri = useRef<string | null>(null);
  // 在途离开保护：截图异步 resolve 时检查页面是否已卸载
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
    return () => {
      mountedRef.current = false;
      if (pendingImageUri.current) {
        cleanupShareImage(pendingImageUri.current);
        pendingImageUri.current = null;
      }
    };
  }, []);

  const closeDialog = useCallback(() => setDialog(CLOSED_DIALOG), []);

  // 截图并登记临时文件；失败时弹提示并返回 null
  const captureCard = async (): Promise<string | null> => {
    if (!cardRef.current) {
      return null;
    }
    try {
      const rawUri = await captureShareImage(cardRef);

      // 在途离开保护：组件已卸载时立即删除临时文件
      if (!mountedRef.current) {
        cleanupShareImage(rawUri);
        return null;
      }

      // 统一迁入 cacheDirectory（iOS 上 view-shot 写入 NSTemporaryDirectory/ReactNative），
      // 使 cleanupStaleShareImages 兜底清理在两平台真实生效
      const uri = await relocateViewShotFile(rawUri);

      if (pendingImageUri.current && pendingImageUri.current !== uri) {
        cleanupShareImage(pendingImageUri.current);
      }
      pendingImageUri.current = uri;
      return uri;
    } catch (error) {
      console.error('Failed to capture share image:', error);
      setDialog({
        visible: true,
        title: '生成失败',
        message: '长图生成失败，请重试。若日记内容过长，可先减少图片数量。',
        showSettingsButton: false,
      });
      return null;
    }
  };

  const handleSaveToAlbum = async () => {
    if (busy) return;
    setBusy('save');
    try {
      const uri = await captureCard();
      if (!uri) return;
      const result = await saveImageToLibrary(uri);
      if (result.status === 'saved') {
        // 已入相册，临时文件使命完成
        cleanupShareImage(uri);
        if (pendingImageUri.current === uri) {
          pendingImageUri.current = null;
        }
        setDialog({
          visible: true,
          title: '已保存',
          message: '长图已保存到系统相册。',
          showSettingsButton: false,
        });
      } else {
        setDialog({
          visible: true,
          title: '无法保存',
          message: result.canAskAgain
            ? 'Vivido 没有相册写入权限，请在弹出的系统请求中允许访问。'
            : '相册权限已被拒绝。请到系统设置中为 Vivido 开启相册权限后重试。',
          showSettingsButton: !result.canAskAgain,
        });
      }
    } catch (error) {
      console.error('Failed to save share image:', error);
      setDialog({
        visible: true,
        title: '保存失败',
        message: '保存到相册时出错，请重试。',
        showSettingsButton: false,
      });
    } finally {
      setBusy(null);
    }
  };

  const handleShare = async () => {
    if (busy) return;
    setBusy('share');
    try {
      const uri = await captureCard();
      if (!uri) return;
      const shared = await shareImage(uri);

      // 分享完成后清理临时文件（与保存路径遵循相同约定）
      cleanupShareImage(uri);
      if (pendingImageUri.current === uri) {
        pendingImageUri.current = null;
      }

      if (!shared) {
        setDialog({
          visible: true,
          title: '无法分享',
          message: '当前设备不支持系统分享面板。',
          showSettingsButton: false,
        });
      }
    } catch (error) {
      console.error('Failed to share image:', error);
      setDialog({
        visible: true,
        title: '分享失败',
        message: '打开分享面板时出错，请重试。',
        showSettingsButton: false,
      });
    } finally {
      setBusy(null);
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

  const title = diary.title?.trim();
  const media = getOrderedMedia(diary.media);
  const images = media.filter((item) => item.type === 'image');
  const selectedImages = images.slice(0, MAX_IMAGES);
  const orderedImages = selectedImages.filter((item) => imageRatios[item.uri] !== null);
  const nonImageMedia = media.filter((item) => item.type !== 'image');
  const imagesPending = orderedImages.some((item) => !imageRatios[item.uri]);
  const actionsDisabled = busy !== null || imagesPending;
  const warnings: string[] = [];
  if (diary.content && diary.content.split('\n').length > MAX_CONTENT_LINES) {
    warnings.push(`正文仅展示前 ${MAX_CONTENT_LINES} 行`);
  }
  if (orderedImages.length < selectedImages.length) {
    warnings.push('有图片加载失败，已从长图中省略');
  }
  if (images.length > MAX_IMAGES) {
    warnings.push('另有 ' + (images.length - MAX_IMAGES) + ' 张图片未展示');
  }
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
          <TouchableOpacity style={styles.headerButton} onPress={() => navigation.goBack()}>
            <Text style={styles.backText}>← 返回</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>分享长图</Text>
          <View style={styles.headerButton} />
        </View>

        {/* 长图预览：卡片本身即截图目标 */}
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View
            testID="share-image-card"
            ref={cardRef}
            collapsable={false}
            style={[styles.card, { width: cardWidth }]}
          >
            <View style={styles.inkMark} />
            {includeTitle && title ? <Text style={styles.cardTitle}>{title}</Text> : null}

            {/* 正文（超长截断） */}
            {diary.content ? (
              <Text style={styles.cardContent} numberOfLines={MAX_CONTENT_LINES}>
                {diary.content}
              </Text>
            ) : null}

            {orderedImages.length > 0 && (
              <View style={styles.cardImages}>
                {orderedImages.map((item) => (
                  <Image
                    key={item.id}
                    source={{ uri: item.uri }}
                    style={[styles.cardImage, { aspectRatio: imageRatios[item.uri] ?? 4 / 3 }]}
                    contentFit="contain"
                    onLoad={({ source }) => {
                      const ratio = source.width / source.height;
                      // 限制竖图高度，超长图在限高区域内完整显示。
                      const aspectRatio =
                        Number.isFinite(ratio) && ratio > 0 ? Math.max(0.75, ratio) : 4 / 3;
                      setImageRatios((prev) => ({ ...prev, [item.uri]: aspectRatio }));
                    }}
                    onError={() => setImageRatios((prev) => ({ ...prev, [item.uri]: null }))}
                  />
                ))}
              </View>
            )}

            <View style={styles.cardFooter}>
              <Text style={styles.cardDate}>{formatShareDate(diary.createdAt)}</Text>
              <Text style={styles.watermark}>Vivido</Text>
            </View>
          </View>

          {warnings.length > 0 && <Text style={styles.hint}>{warnings.join(' · ')}</Text>}
        </ScrollView>

        {/* 底部操作栏 */}
        <SafeAreaView edges={['bottom']} style={styles.controls}>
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
              onPress={handleSaveToAlbum}
              disabled={actionsDisabled}
              activeOpacity={0.85}
            >
              {busy === 'save' ? (
                <ActivityIndicator color={colors.onPrimary} size="small" />
              ) : (
                <Text style={styles.saveButtonText}>保存到相册</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.actionButton,
                styles.shareButton,
                actionsDisabled && styles.actionDisabled,
              ]}
              onPress={handleShare}
              disabled={actionsDisabled}
              activeOpacity={0.85}
            >
              {busy === 'share' ? (
                <ActivityIndicator color={colors.primary} size="small" />
              ) : (
                <Text style={styles.shareButtonText}>{imagesPending ? '图片加载中…' : '分享'}</Text>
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
};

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
  card: {
    ...shadows.card,
    backgroundColor: colors.sheet,
    borderRadius: radius[4],
    paddingHorizontal: spacing[24],
    paddingTop: spacing[32],
    paddingBottom: spacing[20],
  },
  inkMark: {
    width: spacing[24],
    height: spacing[3],
    backgroundColor: colors.accent,
    marginBottom: spacing[20],
  },
  cardTitle: {
    ...typography.title,
    fontSize: fontSizes[26],
    lineHeight: lineHeights[34],
    color: colors.text,
    letterSpacing: 0.8,
    marginBottom: spacing[14],
  },
  cardContent: {
    ...typography.body,
    fontSize: fontSizes[17],
    color: colors.text,
    lineHeight: lineHeights[30],
    letterSpacing: 0.3,
  },
  cardImages: {
    marginTop: spacing[16],
    gap: spacing[12],
  },
  cardImage: {
    width: '100%',
    borderRadius: radius[4],
    backgroundColor: colors.paper,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing[8],
    marginTop: spacing[28],
    paddingTop: spacing[14],
    borderTopWidth: 1,
    borderTopColor: colors.borderWarm,
  },
  cardDate: {
    ...typography.body,
    fontSize: fontSizes[13],
    color: colors.inkMuted,
  },
  watermark: {
    ...typography.appName,
    fontSize: fontSizes[16],
    color: colors.accent,
    letterSpacing: 1,
  },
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

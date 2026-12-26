import React from 'react';
import { View, TouchableOpacity, Dimensions } from 'react-native';
import { Text } from './FontText';
import { Image } from 'expo-image';
import { MediaItem, Tag } from '../types';
import { getOrderedMedia } from '../utils/media';
import { VideoPoster } from './VideoPoster';
import { typography, fontSizes, lineHeights, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';
import { useAppStartup } from '../contexts/AppStartupContext';

/**
 * mediaArea 的高度上限占屏高的比例：空间充足时保持原来看感（0.42 × 屏高）；
 * 当「那年今日」占用高度、轮播列表变矮时，mediaArea 以 flex: 1 先收缩，
 * body 保持自然高度，不再因固定高度而被 `overflow: hidden` 裁掉。
 */
export const CAROUSEL_MEDIA_MAX_HEIGHT_RATIO = 0.42;

interface CarouselCardProps {
  diary: {
    id: string;
    title: string;
    content: string;
    media: MediaItem[];
    tags: Tag[];
    createdAt: number;
  };
  width: number;
  onPress: () => void;
}

const formatFullDate = (timestamp: number): string => {
  const date = new Date(timestamp);
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date
    .getDate()
    .toString()
    .padStart(2, '0')}日 · ${weekdays[date.getDay()]}`;
};

/**
 * 卡片轮播布局的大图单焦点卡片（决策 2026-07-07：独立组件，不复用 TimelineCard）。
 * 一屏一张、翻阅回忆的心态。颜色/字体走 theme token。
 */
export const CarouselCard: React.FC<CarouselCardProps> = ({ diary, width, onPress }) => {
  const styles = useStyles();
  // E04.1: 字体仍在加载或已加载失败时，卡片文本显式退回系统字体；字体就绪后同一实例切回自定义字体。
  const { fontsLoaded, fontsFailed } = useAppStartup();
  const customFontsReady = fontsLoaded && !fontsFailed;
  const orderedMedia = getOrderedMedia(diary.media);
  const cover = orderedMedia[0];
  const isVideoCover = cover?.type === 'video';
  const isAudioCover = cover?.type === 'audio';
  // 安全取内容预览：content 可能为 null，先回退为空字符串
  // 无媒体时取正文第一行（按换行符截取），不限字数
  const contentPreview = (diary.content ?? '').split('\n')[0] || '无内容';

  return (
    <View style={[styles.wrapper, { width }]} testID={`carousel-card-wrapper-${diary.id}`}>
      <TouchableOpacity
        style={styles.card}
        onPress={onPress}
        activeOpacity={0.92}
        testID={`carousel-card-${diary.id}`}
      >
        <View style={styles.mediaArea} testID={`carousel-card-media-${diary.id}`}>
          {cover ? (
            isVideoCover ? (
              <VideoPoster
                mediaId={cover.id}
                thumbnailUri={cover.thumbnail}
                videoUri={cover.uri}
                enableGeneratedThumbnail
                style={styles.media}
              />
            ) : isAudioCover ? (
              <View style={styles.mediaPlaceholder}>
                <Text style={styles.audioIcon}>♪</Text>
                <Text style={[styles.audioLabel, customFontsReady && typography.body]}>
                  语音附件
                </Text>
              </View>
            ) : (
              <Image source={{ uri: cover.uri }} style={styles.media} contentFit="cover" />
            )
          ) : (
            <View style={styles.mediaPlaceholder}>
              <Text style={[styles.placeholderText, customFontsReady && typography.body]}>
                {contentPreview}
              </Text>
            </View>
          )}
          {orderedMedia.length > 1 && (
            <View style={styles.countBadge}>
              <Text style={styles.countText}>{orderedMedia.length}</Text>
            </View>
          )}
        </View>

        <View style={styles.body} testID={`carousel-card-body-${diary.id}`}>
          <Text style={[styles.date, customFontsReady && typography.body]}>
            {formatFullDate(diary.createdAt)}
          </Text>
          <Text style={[styles.title, customFontsReady && typography.title]} numberOfLines={2}>
            {diary.title || '无标题'}
          </Text>
          {diary.content ? (
            <Text
              style={[styles.preview, customFontsReady && typography.body]}
              numberOfLines={cover ? 2 : 5}
            >
              {diary.content}
            </Text>
          ) : null}

          {diary.tags.length > 0 && (
            <View style={styles.tagRow}>
              {diary.tags.slice(0, 4).map((tag) => (
                <View key={tag.id} style={styles.tagPill}>
                  <View style={[styles.tagDot, { backgroundColor: tag.color }]} />
                  <Text style={[styles.tagText, customFontsReady && typography.body]}>
                    {tag.name}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </TouchableOpacity>
    </View>
  );
};

const { height } = Dimensions.get('window');
const MEDIA_MAX_HEIGHT = height * CAROUSEL_MEDIA_MAX_HEIGHT_RATIO;

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  wrapper: {
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[8],
    height: '100%',
  },
  card: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius[24],
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: alpha(colors.border, 0.35),
    ...shadows.cardElevated,
  },
  mediaArea: {
    width: '100%',
    // 响应式：有空间时 flex 长到旧版 0.42×屏高的上限；列表因上方 section 变矮时先收缩，
    // 让 body 的自然高度始终完整可见（不再用固定 height 把 body 裁掉）。
    flex: 1,
    maxHeight: MEDIA_MAX_HEIGHT,
    minHeight: 0,
    position: 'relative',
    backgroundColor: colors.background,
  },
  media: {
    width: '100%',
    height: '100%',
  },
  mediaPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing[28],
    backgroundColor: colors.background,
  },
  placeholderText: {
    fontSize: fontSizes[18],
    color: colors.textSecondary,
    lineHeight: lineHeights[30],
    textAlign: 'center',
  },
  audioIcon: {
    fontSize: fontSizes[48],
    color: colors.primary,
    marginBottom: spacing[8],
  },
  audioLabel: {
    fontSize: fontSizes[14],
    color: colors.textSecondary,
  },
  countBadge: {
    position: 'absolute',
    top: 14,
    right: 14,
    backgroundColor: alpha(colors.black, 0.55),
    paddingHorizontal: spacing[10],
    paddingVertical: spacing[4],
    borderRadius: radius[12],
  },
  countText: {
    fontSize: fontSizes[12],
    color: colors.white,
    fontWeight: '600',
  },
  body: {
    padding: spacing[20],
  },
  date: {
    fontSize: fontSizes[12],
    color: colors.primary,
    marginBottom: spacing[8],
    letterSpacing: 0.5,
  },
  title: {
    fontSize: fontSizes[22],
    color: colors.text,
    marginBottom: spacing[10],
    lineHeight: lineHeights[28],
  },
  preview: {
    fontSize: fontSizes[15],
    color: colors.textSecondary,
    lineHeight: lineHeights[24],
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[8],
    marginTop: spacing[14],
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
    color: colors.textSecondary,
  },
}));

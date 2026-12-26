import React, { useRef } from 'react';
import { View, TouchableOpacity, Dimensions, Animated } from 'react-native';
import { Text } from './FontText';
import { Image } from 'expo-image';
import { MediaItem } from '../types';
import { getOrderedMedia } from '../utils/media';
import { typography, fontSizes, lineHeights, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';
import { useAppStartup } from '../contexts/AppStartupContext';
import { VideoPoster } from './VideoPoster';

interface TimelineCardProps {
  diary: {
    id: string;
    title: string;
    content: string;
    media: MediaItem[];
    createdAt: number;
  };
  onPress: () => void;
}

const { width } = Dimensions.get('window');
const CARD_WIDTH = width - 32;
const MEDIA_HEIGHT = CARD_WIDTH * 0.55;

const formatMonthDay = (timestamp: number): { day: string; month: string } => {
  const date = new Date(timestamp);
  return {
    day: date.getDate().toString().padStart(2, '0'),
    month: `${date.getMonth() + 1}月`,
  };
};

const formatWeekDay = (timestamp: number): string => {
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return weekdays[new Date(timestamp).getDay()];
};

// Single full-width image layout
const SingleMediaLayout = ({ uri, onPress }: { uri: string; onPress: () => void }) => {
  const styles = useStyles();
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.95}>
      <Image source={{ uri }} style={styles.singleMedia} contentFit="cover" />
    </TouchableOpacity>
  );
};

// Two images side by side
const DuoMediaLayout = ({ media, onPress }: { media: MediaItem[]; onPress: () => void }) => {
  const styles = useStyles();
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.95} style={styles.duoContainer}>
      <Image source={{ uri: media[0].uri }} style={styles.duoImage} contentFit="cover" />
      <Image source={{ uri: media[1].uri }} style={styles.duoImage} contentFit="cover" />
    </TouchableOpacity>
  );
};

// Grid collage: 1 large + 2 small
const CollageLayout = ({ media, onPress }: { media: MediaItem[]; onPress: () => void }) => {
  const styles = useStyles();
  const mainImage = media[0];
  const subImages = media.slice(1, 3);

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.95} style={styles.collageContainer}>
      <Image source={{ uri: mainImage.uri }} style={styles.collageMain} contentFit="cover" />
      <View style={styles.collageSubContainer}>
        {subImages.map((item) => (
          <Image
            key={item.id}
            source={{ uri: item.uri }}
            style={styles.collageSub}
            contentFit="cover"
          />
        ))}
      </View>
    </TouchableOpacity>
  );
};

// Video indicator overlay
const VideoIndicator = () => {
  const styles = useStyles();
  return (
    <View style={styles.videoIndicator}>
      <View style={styles.goldCircle}>
        <Text style={styles.playIcon}>▶</Text>
      </View>
    </View>
  );
};

// Artistic date display
const ArtisticDate = ({ timestamp, customFonts }: { timestamp: number; customFonts: boolean }) => {
  const styles = useStyles();
  const { day, month } = formatMonthDay(timestamp);
  const weekDay = formatWeekDay(timestamp);

  return (
    <View style={styles.artisticDate}>
      <Text style={[styles.dayNumber, customFonts && typography.appName]}>{day}</Text>
      <View style={styles.dateRight}>
        <Text style={[styles.monthText, customFonts && typography.body]}>{month}</Text>
        <Text style={[styles.weekDayText, customFonts && typography.body]}>{weekDay}</Text>
      </View>
    </View>
  );
};

export const TimelineCard: React.FC<TimelineCardProps> = ({ diary, onPress }) => {
  const styles = useStyles();
  // E04.1: 字体仍在加载或已加载失败时，卡片文本显式退回系统字体；字体就绪后同一实例切回自定义字体。
  const { fontsLoaded, fontsFailed } = useAppStartup();
  const customFontsReady = fontsLoaded && !fontsFailed;
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const orderedMedia = getOrderedMedia(diary.media);
  const images = orderedMedia.filter((m) => m.type === 'image');
  const videos = orderedMedia.filter((m) => m.type === 'video');
  const audios = orderedMedia.filter((m) => m.type === 'audio');
  const hasVideo = videos.length > 0;
  const hasAudio = audios.length > 0;
  const totalMedia = orderedMedia.length;

  const mediaBadge =
    totalMedia > 1 ? (
      <View style={styles.mediaCountBadge} pointerEvents="none">
        <Text style={styles.mediaCountText}>{totalMedia} 个附件</Text>
      </View>
    ) : null;

  const previewContent =
    diary.content.length > 60 ? diary.content.slice(0, 60) + '...' : diary.content;

  const handlePressIn = () => {
    Animated.spring(scaleAnim, {
      toValue: 0.98,
      useNativeDriver: true,
      friction: 8,
      tension: 100,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: true,
      friction: 8,
      tension: 100,
    }).start();
  };

  const renderMedia = () => {
    if (totalMedia === 0) return null;

    if (images.length === 1) {
      return <SingleMediaLayout uri={images[0].uri} onPress={onPress} />;
    }

    if (images.length === 2) {
      return <DuoMediaLayout media={images.slice(0, 2)} onPress={onPress} />;
    }

    // 3+ images - collage
    return <CollageLayout media={images.slice(0, 3)} onPress={onPress} />;
  };

  return (
    <Animated.View style={[styles.container, { transform: [{ scale: scaleAnim }] }]}>
      <TouchableOpacity
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        activeOpacity={1}
      >
        {/* Full-width media */}
        {images.length > 0 && (
          <View style={styles.mediaContainer}>
            {renderMedia()}
            {hasVideo && <VideoIndicator />}
            {mediaBadge}
          </View>
        )}

        {/* Video only card */}
        {images.length === 0 && videos.length > 0 && (
          <View style={styles.mediaContainer}>
            <VideoPoster
              mediaId={videos[0].id}
              thumbnailUri={videos[0].thumbnail}
              videoUri={videos[0].uri}
              enableGeneratedThumbnail
              style={styles.singleMedia}
            />
            {mediaBadge}
          </View>
        )}

        {/* Content area */}
        <View style={styles.content}>
          {/* Artistic date */}
          <ArtisticDate timestamp={diary.createdAt} customFonts={customFontsReady} />

          {/* Text content */}
          <View style={styles.textContent}>
            <Text style={[styles.title, customFontsReady && typography.title]} numberOfLines={1}>
              {diary.title || '无标题'}
            </Text>
            {previewContent && (
              <Text style={[styles.preview, customFontsReady && typography.body]} numberOfLines={2}>
                {previewContent}
              </Text>
            )}
            {hasAudio && (
              <View style={styles.audioTag}>
                <Text style={[styles.audioTagText, customFontsReady && typography.body]}>
                  ♪ 语音 {audios.length}
                </Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  container: {
    width: CARD_WIDTH,
    backgroundColor: colors.surface,
    borderRadius: radius[20],
    marginHorizontal: spacing[16],
    marginVertical: spacing[10],
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: alpha(colors.borderWarm, 0.3),
    ...shadows.card,
  },
  mediaContainer: {
    width: '100%',
    height: MEDIA_HEIGHT,
    position: 'relative',
  },
  singleMedia: {
    width: '100%',
    height: '100%',
  },
  duoContainer: {
    flexDirection: 'row',
    height: '100%',
    gap: spacing[2],
  },
  duoImage: {
    flex: 1,
    height: '100%',
  },
  collageContainer: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing[2],
  },
  collageMain: {
    flex: 2,
    height: '100%',
  },
  collageSubContainer: {
    flex: 1,
    gap: spacing[2],
  },
  collageSub: {
    flex: 1,
  },
  videoIndicator: {
    position: 'absolute',
    bottom: 12,
    right: 12,
  },
  goldCircle: {
    width: 44,
    height: 44,
    borderRadius: radius[22],
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    ...shadows.playSmall,
  },
  playIcon: {
    fontSize: fontSizes[16],
    color: colors.onPrimary,
    marginLeft: spacing[2],
  },
  content: {
    flexDirection: 'row',
    paddingVertical: spacing[16],
    paddingHorizontal: spacing[16],
    alignItems: 'flex-start',
  },
  artisticDate: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: spacing[12],
    borderRightWidth: 1,
    borderRightColor: colors.border,
    paddingRight: spacing[12],
  },
  dayNumber: {
    fontSize: fontSizes[28],
    fontWeight: '700',
    color: colors.primary,
    lineHeight: lineHeights[32],
  },
  dateRight: {
    marginLeft: spacing[6],
  },
  monthText: {
    fontSize: fontSizes[13],
    color: colors.textSecondary,
  },
  weekDayText: {
    fontSize: fontSizes[11],
    color: colors.textSecondary,
    marginTop: spacing[1],
  },
  textContent: {
    flex: 1,
  },
  title: {
    fontSize: fontSizes[17],
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing[6],
    lineHeight: lineHeights[22],
  },
  preview: {
    fontSize: fontSizes[14],
    color: colors.textSecondary,
    lineHeight: lineHeights[20],
  },
  audioTag: {
    alignSelf: 'flex-start',
    marginTop: spacing[8],
    paddingHorizontal: spacing[8],
    paddingVertical: spacing[3],
    borderRadius: radius.pill,
    backgroundColor: alpha(colors.primary, 0.1),
  },
  audioTagText: {
    fontSize: fontSizes[11],
    color: colors.primary,
  },
  mediaCountBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: alpha(colors.black, 0.65),
    paddingHorizontal: spacing[8],
    paddingVertical: spacing[4],
    borderRadius: radius[10],
  },
  mediaCountText: {
    fontSize: fontSizes[12],
    color: colors.white,
    fontWeight: '600',
  },
}));

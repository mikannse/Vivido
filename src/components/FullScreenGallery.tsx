import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Dimensions,
  Modal,
  TouchableOpacity,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';
import { Text } from './FontText';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { MediaItem } from '../types';
import { fontFamilies, fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface FullScreenGalleryProps {
  media: MediaItem[];
  initialIndex?: number;
  visible: boolean;
  onClose: () => void;
  dateInfo?: string;
}

const { width, height } = Dimensions.get('window');

const VideoPlayer = React.memo(({ uri, shouldPlay }: { uri: string; shouldPlay: boolean }) => {
  const player = useVideoPlayer(uri);

  useEffect(() => {
    if (shouldPlay) {
      player.play();
    } else {
      player.pause();
    }
  }, [player, shouldPlay]);

  useEffect(() => {
    return () => {
      player.release();
    };
  }, [player]);

  return (
    <View style={videoStyles.container}>
      <VideoView player={player} style={videoStyles.video} contentFit="contain" nativeControls />
    </View>
  );
});

VideoPlayer.displayName = 'VideoPlayer';

const videoStyles = StyleSheet.create({
  container: {
    width: width,
    height: height * 0.7,
    justifyContent: 'center',
    alignItems: 'center',
  },
  video: {
    width: '100%',
    height: '100%',
  },
});

export const FullScreenGallery: React.FC<FullScreenGalleryProps> = ({
  media,
  initialIndex = 0,
  visible,
  onClose,
  dateInfo,
}) => {
  const styles = useStyles();
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const flatListRef = useRef<FlatList<MediaItem>>(null);

  useEffect(() => {
    if (visible) {
      const nextIndex = Math.min(Math.max(initialIndex, 0), Math.max(media.length - 1, 0));
      setCurrentIndex(nextIndex);

      requestAnimationFrame(() => {
        flatListRef.current?.scrollToIndex({ index: nextIndex, animated: false });
      });
    }
  }, [visible, initialIndex, media.length]);

  const goToNext = useCallback(() => {
    if (currentIndex < media.length - 1) {
      const nextIndex = currentIndex + 1;
      setCurrentIndex(nextIndex);
      flatListRef.current?.scrollToIndex({ index: nextIndex, animated: true });
    }
  }, [currentIndex, media.length]);

  const goToPrev = useCallback(() => {
    if (currentIndex > 0) {
      const prevIndex = currentIndex - 1;
      setCurrentIndex(prevIndex);
      flatListRef.current?.scrollToIndex({ index: prevIndex, animated: true });
    }
  }, [currentIndex]);

  const handleMomentumScrollEnd = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nextIndex = Math.round(event.nativeEvent.contentOffset.x / width);
    if (!Number.isNaN(nextIndex)) {
      setCurrentIndex(nextIndex);
    }
  }, []);

  const renderMediaItem = useCallback(
    ({ item, index }: { item: MediaItem; index: number }) => {
      const isVideo = item.type === 'video';
      const isAudio = item.type === 'audio';

      return (
        <View style={styles.mediaPage}>
          {isVideo ? (
            <VideoPlayer uri={item.uri} shouldPlay={visible && index === currentIndex} />
          ) : isAudio ? (
            <View style={styles.audioPlaceholder}>
              <Text style={styles.audioPlaceholderIcon}>♪</Text>
              <Text style={styles.audioPlaceholderLabel}>语音附件</Text>
            </View>
          ) : (
            <Image source={{ uri: item.uri }} style={styles.fullImage} contentFit="contain" />
          )}
        </View>
      );
    },
    [currentIndex, visible, styles],
  );

  if (!visible || media.length === 0) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.controlsOverlay}>
          <View style={styles.header}>
            <TouchableOpacity style={styles.closeButton} onPress={onClose}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
            {dateInfo && <Text style={styles.dateText}>{dateInfo}</Text>}
          </View>

          <View style={styles.pageIndicator}>
            {media.map((_, index) => (
              <View key={index} style={[styles.dot, index === currentIndex && styles.activeDot]} />
            ))}
          </View>

          <FlatList
            ref={flatListRef}
            data={media}
            renderItem={renderMediaItem}
            keyExtractor={(item) => item.id}
            horizontal
            pagingEnabled
            initialScrollIndex={Math.min(Math.max(initialIndex, 0), Math.max(media.length - 1, 0))}
            getItemLayout={(_, index) => ({
              length: width,
              offset: width * index,
              index,
            })}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={handleMomentumScrollEnd}
            onScrollToIndexFailed={(info) => {
              console.warn('Scroll to index failed:', info);
              // Fallback: scroll to position manually
              flatListRef.current?.scrollToOffset({
                offset: info.index * width,
                animated: true,
              });
            }}
            style={styles.mediaContainer}
          />

          {currentIndex > 0 && (
            <TouchableOpacity style={styles.navButtonLeft} onPress={goToPrev}>
              <Text style={styles.navArrow}>‹</Text>
            </TouchableOpacity>
          )}
          {currentIndex < media.length - 1 && (
            <TouchableOpacity style={styles.navButtonRight} onPress={goToNext}>
              <Text style={styles.navArrow}>›</Text>
            </TouchableOpacity>
          )}

          <View style={styles.bottomInfo}>
            <Text style={styles.counterText}>
              {currentIndex + 1} / {media.length}
            </Text>
          </View>
        </View>

        <TouchableOpacity style={styles.closeTapArea} onPress={onClose} activeOpacity={1} />
      </View>
    </Modal>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    flex: 1,
    backgroundColor: alpha(colors.galleryBackdrop, 0.98),
  },
  controlsOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1,
  },
  closeTapArea: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing[50],
    paddingHorizontal: spacing[20],
    paddingBottom: spacing[16],
    zIndex: 10,
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: radius[20],
    backgroundColor: alpha(colors.white, 0.1),
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeText: {
    fontSize: fontSizes[18],
    color: colors.white,
    fontWeight: '300',
  },
  dateText: {
    marginLeft: spacing[16],
    fontSize: fontSizes[14],
    color: alpha(colors.white, 0.7),
    fontFamily: fontFamilies.body,
  },
  pageIndicator: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingVertical: spacing[12],
    gap: spacing[8],
    zIndex: 10,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: radius[3],
    backgroundColor: alpha(colors.white, 0.3),
  },
  activeDot: {
    backgroundColor: colors.primary,
    width: 18,
  },
  mediaContainer: {
    flex: 1,
    zIndex: 10,
  },
  mediaPage: {
    width: width,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullImage: {
    width: width,
    height: height * 0.7,
  },
  navButtonLeft: {
    position: 'absolute',
    left: 16,
    top: '50%',
    marginTop: -spacing[25],
    width: 50,
    height: 50,
    borderRadius: radius[25],
    backgroundColor: alpha(colors.black, 0.5),
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  navButtonRight: {
    position: 'absolute',
    right: 16,
    top: '50%',
    marginTop: -spacing[25],
    width: 50,
    height: 50,
    borderRadius: radius[25],
    backgroundColor: alpha(colors.black, 0.5),
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  navArrow: {
    fontSize: fontSizes[28],
    color: colors.white,
    fontWeight: '300',
  },
  bottomInfo: {
    alignItems: 'center',
    paddingBottom: spacing[40],
    paddingVertical: spacing[16],
    zIndex: 10,
  },
  counterText: {
    fontSize: fontSizes[14],
    color: alpha(colors.white, 0.6),
  },
  audioPlaceholder: {
    width: width,
    height: height * 0.7,
    justifyContent: 'center',
    alignItems: 'center',
  },
  audioPlaceholderIcon: {
    fontSize: fontSizes[64],
    color: alpha(colors.white, 0.6),
    marginBottom: spacing[16],
  },
  audioPlaceholderLabel: {
    fontSize: fontSizes[16],
    color: alpha(colors.white, 0.4),
    fontFamily: fontFamilies.body,
  },
}));

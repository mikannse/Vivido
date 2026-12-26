import React from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import { MediaItem } from '../types';
import { assignMediaPositions } from '../utils/media';
import { VideoPoster } from './VideoPoster';
import { AudioPlayer } from './AudioPlayer';
import { fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface MediaPickerProps {
  media: MediaItem[];
  onMediaChange: (media: MediaItem[]) => void;
}

export const MediaPicker: React.FC<MediaPickerProps> = ({ media, onMediaChange }) => {
  const styles = useStyles();
  const removeMedia = (id: string) => {
    onMediaChange(assignMediaPositions(media.filter((m) => m.id !== id)));
  };

  const audioItems = media.filter((m) => m.type === 'audio');
  const visualItems = media.filter((m) => m.type !== 'audio');

  return (
    <View style={styles.container}>
      {visualItems.length > 0 && (
        <ScrollView horizontal style={styles.mediaList} showsHorizontalScrollIndicator={false}>
          {visualItems.map((item) => (
            <View key={item.id} style={styles.mediaItem}>
              {item.type === 'image' ? (
                <Image source={{ uri: item.uri }} style={styles.mediaPreview} contentFit="cover" />
              ) : (
                <VideoPoster thumbnailUri={item.thumbnail} style={styles.mediaPreview} />
              )}
              <TouchableOpacity
                style={styles.removeButton}
                onPress={() => removeMedia(item.id)}
                activeOpacity={0.8}
              >
                <Text style={styles.removeText}>✕</Text>
              </TouchableOpacity>
              {item.type === 'video' && (
                <View style={styles.videoBadge}>
                  <Text style={styles.videoBadgeText}>视频</Text>
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      {audioItems.length > 0 && (
        <View style={styles.audioList}>
          {audioItems.map((item) => (
            <AudioPlayer
              key={item.id}
              uri={item.uri}
              label={item.fileName || undefined}
              onDelete={() => removeMedia(item.id)}
            />
          ))}
        </View>
      )}
    </View>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    marginTop: spacing[8],
  },
  mediaList: {
    marginTop: spacing[16],
    overflow: 'visible',
  },
  audioList: {
    marginTop: spacing[16],
    gap: spacing[10],
  },
  mediaItem: {
    marginRight: spacing[12],
    position: 'relative',
    overflow: 'visible',
  },
  mediaPreview: {
    width: 88,
    height: 88,
    borderRadius: radius[10],
    backgroundColor: colors.surfaceAlt,
  },
  removeButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: alpha(colors.black, 0.7),
    width: 24,
    height: 24,
    borderRadius: radius[12],
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: {
    color: colors.white,
    fontSize: fontSizes[12],
    fontWeight: '600',
  },
  videoBadge: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: alpha(colors.black, 0.6),
    paddingHorizontal: spacing[6],
    paddingVertical: spacing[2],
    borderRadius: radius[4],
  },
  videoBadgeText: {
    color: colors.white,
    fontSize: fontSizes[10],
    fontWeight: '500',
  },
}));

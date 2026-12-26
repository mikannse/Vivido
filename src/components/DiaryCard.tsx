import React from 'react';
import { View, TouchableOpacity } from 'react-native';
import { Text } from './FontText';
import { Image } from 'expo-image';
import { DiaryEntry } from '../types';
import { fontFamilies, fontSizes, lineHeights, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface DiaryCardProps {
  diary: DiaryEntry;
  onPress: () => void;
}

const formatMonthDay = (timestamp: number): { day: string; month: string } => {
  const date = new Date(timestamp);
  return {
    day: date.getDate().toString(),
    month: `${date.getMonth() + 1}月`,
  };
};

const formatWeekDay = (timestamp: number): string => {
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return weekdays[new Date(timestamp).getDay()];
};

export const DiaryCard: React.FC<DiaryCardProps> = ({ diary, onPress }) => {
  const styles = useStyles();
  const { day, month } = formatMonthDay(diary.createdAt);
  const weekDay = formatWeekDay(diary.createdAt);
  const previewContent = diary.content.slice(0, 80) + (diary.content.length > 80 ? '...' : '');
  const hasMedia = diary.media.length > 0;

  return (
    <TouchableOpacity style={styles.container} onPress={onPress} activeOpacity={0.7}>
      <View style={styles.dateContainer}>
        <Text style={styles.dayNumber}>{day}</Text>
        <Text style={styles.monthText}>{month}</Text>
      </View>

      <View style={styles.content}>
        <View style={styles.metaRow}>
          <Text style={styles.weekDay}>{weekDay}</Text>
          {hasMedia && (
            <View style={styles.mediaBadge}>
              <Text style={styles.mediaCount}>{diary.media.length}</Text>
            </View>
          )}
        </View>

        <Text style={styles.title} numberOfLines={1}>
          {diary.title || '无标题'}
        </Text>

        <Text style={styles.preview} numberOfLines={2}>
          {previewContent || '暂无内容'}
        </Text>
      </View>

      {hasMedia && diary.media[0].type === 'image' && (
        <Image source={{ uri: diary.media[0].uri }} style={styles.thumbnail} contentFit="cover" />
      )}
    </TouchableOpacity>
  );
};

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  container: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius[16],
    padding: spacing[16],
    marginHorizontal: spacing[16],
    marginVertical: spacing[8],
    borderWidth: 1,
    borderColor: alpha(colors.borderWarm, 0.4),
    ...shadows.cardSubtle,
  },
  dateContainer: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: spacing[4],
    minWidth: 44,
  },
  dayNumber: {
    fontSize: fontSizes[22],
    fontWeight: '600',
    color: colors.primary,
    lineHeight: lineHeights[26],
  },
  monthText: {
    fontSize: fontSizes[12],
    color: colors.textSecondary,
    marginTop: spacing[2],
  },
  content: {
    flex: 1,
    marginLeft: spacing[12],
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[8],
    marginBottom: spacing[6],
  },
  weekDay: {
    fontSize: fontSizes[12],
    color: colors.textSecondary,
  },
  mediaBadge: {
    backgroundColor: alpha(colors.primary, 0.1),
    paddingHorizontal: spacing[6],
    paddingVertical: spacing[2],
    borderRadius: radius[4],
  },
  mediaCount: {
    fontSize: fontSizes[11],
    color: colors.primary,
    fontWeight: '500',
  },
  title: {
    fontSize: fontSizes[16],
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing[4],
    fontFamily: fontFamilies.title,
  },
  preview: {
    fontSize: fontSizes[14],
    color: colors.textSecondary,
    lineHeight: lineHeights[20],
    fontFamily: fontFamilies.body,
  },
  thumbnail: {
    width: 72,
    height: 72,
    borderRadius: radius[8],
    marginLeft: spacing[12],
    backgroundColor: colors.surfaceAlt,
  },
}));

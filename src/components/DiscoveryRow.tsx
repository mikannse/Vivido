import React from 'react';
import { View, TouchableOpacity } from 'react-native';
import { Text } from './FontText';
import { DiaryEntry } from '../types';
import { fontSizes, lineHeights, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

export interface DiscoveryRowProps {
  diary: DiaryEntry;
  /** 稳定回调：页面用 useCallback 生成，行内只把日记 id 传回去。 */
  onPress: (diaryId: string) => void;
}

/**
 * 行级 memo 的按值比较：searchDiaries 每次都返回全新的日记对象，字段值没变时
 * 不能因为对象引用变了就重渲。只比较行真正用到的字段和回调身份。
 */
export const areDiscoveryRowPropsEqual = (
  prev: DiscoveryRowProps,
  next: DiscoveryRowProps,
): boolean => {
  if (prev.onPress !== next.onPress) return false;

  const prevDiary = prev.diary;
  const nextDiary = next.diary;
  if (prevDiary === nextDiary) return true;

  if (
    prevDiary.id !== nextDiary.id ||
    prevDiary.title !== nextDiary.title ||
    prevDiary.content !== nextDiary.content ||
    prevDiary.createdAt !== nextDiary.createdAt ||
    prevDiary.tags.length !== nextDiary.tags.length
  ) {
    return false;
  }

  for (let index = 0; index < prevDiary.tags.length; index += 1) {
    const prevTag = prevDiary.tags[index];
    const nextTag = nextDiary.tags[index];
    if (
      prevTag.id !== nextTag.id ||
      prevTag.name !== nextTag.name ||
      prevTag.color !== nextTag.color
    ) {
      return false;
    }
  }

  return true;
};

const DiscoveryRowComponent: React.FC<DiscoveryRowProps> = ({ diary, onPress }) => {
  const styles = useStyles();
  const handlePress = () => onPress(diary.id);

  return (
    <TouchableOpacity
      testID={`discovery-row-${diary.id}`}
      style={styles.diaryItem}
      onPress={handlePress}
      activeOpacity={0.7}
    >
      <Text style={styles.diaryTitle} numberOfLines={1}>
        {diary.title}
      </Text>
      <Text style={styles.diaryDate}>{new Date(diary.createdAt).toLocaleDateString('zh-CN')}</Text>
      <Text style={styles.diaryPreview} numberOfLines={2}>
        {diary.content}
      </Text>
      {diary.tags.length > 0 && (
        <View style={styles.diaryTags}>
          {diary.tags.slice(0, 3).map((tag) => (
            <View key={tag.id} style={[styles.tagDot, { backgroundColor: tag.color }]} />
          ))}
        </View>
      )}
    </TouchableOpacity>
  );
};

DiscoveryRowComponent.displayName = 'DiscoveryRow';

export const DiscoveryRow = React.memo(DiscoveryRowComponent, areDiscoveryRowPropsEqual);

const useStyles = createThemedStyles(({ colors }) => ({
  diaryItem: {
    backgroundColor: colors.surface,
    borderRadius: radius[12],
    padding: spacing[16],
    borderWidth: 1,
    borderColor: alpha(colors.borderWarm, 0.4),
  },
  diaryTitle: {
    fontSize: fontSizes[16],
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing[4],
  },
  diaryDate: {
    fontSize: fontSizes[12],
    color: colors.textTertiary,
    marginBottom: spacing[8],
  },
  diaryPreview: {
    fontSize: fontSizes[14],
    color: colors.textSecondary,
    lineHeight: lineHeights[20],
  },
  diaryTags: {
    flexDirection: 'row',
    marginTop: spacing[8],
    gap: spacing[6],
  },
  tagDot: {
    width: 8,
    height: 8,
    borderRadius: radius[4],
  },
}));

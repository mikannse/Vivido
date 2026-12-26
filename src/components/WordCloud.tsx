import React from 'react';
import { View, TouchableOpacity, ScrollView } from 'react-native';
import { Text } from './FontText';
import { fontSizes, typography, spacing, radius } from '../theme';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';
import type { WordFrequency } from '../types';

interface WordCloudProps {
  data: WordFrequency[];
  onWordPress?: (word: string) => void;
}

// 词云的字号也走共享 token 刻度（level 1 最小 → level 5 最大）。
const WORD_FONT_SIZES: Record<WordFrequency['level'], number> = {
  1: fontSizes[12],
  2: fontSizes[15],
  3: fontSizes[18],
  4: fontSizes[22],
  5: fontSizes[28],
};

export const WordCloud: React.FC<WordCloudProps> = ({ data, onWordPress }) => {
  const styles = useStyles();
  const { colors } = useTheme();
  if (data.length === 0) {
    return null;
  }

  // 暖棕渐变：level 1 最浅 → level 5 最深，中高频词用 primary 橙棕突出
  const getColor = (level: 1 | 2 | 3 | 4 | 5): string => {
    switch (level) {
      case 1:
        return colors.textMuted;
      case 2:
        return colors.textTertiary;
      case 3:
        return colors.textSecondary;
      case 4:
        return colors.primary;
      case 5:
        return colors.text;
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.cloud}>
        {data.map((item, index) => (
          <TouchableOpacity
            key={`${item.word}-${index}`}
            onPress={() => onWordPress?.(item.word)}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.word,
                {
                  fontSize: WORD_FONT_SIZES[item.level],
                  color: getColor(item.level),
                },
              ]}
            >
              {item.word}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    backgroundColor: colors.surface,
    borderRadius: radius[12],
    padding: spacing[16],
    minHeight: 120,
  },
  cloud: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing[12],
    paddingVertical: spacing[8],
  },
  word: {
    ...typography.body,
    marginHorizontal: spacing[4],
  },
}));

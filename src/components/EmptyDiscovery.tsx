import React from 'react';
import { View } from 'react-native';
import { Text } from './FontText';
import { fontSizes, spacing, radius } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface EmptyDiscoveryProps {
  type: 'search' | 'filter' | 'general';
}

const MESSAGES = {
  search: {
    title: '这里暂时还没有回忆',
    subtitle: '换个关键词试试吧',
  },
  filter: {
    title: '没有符合条件的日记',
    subtitle: '试试调整筛选条件',
  },
  general: {
    title: '还没有任何日记',
    subtitle: '去记录今天吧',
  },
};

export const EmptyDiscovery: React.FC<EmptyDiscoveryProps> = ({ type }) => {
  const styles = useStyles();
  const message = MESSAGES[type];

  return (
    <View style={styles.container}>
      <View style={styles.illustration}>
        <Text style={styles.emoji}>📝</Text>
      </View>
      <Text style={styles.title}>{message.title}</Text>
      <Text style={styles.subtitle}>{message.subtitle}</Text>
    </View>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing[40],
    paddingVertical: spacing[60],
  },
  illustration: {
    width: 80,
    height: 80,
    borderRadius: radius[40],
    backgroundColor: colors.surfaceMuted,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing[20],
  },
  emoji: {
    fontSize: fontSizes[36],
  },
  title: {
    fontSize: fontSizes[18],
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
    marginBottom: spacing[8],
  },
  subtitle: {
    fontSize: fontSizes[14],
    color: colors.textSecondary,
    textAlign: 'center',
  },
}));

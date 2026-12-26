import React from 'react';
import { Text, TouchableOpacity, ScrollView } from 'react-native';
import { TimeFilter } from '../types';
import { fontSizes, spacing, radius } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface FilterChipsProps {
  selected: TimeFilter;
  onSelect: (filter: TimeFilter) => void;
}

const TIME_FILTERS: { key: TimeFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'week', label: '本周' },
  { key: 'month', label: '上个月' },
];

export const FilterChips: React.FC<FilterChipsProps> = ({ selected, onSelect }) => {
  const styles = useStyles();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.container}
    >
      {TIME_FILTERS.map((filter) => (
        <TouchableOpacity
          key={filter.key}
          style={[styles.chip, selected === filter.key && styles.chipSelected]}
          onPress={() => onSelect(filter.key)}
          activeOpacity={0.7}
        >
          <Text style={[styles.chipText, selected === filter.key && styles.chipTextSelected]}>
            {filter.label}
          </Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[8],
    gap: spacing[8],
  },
  chip: {
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[8],
    borderRadius: radius[20],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginRight: spacing[8],
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: fontSizes[14],
    color: colors.text,
  },
  chipTextSelected: {
    color: colors.onPrimary,
    fontWeight: '500',
  },
}));

import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { Tag } from '../types';
import { fontSizes, spacing, radius } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface TagChipProps {
  tag: Tag;
  selected?: boolean;
  removable?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
}

export const TagChip: React.FC<TagChipProps> = ({
  tag,
  selected = false,
  removable = false,
  onPress,
  onRemove,
}) => {
  const styles = useStyles();
  return (
    <TouchableOpacity
      style={[
        styles.chip,
        selected && styles.chipSelected,
        { borderColor: tag.color },
        selected && { backgroundColor: tag.color },
      ]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Text style={[styles.text, selected && styles.textSelected]}>{tag.name}</Text>
      {removable && (
        <TouchableOpacity
          style={styles.removeButton}
          onPress={onRemove}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.removeIcon}>×</Text>
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing[12],
    paddingVertical: spacing[6],
    borderRadius: radius[16],
    borderWidth: 1,
    backgroundColor: colors.surface,
    marginRight: spacing[8],
    marginBottom: spacing[8],
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  text: {
    fontSize: fontSizes[13],
    color: colors.text,
  },
  textSelected: {
    color: colors.white,
  },
  removeButton: {
    marginLeft: spacing[4],
  },
  removeIcon: {
    fontSize: fontSizes[16],
    color: colors.textSecondary,
    fontWeight: '600',
  },
}));

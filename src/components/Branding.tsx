import React from 'react';
import { View, Text } from 'react-native';
import { fontFamilies, fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

// Vivido watermark - subtle branding for detail views
export const VividoWatermark = () => {
  const styles = useStyles();
  return (
    <View style={styles.watermark}>
      <Text style={styles.watermarkText}>Vivido</Text>
    </View>
  );
};

// Brand glow effect wrapper
export const BrandGlow = ({
  children,
  intensity = 0.15,
}: {
  children: React.ReactNode;
  intensity?: number;
}) => {
  const styles = useStyles();
  return <View style={[styles.glowContainer, { shadowOpacity: intensity }]}>{children}</View>;
};

// Gold accent badge
export const GoldBadge = ({ text }: { text: string }) => {
  const styles = useStyles();
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{text}</Text>
    </View>
  );
};

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  watermark: {
    alignItems: 'center',
    marginTop: spacing[16],
    marginBottom: spacing[8],
  },
  watermarkText: {
    fontSize: fontSizes[14],
    color: alpha(colors.primary, 0.35),
    fontFamily: fontFamilies.appName,
    letterSpacing: 2,
  },
  glowContainer: {
    ...shadows.glow,
  },
  badge: {
    backgroundColor: alpha(colors.primary, 0.12),
    paddingHorizontal: spacing[10],
    paddingVertical: spacing[4],
    borderRadius: radius[12],
  },
  badgeText: {
    fontSize: fontSizes[12],
    color: colors.primary,
    fontWeight: '600',
  },
}));

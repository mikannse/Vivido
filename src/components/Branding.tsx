import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, fontFamilies, fontSizes, spacing, radius, shadows, alpha } from '../theme';

const BRAND_GOLD = colors.primary;

// Vivido watermark - subtle branding for detail views
export const VividoWatermark = () => (
  <View style={styles.watermark}>
    <Text style={styles.watermarkText}>Vivido</Text>
  </View>
);

// Brand glow effect wrapper
export const BrandGlow = ({
  children,
  intensity = 0.15,
}: {
  children: React.ReactNode;
  intensity?: number;
}) => <View style={[styles.glowContainer, { shadowOpacity: intensity }]}>{children}</View>;

// Gold accent badge
export const GoldBadge = ({ text }: { text: string }) => (
  <View style={styles.badge}>
    <Text style={styles.badgeText}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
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
    color: BRAND_GOLD,
    fontWeight: '600',
  },
});

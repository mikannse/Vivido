import React from 'react';
import { View } from 'react-native';
import { spacing, radius } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

const SKELETON_BLOCKS = [0, 1, 2, 3];

type HomeSkeletonProps = {
  /** 轮播（横向）布局下父容器宽度不确定，需要显式传入屏宽；时间线布局留空即可。 */
  width?: number;
};

/**
 * E04.1 — 首页日记列表的占位骨架。
 *
 * 只占据列表区域（不覆盖头部），不含任何文本，因此字体尚未就绪时也不依赖自定义字体，
 * 也不会出现「加载中...」文案。样式沿用当前页面的暖色值与圆角，E06 统一 token 后再迁移。
 */
export const HomeSkeleton: React.FC<HomeSkeletonProps> = ({ width }) => {
  const styles = useStyles();
  return (
    <View testID="home-skeleton" style={[styles.container, width !== undefined && { width }]}>
      {SKELETON_BLOCKS.map((block) => (
        <View key={block} testID={`home-skeleton-block-${block}`} style={styles.card}>
          <View style={styles.dateLine} />
          <View style={styles.titleLine} />
          <View style={styles.bodyLine} />
          <View style={styles.bodyLineShort} />
        </View>
      ))}
    </View>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    paddingHorizontal: spacing[20],
    paddingTop: spacing[18],
    gap: spacing[16],
  },
  card: {
    backgroundColor: colors.skeletonSurface,
    borderRadius: radius[18],
    padding: spacing[16],
    gap: spacing[10],
  },
  dateLine: {
    width: 60,
    height: 12,
    borderRadius: radius[6],
    backgroundColor: colors.skeletonBar,
  },
  titleLine: {
    width: '58%',
    height: 20,
    borderRadius: radius[8],
    backgroundColor: colors.skeletonBar,
  },
  bodyLine: {
    width: '100%',
    height: 12,
    borderRadius: radius[6],
    backgroundColor: colors.skeletonBarSoft,
  },
  bodyLineShort: {
    width: '72%',
    height: 12,
    borderRadius: radius[6],
    backgroundColor: colors.skeletonBarSoft,
  },
}));

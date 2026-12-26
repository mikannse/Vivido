import React from 'react';
import { ScrollView, TouchableOpacity, View } from 'react-native';
import { Text } from './FontText';
import {
  ON_THIS_DAY_TITLE,
  getOnThisDayCountLabel,
  getOnThisDayTitle,
  getOnThisDayYearLabel,
  type OnThisDayMatch,
} from '../utils/onThisDay';
import { alpha, fontSizes, lineHeights, radius, spacing, typography } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';
import { useAppStartup } from '../contexts/AppStartupContext';

export interface OnThisDaySectionProps {
  /** 已按年份从新到旧、同年 createdAt 从新到旧排好序的匹配（由 getOnThisDayMatches 产出）。 */
  matches: readonly OnThisDayMatch[];
  onPress: (diaryId: string) => void;
}

/**
 * 匹配行列表的最大可视高度（px，约 5 行）。
 * 超过后列表自身在纸条内滚动：所有匹配仍全部渲染、可滚动到达（不截断），
 * 但不会因为匹配很多把首页 FlatList 挤到没有高度。布局尺寸不属于 E06 间距 token
 * 的审计范围（与 width / height 同类），故保留一个有名字的尺寸常量。
 */
export const ON_THIS_DAY_LIST_MAX_HEIGHT = 240;

/**
 * E07.1 「那年今日」：只在有往年同月同日日记时出现的一张安静纸条。
 *
 * - 没有匹配时组件自身也返回 null（父级同样只在 matches.length > 0 时挂载）。
 * - 只展示标题、篇数、行内 `YYYY 年` 与日记标题 / 「无标题」；
 *   没有图标、红点、连续天数或目标提示。
 * - 全部匹配都列出、不截断，顺序由 matches 决定；很多匹配时行列表在
 *   `ON_THIS_DAY_LIST_MAX_HEIGHT` 内自身滚动（ScrollView + nestedScrollEnabled），
 *   不会把首页列表挤没，所有行仍可滚动到达。
 * - 颜色 / 字号 / 行高 / 间距 / 圆角 / 阴影全部取自 src/theme 共享 token。
 * - 与 Home 其余文字一致：字体未就绪或加载失败时用系统字体，就绪后就地切回自定义字体。
 *
 * 稳定 testID：
 * - `on-this-day-section` 区块容器
 * - `on-this-day-heading` 「那年今日」
 * - `on-this-day-count` `N 篇`
 * - `on-this-day-list` 匹配行 ScrollView（maxHeight 封顶，可滚动）
 * - `on-this-day-row-<id>` 可点的行
 * - `on-this-day-year-<id>` `YYYY 年`
 * - `on-this-day-entry-title-<id>` 标题 / 「无标题」
 */
export const OnThisDaySection: React.FC<OnThisDaySectionProps> = ({ matches, onPress }) => {
  const styles = useStyles();
  const { fontsLoaded, fontsFailed } = useAppStartup();
  const customFontsReady = fontsLoaded && !fontsFailed;

  if (matches.length === 0) return null;

  return (
    <View style={styles.container} testID="on-this-day-section">
      <View style={styles.header}>
        <Text
          style={[styles.heading, customFontsReady && typography.title]}
          testID="on-this-day-heading"
        >
          {ON_THIS_DAY_TITLE}
        </Text>
        <Text
          style={[styles.count, customFontsReady && typography.body]}
          testID="on-this-day-count"
        >
          {getOnThisDayCountLabel(matches.length)}
        </Text>
      </View>

      <ScrollView style={styles.rowsScroll} nestedScrollEnabled testID="on-this-day-list">
        {matches.map((match, index) => (
          <TouchableOpacity
            key={match.id}
            style={[styles.row, index > 0 && styles.rowDivider]}
            onPress={() => onPress(match.id)}
            activeOpacity={0.7}
            testID={`on-this-day-row-${match.id}`}
          >
            <Text
              style={[styles.year, customFontsReady && typography.body]}
              testID={`on-this-day-year-${match.id}`}
            >
              {getOnThisDayYearLabel(match.year)}
            </Text>
            <Text
              style={[styles.entryTitle, customFontsReady && typography.title]}
              numberOfLines={1}
              testID={`on-this-day-entry-title-${match.id}`}
            >
              {getOnThisDayTitle(match.title)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
};

const useStyles = createThemedStyles(({ colors, shadows }) => ({
  container: {
    backgroundColor: colors.surface,
    borderRadius: radius[16],
    padding: spacing[16],
    marginHorizontal: spacing[16],
    marginTop: spacing[8],
    marginBottom: spacing[4],
    borderWidth: 1,
    borderColor: alpha(colors.borderWarm, 0.4),
    ...shadows.cardSubtle,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing[2],
  },
  heading: {
    fontSize: fontSizes[16],
    lineHeight: lineHeights[22],
    fontWeight: '600',
    color: colors.text,
    letterSpacing: 1,
  },
  count: {
    fontSize: fontSizes[12],
    lineHeight: lineHeights[20],
    color: colors.textSecondary,
  },
  rowsScroll: {
    flexGrow: 0,
    maxHeight: ON_THIS_DAY_LIST_MAX_HEIGHT,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing[10],
    gap: spacing[12],
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: alpha(colors.borderWarm, 0.25),
  },
  year: {
    fontSize: fontSizes[13],
    lineHeight: lineHeights[20],
    color: colors.textSecondary,
    letterSpacing: 1,
    minWidth: 62,
  },
  entryTitle: {
    flex: 1,
    fontSize: fontSizes[15],
    lineHeight: lineHeights[22],
    color: colors.text,
  },
}));

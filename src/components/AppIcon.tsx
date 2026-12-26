import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import { fontSizes, radius, spacing } from '../theme';
import { useTheme } from '../theme/ThemeContext';

/**
 * E06.2 — 共享的自绘图标原语。
 *
 * 首页头部的布局切换 / 回顾岛 / 设置三个入口都用这里的一套 View 图标，
 * 不再依赖字体里的字符。四个图标都在同一块正方形画布上用绝对坐标绘制：
 * 墨迹外接框精确铺满 `size × size`，因此视觉大小一致，`size` 改变时内层
 * 几何也整体等比缩放。
 */

/** 默认画布边长：沿用原字符图标的 20px 视觉大小。 */
export const APP_ICON_SIZE = fontSizes[20];

export type AppIconName = 'grid' | 'layers' | 'compass' | 'settings';

export interface AppIconProps {
  /** `grid` / `layers` 是布局切换的两种状态语义，其余对应回顾岛与设置。 */
  name: AppIconName;
  /** 正方形画布边长，默认 `APP_ICON_SIZE`（20）。 */
  size?: number;
  /** 图标颜色，默认主题的 `colors.textSecondary`（与原字符图标同色）。 */
  color?: string;
  /** 测试用 id；默认 `app-icon-${name}`。 */
  testID?: string;
}

/**
 * 一枚图标的几何描述。坐标是默认画布（20）的设计单位，由 AppIcon 按
 * `size / APP_ICON_SIZE` 等比换算成像素。所有形状都绝对定位直接挂在画布下，
 * 每枚图标的墨迹外接框统一铺满 `0..APP_ICON_SIZE` × `0..APP_ICON_SIZE`。
 */
type IconShape = {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
  /** 仅描边圆环使用；不填表示实心填充。 */
  borderWidth?: number;
};

// 内层几何同样取自 E06.1 的间距 / 圆角刻度；各分量按 20 设计单位铺满画布。
const TILE_GAP = spacing[4];
const SHAPE_RADIUS = radius[2];

const buildGridShapes = (): IconShape[] => {
  const tile = (APP_ICON_SIZE - TILE_GAP) / 2;
  const shapes: IconShape[] = [];
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      shapes.push({
        left: col * (tile + TILE_GAP),
        top: row * (tile + TILE_GAP),
        width: tile,
        height: tile,
        radius: SHAPE_RADIUS,
      });
    }
  }
  return shapes;
};

const LAYER_BAR_RATIOS = [0.6, 0.8, 1] as const;
const LAYER_BAR_HEIGHT = spacing[4];
/** 三条横条 + 两条间隙正好占满画布高度。 */
const LAYER_BAR_GAP = (APP_ICON_SIZE - LAYER_BAR_HEIGHT * 3) / 2;

const buildLayersShapes = (): IconShape[] =>
  LAYER_BAR_RATIOS.map((ratio, index) => {
    const width = APP_ICON_SIZE * ratio;
    return {
      left: (APP_ICON_SIZE - width) / 2,
      top: index * (LAYER_BAR_HEIGHT + LAYER_BAR_GAP),
      width,
      height: LAYER_BAR_HEIGHT,
      radius: SHAPE_RADIUS,
    };
  });

const COMPASS_DOT = spacing[4];
const COMPASS_RING_BORDER = spacing[2];

const buildCompassShapes = (): IconShape[] => [
  {
    left: 0,
    top: 0,
    width: APP_ICON_SIZE,
    height: APP_ICON_SIZE,
    radius: APP_ICON_SIZE / 2,
    borderWidth: COMPASS_RING_BORDER,
  },
  {
    left: (APP_ICON_SIZE - COMPASS_DOT) / 2,
    top: (APP_ICON_SIZE - COMPASS_DOT) / 2,
    width: COMPASS_DOT,
    height: COMPASS_DOT,
    radius: COMPASS_DOT / 2,
  },
];

const SLIDER_KNOB_RATIOS = [0.45, 0.1, 0.5] as const;
const SLIDER_KNOB_SIZE = spacing[6];
const SLIDER_TRACK_HEIGHT = spacing[2];
const SLIDER_GAP = spacing[1];
/** 三行滑块 + 两行间隙正好占满画布高度。 */
const SLIDER_ROW_GAP = (APP_ICON_SIZE - SLIDER_KNOB_SIZE * 3) / 2;

const buildSettingsShapes = (): IconShape[] => {
  const shapes: IconShape[] = [];
  SLIDER_KNOB_RATIOS.forEach((ratio, index) => {
    const rowTop = index * (SLIDER_KNOB_SIZE + SLIDER_ROW_GAP);
    const leftTrackWidth = APP_ICON_SIZE * ratio;
    const knobLeft = leftTrackWidth + SLIDER_GAP;
    const rightTrackLeft = knobLeft + SLIDER_KNOB_SIZE + SLIDER_GAP;
    const trackTop = rowTop + (SLIDER_KNOB_SIZE - SLIDER_TRACK_HEIGHT) / 2;
    const trackRadius = SLIDER_TRACK_HEIGHT / 2;

    shapes.push(
      {
        left: 0,
        top: trackTop,
        width: leftTrackWidth,
        height: SLIDER_TRACK_HEIGHT,
        radius: trackRadius,
      },
      {
        left: knobLeft,
        top: rowTop,
        width: SLIDER_KNOB_SIZE,
        height: SLIDER_KNOB_SIZE,
        radius: SLIDER_KNOB_SIZE / 2,
      },
      {
        left: rightTrackLeft,
        top: trackTop,
        width: APP_ICON_SIZE - rightTrackLeft,
        height: SLIDER_TRACK_HEIGHT,
        radius: trackRadius,
      },
    );
  });
  return shapes;
};

const ICON_SHAPES: Record<AppIconName, readonly IconShape[]> = {
  grid: buildGridShapes(),
  layers: buildLayersShapes(),
  compass: buildCompassShapes(),
  settings: buildSettingsShapes(),
};

/** 内部 20 单位设计栅格到实际像素的缩放比例。 */
const unitOf = (size: number): number => size / APP_ICON_SIZE;

export const AppIcon: React.FC<AppIconProps> = ({
  name,
  size = APP_ICON_SIZE,
  color: overrideColor,
  testID,
}) => {
  const { colors } = useTheme();
  const color = overrideColor ?? colors.textSecondary;
  const unit = unitOf(size);
  return (
    <View
      testID={testID ?? `app-icon-${name}`}
      style={[styles.canvas, { width: size, height: size }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {ICON_SHAPES[name].map((shape, index) => {
        const shapeStyle: ViewStyle = {
          position: 'absolute',
          left: shape.left * unit,
          top: shape.top * unit,
          width: shape.width * unit,
          height: shape.height * unit,
          borderRadius: shape.radius * unit,
        };
        if (shape.borderWidth !== undefined) {
          shapeStyle.borderWidth = shape.borderWidth * unit;
          shapeStyle.borderColor = color;
        } else {
          shapeStyle.backgroundColor = color;
        }
        return <View key={`${name}-${index}`} style={shapeStyle} />;
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  canvas: {
    position: 'relative',
  },
});

import { colors } from './index';
import { makeTheme, paperTheme } from './ThemeContext';

export const themes = {
  paper: paperTheme,
  midnight: makeTheme(
    {
      ...colors,
      background: '#131c27',
      surface: '#1e2b3a',
      primary: '#a4c6ea',
      onPrimary: '#142536',
      shadow: colors.black,
      text: '#e6edf5',
      textSecondary: '#b4c3d2',
      textTertiary: '#98adbf',
      border: '#35475a',
      textWarm: '#bccbd9',
      textWarmDark: '#d7e2eb',
      textMuted: '#9caec0',
      textDisabled: '#879aad',
      paper: '#1a2532',
      surfaceAlt: '#29394a',
      surfaceMuted: '#263443',
      chipSurface: '#304153',
      skeletonSurface: '#23303e',
      skeletonBar: '#394a5c',
      skeletonBarSoft: '#304051',
      borderWarm: '#4a6074',
      sheet: '#202e3c',
      inkMuted: '#a9bbcb',
      accent: '#bbd9f6',
      danger: '#ffaca5',
      warning: '#f5bf7c',
      errorText: '#ffc7ae',
      errorSurface: '#3b2b2e',
    },
    true,
  ),
} as const;

export type ThemeId = keyof typeof themes;
export const themeOptions = [
  { id: 'paper', label: '暖纸' },
  { id: 'midnight', label: '夜墨' },
] as const;

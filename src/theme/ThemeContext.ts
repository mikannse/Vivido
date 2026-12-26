import { createContext, useContext } from 'react';
import { StyleSheet } from 'react-native';
import { colors, createShadows, shadows } from './index';

export type Palette = typeof colors;
export type Theme = { dark: boolean; colors: Palette; shadows: typeof shadows };
export const paperTheme: Theme = { dark: false, colors, shadows };
export const ThemeContext = createContext<Theme>(paperTheme);
export const useTheme = () => useContext(ThemeContext);

export function makeTheme(palette: Palette, dark = false): Theme {
  return { dark, colors: palette, shadows: createShadows(palette) };
}

// Each screen shares one stylesheet per palette across all mounted list items.
export function createThemedStyles<T extends StyleSheet.NamedStyles<T>>(
  create: (theme: Theme) => T & StyleSheet.NamedStyles<T>,
) {
  const cache = new WeakMap<Theme, T>();
  return function useStyles() {
    const theme = useTheme();
    if (!cache.has(theme)) cache.set(theme, StyleSheet.create(create(theme)));
    return cache.get(theme)!;
  };
}

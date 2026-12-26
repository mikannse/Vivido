import React, { createContext, useContext, useMemo, useEffect } from 'react';
import { Appearance } from 'react-native';
import { usePreference } from '../hooks/usePreference';
import { PREF_KEYS } from '../services/preferences';
import { ThemeContext } from './ThemeContext';
import { themes, type ThemeId } from './palettes';

const SelectionContext = createContext<{ selected: ThemeId; select: (id: ThemeId) => void }>({
  selected: 'paper',
  select: () => {},
});
export const useThemeSelection = () => useContext(SelectionContext);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [saved, select] = usePreference<ThemeId>(PREF_KEYS.theme, 'paper');
  const selected = Object.hasOwn(themes, saved) ? saved : 'paper';
  useEffect(() => {
    Appearance.setColorScheme(themes[selected].dark ? 'dark' : 'light');
  }, [selected]);
  const selection = useMemo(() => ({ selected, select }), [selected, select]);
  return (
    <SelectionContext.Provider value={selection}>
      <ThemeContext.Provider value={themes[selected]}>{children}</ThemeContext.Provider>
    </SelectionContext.Provider>
  );
}

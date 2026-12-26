import React, { act } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { Appearance, StyleSheet, TextInput, TouchableOpacity } from 'react-native';
import { Storage } from 'expo-sqlite/kv-store';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { TextInput as DiaryInput } from '../src/components/FontText';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { themes } from '../src/theme/palettes';
import { PREF_KEYS } from '../src/services/preferences';

jest.mock('expo-sqlite/kv-store', () => ({
  Storage: { getItemSync: jest.fn(), setItemAsync: jest.fn() },
}));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));
jest.mock('../src/services/backup', () => ({}));
jest.mock('../src/services/database', () => ({}));
jest.mock('../src/contexts/FontLibrary', () => ({ useFontLibrary: () => ({ choices: [] }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));

it('switches themes from Settings, updates a mounted input, and restores the choice on launch', async () => {
  let saved: string | null = 'unknown-theme';
  jest.mocked(Storage.getItemSync).mockImplementation(() => saved);
  jest.mocked(Storage.setItemAsync).mockImplementation(async (_key, value) => {
    if (typeof value === 'string') saved = value;
  });
  const appearance = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
  let tree!: ReactTestRenderer;
  const mount = () =>
    act(async () => {
      tree = create(
        <ThemeProvider>
          <SettingsScreen />
          <DiaryInput defaultValue="今夜的日记" />
        </ThemeProvider>,
      );
    });
  const choice = (label: string) =>
    tree.root
      .findAll((node) => node.type === TouchableOpacity)
      .find((node) => node.props.accessibilityLabel === label)!;
  try {
    await mount();
    expect(choice('暖纸').props.accessibilityState.checked).toBe(true);
    const input = tree.root.find((node) => node.type === TextInput);
    await act(async () => choice('夜墨').props.onPress());
    expect(Storage.setItemAsync).toHaveBeenCalledWith(PREF_KEYS.theme, 'midnight');
    expect(choice('夜墨').props.accessibilityState.checked).toBe(true);
    expect(StyleSheet.flatten(choice('夜墨').props.style).borderColor).toBe(
      themes.midnight.colors.primary,
    );
    expect(tree.root.find((node) => node.type === TextInput)).toBe(input);
    expect(input.props.keyboardAppearance).toBe('dark');
    expect(input.props.cursorColor).toBe(themes.midnight.colors.primary);
    expect(appearance).toHaveBeenLastCalledWith('dark');
    act(() => tree.unmount());
    await mount();
    expect(choice('夜墨').props.accessibilityState.checked).toBe(true);
    await act(async () => choice('暖纸').props.onPress());
    expect(saved).toBe('paper');
    expect(tree.root.find((node) => node.type === TextInput).props.keyboardAppearance).toBe(
      'light',
    );
  } finally {
    act(() => tree?.unmount());
    appearance.mockRestore();
  }
});

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
import { loadAsync } from 'expo-font';
import { Storage } from 'expo-sqlite/kv-store';
import { fontFamilies } from '../theme';
import { generateId } from '../utils/uuid';
import { BodyFontContext } from './BodyFontContext';

type ImportedFont = { id: string; name: string; extension: 'ttf' | 'otf' };
type Library = { selected: string; imports: ImportedFont[] };
const presets = [
  { id: fontFamilies.body, name: '霞鹜文楷 Lite' },
  { id: fontFamilies.title, name: '得意黑' },
  { id: 'NotoSerifSC', name: '常规宋体' },
  { id: 'systemSans', name: '常规黑体' },
];
const initial: Library = { selected: fontFamilies.body, imports: [] };
const storageKey = 'pref.font.library';
const directory = () => FS.documentDirectory + 'fonts/';
const pathFor = (font: ImportedFont) => directory() + font.id + '.' + font.extension;

const LibraryContext = createContext({
  choices: presets as { id: string; name: string }[],
  selected: initial.selected,
  busy: false,
  select: async (_id: string) => {},
  importFont: async () => {},
});
export const useFontLibrary = () => useContext(LibraryContext);

export function FontLibraryProvider({ children }: { children: React.ReactNode }) {
  const [library, setLibrary] = useState(initial);
  const [busy, setBusy] = useState(true);
  const locked = useRef(true);
  useEffect(() => {
    let active = true;
    async function restore() {
      const raw = await Storage.getItemAsync(storageKey);
      if (!raw) return;
      const saved: Library = JSON.parse(raw);
      const imports = saved.imports.filter(
        (f) =>
          /^user-[a-f0-9-]{36}$/.test(f.id) &&
          typeof f.name === 'string' &&
          (f.extension === 'ttf' || f.extension === 'otf'),
      );
      const selected = imports.find((f) => f.id === saved.selected);
      let family: string = fontFamilies.body;
      if (selected) {
        try {
          await loadAsync(selected.id, pathFor(selected));
          family = selected.id;
        } catch (error) {
          console.warn('Failed to restore selected font', error);
        }
      } else if (presets.some((f) => f.id === saved.selected)) family = saved.selected;
      if (active) setLibrary({ selected: family, imports });
    }
    restore()
      .catch((error) => console.warn('Failed to read font library', error))
      .finally(() => {
        if (active) {
          locked.current = false;
          setBusy(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await action();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function save(next: Library) {
    await Storage.setItemAsync(storageKey, JSON.stringify(next));
    setLibrary(next);
  }
  const select = (id: string) =>
    run(async () => {
      const font = library.imports.find((f) => f.id === id);
      if (font) await loadAsync(id, pathFor(font));
      await save({ ...library, selected: id });
    });
  const importFont = () =>
    run(async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const extension = asset.name.split('.').pop()?.toLowerCase();
      if (extension !== 'ttf' && extension !== 'otf')
        throw new Error('请选择 TTF 或 OTF 字体文件。');
      const font: ImportedFont = {
        id: 'user-' + generateId(),
        name: asset.name,
        extension,
      };
      await FS.makeDirectoryAsync(directory(), { intermediates: true });
      const path = pathFor(font);
      try {
        await FS.copyAsync({ from: asset.uri, to: path });
        await loadAsync(font.id, path);
        await save({ selected: font.id, imports: [...library.imports, font] });
      } catch (error) {
        await FS.deleteAsync(path, { idempotent: true });
        throw error;
      }
    });
  return (
    <LibraryContext.Provider
      value={{
        choices: [...presets, ...library.imports],
        selected: library.selected,
        busy,
        select,
        importFont,
      }}
    >
      <BodyFontContext.Provider
        value={
          library.selected === 'systemSans'
            ? Platform.OS === 'ios'
              ? 'PingFangSC-Regular'
              : 'sans-serif'
            : library.selected
        }
      >
        {children}
      </BodyFontContext.Provider>
    </LibraryContext.Provider>
  );
}

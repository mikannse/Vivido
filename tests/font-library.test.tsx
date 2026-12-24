import React, { act, useContext } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { getDocumentAsync } from 'expo-document-picker';
import { loadAsync } from 'expo-font';
import { copyAsync, deleteAsync } from 'expo-file-system/legacy';
import { Storage } from 'expo-sqlite/kv-store';
import { FontLibraryProvider, useFontLibrary } from '../src/contexts/FontLibrary';
import { BodyFontContext } from '../src/contexts/BodyFontContext';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-font', () => ({ loadAsync: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///documents/',
  makeDirectoryAsync: jest.fn(),
  copyAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));
jest.mock('expo-sqlite/kv-store', () => ({
  Storage: { getItemAsync: jest.fn(), setItemAsync: jest.fn() },
}));

let controls: ReturnType<typeof useFontLibrary>;
let family: string;
let tree: ReactTestRenderer;
function Probe() {
  controls = useFontLibrary();
  family = useContext(BodyFontContext);
  return null;
}
async function mount() {
  await act(async () => {
    tree = create(
      <FontLibraryProvider>
        <Probe />
      </FontLibraryProvider>,
    );
  });
}
function pick(name: string) {
  jest.mocked(getDocumentAsync).mockResolvedValueOnce({
    canceled: false,
    assets: [{ name, uri: 'file:///cache/font', lastModified: 1 }],
  });
}
beforeEach(() => {
  jest.resetAllMocks();
});
afterEach(() => act(() => tree.unmount()));

it('copies a font to permanent storage, restores it on restart and switches back to a preset', async () => {
  await mount();
  expect(controls.choices).toHaveLength(4);
  pick('My Font.OTF');
  await act(() => controls.importFont());
  const imported = family;
  const path = 'file:///documents/fonts/' + imported + '.otf';
  expect(copyAsync).toHaveBeenCalledWith({ from: 'file:///cache/font', to: path });
  expect(loadAsync).toHaveBeenCalledWith(imported, path);
  expect(controls.choices[4]).toMatchObject({ id: imported, name: 'My Font.OTF' });
  const saved = jest.mocked(Storage.setItemAsync).mock.calls[0][1];
  act(() => tree.unmount());
  jest.mocked(Storage.getItemAsync).mockResolvedValueOnce(String(saved));
  await mount();
  expect(family).toBe(imported);
  await act(() => controls.select('SmileySans'));
  expect(family).toBe('SmileySans');
});
it('keeps the previous choice on cancellation, unsupported files and registration failure', async () => {
  await mount();
  jest.mocked(getDocumentAsync).mockResolvedValueOnce({ canceled: true, assets: null });
  await act(() => controls.importFont());
  pick('notes.txt');
  await act(async () => {
    await expect(controls.importFont()).rejects.toThrow('TTF');
  });
  expect(copyAsync).not.toHaveBeenCalled();
  pick('broken.ttf');
  jest.mocked(loadAsync).mockRejectedValueOnce(new Error('invalid font'));
  await act(async () => {
    await expect(controls.importFont()).rejects.toThrow('invalid font');
  });
  expect(deleteAsync).toHaveBeenCalled();
  expect(Storage.setItemAsync).not.toHaveBeenCalled();
  expect(family).toBe('LXGWWenKaiLite');
});

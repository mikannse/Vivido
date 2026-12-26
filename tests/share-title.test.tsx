import { act } from 'react';
import { Switch, StyleSheet, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import type { MediaItem } from '../src/types';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { SharePreviewScreen } from '../src/screens/SharePreviewScreen';
import { getDiaryById } from '../src/services/database';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({}),
  useRoute: () => ({ params: { diaryId: 'diary' } }),
}));
jest.mock('../src/services/database', () => ({ getDiaryById: jest.fn() }));
jest.mock('../src/services/share', () => ({ cleanupStaleShareImages: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));

let tree: ReactTestRenderer;
async function openPreview(title: string, media: MediaItem[] = []) {
  jest.mocked(getDiaryById).mockResolvedValueOnce({
    id: 'diary',
    title,
    content: '正文',
    createdAt: 1,
    updatedAt: 1,
    tags: [{ id: 'tag', name: '私人标签', color: '#abc', createdAt: 1 }],
    media,
  });
  await act(async () => {
    tree = create(<SharePreviewScreen />);
  });
}
const card = () => tree.root.findByProps({ testID: 'share-image-card' });
afterEach(() => act(() => tree.unmount()));

it('omits diary tags from the entire share preview including the captured card', async () => {
  await openPreview('春分');
  expect(card().findAllByProps({ children: '正文' }).length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({ children: '私人标签' })).toHaveLength(0);
});

it('waits for photos, fits portraits and landscapes, and keeps omission notices outside the export', async () => {
  await openPreview('相册', [
    { id: 'a', type: 'image', uri: 'portrait', position: 1 },
    { id: 'b', type: 'image', uri: 'wide', position: 0 },
    { id: 'c', type: 'image', uri: 'broken' },
    { id: 'd', type: 'audio', uri: 'voice' },
  ]);
  const buttons = () => tree.root.findAll((node) => node.type === TouchableOpacity).slice(-2);
  const photos = () => card().findAll((node) => node.type === Image);
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  expect(photos().map((photo) => photo.props.source.uri)).toEqual(['wide', 'portrait', 'broken']);
  act(() => {
    photos()[0].props.onLoad({ source: { width: 800, height: 400 } });
    photos()[1].props.onLoad({ source: { width: 400, height: 800 } });
  });
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  act(() => photos()[2].props.onError());
  expect(buttons().every((button) => !button.props.disabled)).toBe(true);
  expect(photos().map((photo) => StyleSheet.flatten(photo.props.style).aspectRatio)).toEqual([
    2, 0.75,
  ]);
  expect(photos().every((photo) => photo.props.contentFit === 'contain')).toBe(true);
  const warning = '有图片加载失败，已从长图中省略 · 语音无法加入长图';
  expect(tree.root.findAllByProps({ children: warning }).length).toBeGreaterThan(0);
  expect(card().findAllByProps({ children: warning })).toHaveLength(0);
});

it('includes a title by default and lets the user remove and restore it in the captured card', async () => {
  await openPreview('春分');
  const toggle = () => tree.root.find((node) => node.type === Switch);
  expect(card().findAllByProps({ children: '春分' }).length).toBeGreaterThan(0);
  expect(card().findAll((node) => node.type === Switch)).toHaveLength(0);
  act(() => toggle().props.onValueChange(false));
  expect(card().findAllByProps({ children: '春分' })).toHaveLength(0);
  expect(card().findAllByProps({ children: '正文' }).length).toBeGreaterThan(0);
  act(() => toggle().props.onValueChange(true));
  expect(card().findAllByProps({ children: '春分' }).length).toBeGreaterThan(0);
});

it.each(['', '　 \n '])('omits the title and switch for a blank title %j', async (title) => {
  await openPreview(title);
  expect(tree.root.findAll((node) => node.type === Switch)).toHaveLength(0);
  expect(card().findAllByProps({ children: '无标题' })).toHaveLength(0);
  expect(card().findAllByProps({ children: title })).toHaveLength(0);
});

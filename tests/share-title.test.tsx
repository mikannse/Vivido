import { act } from 'react';
import { ScrollView, Switch, StyleSheet, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import type { MediaItem } from '../src/types';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { SharePreviewScreen } from '../src/screens/SharePreviewScreen';
import { getDiaryById } from '../src/services/database';
import {
  captureShareImage,
  saveImageToLibrary,
  cleanupShareImage,
  shareImage,
} from '../src/services/share';
import { StyledDialog } from '../src/components/StyledDialog';
import { SharePaper } from '../src/components/SharePaper';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({}),
  usePreventRemove: jest.fn(),
  useRoute: () => ({ params: { diaryId: 'diary' } }),
}));
jest.mock('../src/services/database', () => ({ getDiaryById: jest.fn() }));
jest.mock('../src/services/share', () => ({
  cleanupStaleShareImages: jest.fn(),
  relocateViewShotFile: jest.fn(async (uri) => uri),
  captureShareImage: jest.fn(async (card) => 'file://' + card.props.testID),
  saveImageToLibrary: jest.fn(async () => ({ status: 'saved' })),
  shareImage: jest.fn(async () => true),
  cleanupShareImage: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));

let tree: ReactTestRenderer;
async function openPreview(title: string, media: MediaItem[] = [], lines = ['正文']) {
  jest.clearAllMocks();
  jest.mocked(getDiaryById).mockResolvedValueOnce({
    id: 'diary',
    title,
    content: lines.join(''),
    createdAt: 1,
    updatedAt: 1,
    tags: [{ id: 'tag', name: '私人标签', color: '#abc', createdAt: 1 }],
    media,
  });
  await act(async () => {
    tree = create(<SharePreviewScreen />);
  });
  act(() => {
    if (title.trim())
      tree.root.findByProps({ testID: 'measure-title' }).props.onTextLayout({
        nativeEvent: { lines: [{ text: title.trim() }] },
      });
    tree.root.findByProps({ testID: 'measure-body' }).props.onTextLayout({
      nativeEvent: { lines: lines.map((text) => ({ text })) },
    });
  });
}
const card = () => tree.root.findByProps({ testID: 'share-image-card' });
afterEach(() => act(() => tree.unmount()));

it('omits diary tags from the entire share preview including the captured card', async () => {
  await openPreview('春分');
  expect(card().findAllByProps({ children: '正文' }).length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({ children: '私人标签' })).toHaveLength(0);
});

it('blocks an incomplete measurement and accepts a complete reflow with blank lines', async () => {
  await openPreview('', [], ['春天\n', '\n', '来了']);
  const measure = (texts: string[]) =>
    act(() => {
      tree.root.findByProps({ testID: 'measure-body' }).props.onTextLayout({
        nativeEvent: { lines: texts.map((text) => ({ text })) },
      });
    });
  measure(['春天']);
  expect(
    tree.root
      .findAll((node) => node.type === TouchableOpacity)
      .slice(-2)
      .every((button) => button.props.disabled),
  ).toBe(true);
  measure(['春天\n', '\n', '来', '了']);
  expect(
    tree.root
      .find((node) => node.type === SharePaper)
      .props.page.rows.map((row: { text: string }) => row.text),
  ).toEqual(['春天', '', '来', '了']);
  await press('分享');
  expect(shareImage).toHaveBeenCalledTimes(1);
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
    photos()[0].props.onDisplay();
    photos()[1].props.onDisplay();
  });
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  act(() => photos()[2].props.onError());
  expect(buttons().every((button) => !button.props.disabled)).toBe(true);
  expect(photos().map((photo) => StyleSheet.flatten(photo.props.style).aspectRatio)).toEqual([
    2, 0.75,
  ]);
  expect(photos().every((photo) => photo.props.contentFit === 'contain')).toBe(true);
  expect(StyleSheet.flatten(photos()[1].parent!.props.style).flexGrow).toBe(1);
  const warning = '有图片加载失败，已从长图中省略 · 语音无法加入长图';
  expect(tree.root.findAllByProps({ children: warning }).length).toBeGreaterThan(0);
  expect(card().findAllByProps({ children: warning })).toHaveLength(0);
});

const press = async (label: string) => {
  const button = tree.root
    .findAll((node) => node.type === TouchableOpacity)
    .find((node) => node.findAllByProps({ children: label }).length);
  expect(button?.props.disabled).toBe(false);
  await act(async () => {
    await button!.props.onPress();
  });
};

it('keeps the scrolled page when a late photo changes the layout', async () => {
  await openPreview('', [{ id: 'late', type: 'image', uri: 'late' }], Array(600).fill('行'));
  const papers = () => tree.root.findAll((n) => n.type === SharePaper);
  const offset = papers()[0].props.page.height + 70;
  const scroll = tree.root.find((n) => n.type === ScrollView);
  act(() =>
    scroll.props.onScroll({
      nativeEvent: {
        contentOffset: { y: offset },
        layoutMeasurement: { height: 400 },
      },
    }),
  );
  const photo = card().find((n) => n.type === Image);
  act(() => {
    photo.props.onLoad({ source: { width: 800, height: 400 } });
    photo.props.onDisplay();
  });
  await press('分享当前页');
  expect(shareImage).toHaveBeenCalledWith('file://share-image-card-2');
});

it('shares only the chosen page and saves all measured pages in order with cleanup', async () => {
  await openPreview(
    '',
    [],
    Array.from({ length: 300 }, (_, i) => String(i)),
  );
  await press('下一页');
  await press('分享当前页');
  expect(shareImage).toHaveBeenCalledWith('file://share-image-card-2');
  expect(captureShareImage).toHaveBeenCalledTimes(1);
  await press('保存全部');
  const count = tree.root.findAll((n) => n.type === SharePaper).length;
  expect(count).toBeGreaterThan(1);
  expect(saveImageToLibrary).toHaveBeenCalledTimes(count);
  const uris = Array.from(
    { length: count },
    (_, i) => 'file://share-image-card' + (i ? '-' + (i + 1) : ''),
  );
  expect(jest.mocked(saveImageToLibrary).mock.calls.map(([uri]) => uri)).toEqual(uris);
  expect(jest.mocked(cleanupShareImage).mock.calls.map(([uri]) => uri)).toEqual([uris[1], ...uris]);
  expect(cleanupShareImage).toHaveBeenCalledTimes(count + 1);
});

it('reports which pages could not be saved when permission is denied mid-export', async () => {
  await openPreview('', [], Array(300).fill('行'));
  jest
    .mocked(saveImageToLibrary)
    .mockResolvedValueOnce({ status: 'saved' })
    .mockResolvedValueOnce({ status: 'denied', canAskAgain: false });
  await press('保存全部');
  expect(cleanupShareImage).toHaveBeenCalledTimes(2);
  expect(tree.root.find((n) => n.type === StyledDialog).props.message).toContain('第 2 页');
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

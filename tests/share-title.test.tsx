import { act } from 'react';
import { Switch } from 'react-native';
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
async function openPreview(title: string) {
  jest.mocked(getDiaryById).mockResolvedValueOnce({
    id: 'diary',
    title,
    content: '正文',
    createdAt: 1,
    updatedAt: 1,
    tags: [],
    media: [],
  });
  await act(async () => {
    tree = create(<SharePreviewScreen />);
  });
}
const card = () => tree.root.findByProps({ testID: 'share-image-card' });
afterEach(() => act(() => tree.unmount()));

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

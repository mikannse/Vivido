/**
 * E05.2 详情页链路：旧视频无海报首见生成一次并写回；已存海报零生成复用；
 * 生成失败回退但视频仍可打开；删除确认（即使确认框先于海报落盘打开）也要删掉海报。
 */
import { act } from 'react';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { useVideoPlayer } from 'expo-video';
import { captureRef } from 'react-native-view-shot';
import { DetailScreen } from '../src/screens/DetailScreen';
import {
  deleteDiary,
  getAdjacentDiaryIds,
  getDiaryById,
  updateMediaThumbnail,
} from '../src/services/database';
import * as storage from '../src/services/storage';
import { getVideoPosterUri } from '../src/services/storage';
import type { DiaryEntry, MediaItem } from '../src/types';

// ---------- 共享 mock 状态 ----------

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockRouteState: { diaryId: string } = { diaryId: 'diary-video' };
const mockFocusState = { tick: 0, paused: false, pending: [] as (() => void | (() => void))[] };

const mockFiles = new Map<string, string>();
const mockImageState = { autoDisplay: true };
const mockPlayers: MockPlayer[] = [];
const mockSharedRefs: MockSharedRef[] = [];

interface MockSharedRef {
  __sharedRef: string;
  release: jest.Mock;
}
interface MockPlayer {
  source: unknown;
  generateThumbnailsAsync: jest.Mock;
  release: jest.Mock;
}

const makeSharedRef = (): MockSharedRef => ({
  __sharedRef: `shared-${mockSharedRefs.length + 1}`,
  release: jest.fn(),
});

const mockGenerateImpl = jest.fn(async () => {
  const shared = makeSharedRef();
  mockSharedRefs.push(shared);
  return [shared];
});

jest.mock('@react-navigation/native', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  return {
    useNavigation: () => mockNavigation,
    useRoute: () => ({ params: { diaryId: mockRouteState.diaryId } }),
    useFocusEffect: (callback: () => void | (() => void)) => {
      const tick = mockFocusState.tick;
      actualReact.useEffect(() => {
        if (mockFocusState.paused) {
          mockFocusState.pending.push(callback);
          return undefined;
        }
        return callback();
      }, [callback, tick]);
    },
  };
});

jest.mock('react-native-safe-area-context', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockSafeAreaView(props: Record<string, unknown>) {
    return actualReact.createElement(View, props);
  }
  return {
    SafeAreaView: MockSafeAreaView,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('expo-image', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockImage(props: Record<string, unknown>) {
    const { source } = props;
    const isSharedRef =
      Boolean(source) && typeof source === 'object' && !('uri' in (source as object));
    actualReact.useEffect(() => {
      if (isSharedRef && typeof props.onDisplay === 'function' && mockImageState.autoDisplay) {
        (props.onDisplay as () => void)();
      }
    }, [source, props.onDisplay, isSharedRef]);
    // 保留 onDisplay 供测试手动触发（autoDisplay=false 时）。
    return actualReact.createElement(View, props);
  }
  return { Image: MockImage };
});

jest.mock('expo-video', () => ({
  useVideoPlayer: jest.fn(),
}));

jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(),
}));

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(async (uri: string) => ({ exists: mockFiles.has(uri) })),
  copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    if (!mockFiles.has(from)) throw new Error(`missing source: ${from}`);
    mockFiles.set(to, mockFiles.get(from)!);
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    mockFiles.delete(uri);
  }),
  moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    if (!mockFiles.has(from)) throw new Error(`missing source: ${from}`);
    mockFiles.set(to, mockFiles.get(from)!);
    mockFiles.delete(from);
  }),
  makeDirectoryAsync: jest.fn(async () => {}),
  documentDirectory: 'file:///documents/',
}));

jest.mock('../src/components/FullScreenGallery', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockFullScreenGallery(props: { media?: MediaItem[]; visible?: boolean }) {
    const viewProps: Record<string, unknown> = {
      testID: 'mock-fullscreen-gallery',
      galleryMedia: props.media,
      galleryVisible: props.visible,
    };
    return actualReact.createElement(View, viewProps as never);
  }
  return { FullScreenGallery: MockFullScreenGallery };
});

jest.mock('../src/components/DiaryContent', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockDiaryContent({ content }: { content: string }) {
    return actualReact.createElement(Text, null, content);
  }
  return { DiaryContent: MockDiaryContent };
});

jest.mock('../src/components/AudioPlayer', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockAudioPlayer({ uri }: { uri: string }) {
    return actualReact.createElement(Text, { testID: 'mock-audio-player' }, uri);
  }
  return { AudioPlayer: MockAudioPlayer };
});

jest.mock('../src/components/StyledDialog', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View, Text } = jest.requireActual<typeof import('react-native')>('react-native');
  type MockDialogProps = {
    visible?: boolean;
    title?: string;
    message?: string;
    buttons?: { text: string; onPress?: () => void }[];
  };
  function MockStyledDialog({ visible, title, message, buttons }: MockDialogProps) {
    if (!visible) return null;
    const viewProps: Record<string, unknown> = {
      testID: 'mock-dialog',
      dialogTitle: title,
      dialogMessage: message,
      dialogButtons: buttons,
    };
    return actualReact.createElement(
      View,
      viewProps as never,
      actualReact.createElement(Text, null, title),
    );
  }
  return { StyledDialog: MockStyledDialog };
});

jest.mock('../src/services/database', () => ({
  getDiaryById: jest.fn(),
  getAdjacentDiaryIds: jest.fn(),
  deleteDiary: jest.fn(),
  updateMediaThumbnail: jest.fn(),
}));

jest.mock('../src/services/preferences', () => ({
  PREF_KEYS: {
    homeLayout: 'pref.home.layout',
    homeScrollY: 'pref.home.scrollY',
    detailMode: 'pref.detail.mode',
  },
  getPreferenceSync: (_key: string, fallback: string) => fallback,
  setPreference: jest.fn(),
}));

const mockedUseVideoPlayer = jest.mocked(useVideoPlayer);
const mockedCaptureRef = jest.mocked(captureRef);
const mockedGetDiaryById = jest.mocked(getDiaryById);
const mockedGetAdjacentDiaryIds = jest.mocked(getAdjacentDiaryIds);
const mockedDeleteDiary = jest.mocked(deleteDiary);
const mockedUpdateMediaThumbnail = jest.mocked(updateMediaThumbnail);

// ---------- 辅助 ----------

const flushTicks = async (turns = 12): Promise<void> => {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
};

const settle = async (rounds = 10): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await flushTicks(12);
    });
  }
};

let renderer: ReactTestRenderer | null = null;

const mountDetail = async (): Promise<ReactTestRenderer> => {
  let created!: ReactTestRenderer;
  await act(async () => {
    created = create(<DetailScreen />);
    await flushTicks(12);
  });
  renderer = created;
  await settle(12);
  return created;
};

const unmountDetail = async (): Promise<void> => {
  if (!renderer) return;
  const current = renderer;
  renderer = null;
  await act(async () => {
    current.unmount();
    await flushTicks(8);
  });
  await settle(2);
};

const byTestId = (r: ReactTestRenderer, testID: string): ReactTestInstance[] =>
  r.root.findAll((node) => node.props?.testID === testID);

const text = (r: ReactTestRenderer): string => JSON.stringify(r.toJSON());

const pressable = (r: ReactTestRenderer, testID: string): ReactTestInstance => {
  const matches = r.root.findAll(
    (node) => node.props?.testID === testID && typeof node.props?.onPress === 'function',
  );
  const composite = matches.find((node) => typeof node.type !== 'string');
  if (!composite) throw new Error(`No pressable node with testID "${testID}"`);
  return composite;
};

const press = async (r: ReactTestRenderer, testID: string): Promise<void> => {
  const node = pressable(r, testID);
  await act(async () => {
    void node.props.onPress();
    await flushTicks(20);
  });
  await settle(2);
};

const pressDialogButton = async (
  r: ReactTestRenderer,
  title: string,
  index: number,
): Promise<void> => {
  const dialog = byTestId(r, 'mock-dialog').find((n) => n.props?.dialogTitle === title);
  if (!dialog) throw new Error(`No dialog titled "${title}"`);
  const buttons = dialog.props.dialogButtons as { onPress?: () => void }[];
  await act(async () => {
    void buttons[index].onPress?.();
    await flushTicks(20);
  });
  await settle(4);
};

const makeMedia = (): MediaItem => ({
  id: 'video-1',
  type: 'video',
  uri: 'file:///documents/media/clip-1.mp4',
  position: 0,
});

const makeDiary = (overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: 'diary-video',
  title: '有视频的日记',
  content: '正文内容',
  media: [makeMedia()],
  tags: [],
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_000_000,
  ...overrides,
});

const totalGenerateCalls = (): number =>
  mockPlayers.reduce((sum, player) => sum + player.generateThumbnailsAsync.mock.calls.length, 0);

const galleryProps = (r: ReactTestRenderer): { media: MediaItem[]; visible: boolean } => {
  const node = byTestId(r, 'mock-fullscreen-gallery')[0];
  return {
    media: node.props.galleryMedia as MediaItem[],
    visible: node.props.galleryVisible as boolean,
  };
};

let consoleErrorSpy: jest.SpyInstance;
let consoleWarnSpy: jest.SpyInstance;
let deleteDiaryMediaSpy: jest.SpiedFunction<typeof storage.deleteDiaryMedia>;

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockImageState.autoDisplay = true;
  mockPlayers.length = 0;
  mockSharedRefs.length = 0;
  mockRouteState.diaryId = 'diary-video';
  mockFocusState.tick = 0;
  mockFocusState.paused = false;
  mockFocusState.pending = [];
  renderer = null;

  mockGenerateImpl.mockImplementation(async () => {
    const shared = makeSharedRef();
    mockSharedRefs.push(shared);
    return [shared];
  });

  mockedUseVideoPlayer.mockImplementation((source: unknown) => {
    const player: MockPlayer = {
      source,
      generateThumbnailsAsync: jest.fn(() => mockGenerateImpl()),
      release: jest.fn(),
    };
    mockPlayers.push(player);
    return player as never;
  });

  mockedCaptureRef.mockImplementation(async () => {
    const uri = `file:///tmp/detail-capture-${mockSharedRefs.length + 1}.jpg`;
    mockFiles.set(uri, 'jpeg-bytes');
    return uri;
  });

  mockedGetDiaryById.mockReset();
  mockedGetAdjacentDiaryIds.mockReset();
  mockedDeleteDiary.mockReset();
  mockedUpdateMediaThumbnail.mockReset();
  mockedGetAdjacentDiaryIds.mockResolvedValue({ prevId: null, nextId: null });
  mockedDeleteDiary.mockResolvedValue();
  mockedUpdateMediaThumbnail.mockResolvedValue(true);

  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  deleteDiaryMediaSpy = jest.spyOn(storage, 'deleteDiaryMedia');
});

afterEach(async () => {
  await unmountDetail();
  deleteDiaryMediaSpy.mockRestore();
  consoleErrorSpy.mockRestore();
  consoleWarnSpy.mockRestore();
});

// ---------- 用例 ----------

describe('E05-REQ-07 / E05-REQ-10 详情首见补全与删除清理', () => {
  it('旧视频缺 thumbnail：首见生成一次并写回 → 显示持久化海报 → 删除日记一并删掉视频与海报文件', async () => {
    const diary = makeDiary();
    mockFiles.set(diary.media[0].uri, 'video-bytes');
    mockedGetDiaryById.mockResolvedValue(diary);

    const r = await mountDetail();
    const posterUri = getVideoPosterUri('video-1');

    expect(totalGenerateCalls()).toBe(1);
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(mockedUpdateMediaThumbnail).toHaveBeenCalledWith('video-1', posterUri);

    // 显示的是持久化文件 URI；详情里的 diary 状态也带上了新 thumbnail（FullScreenGallery 收到）。
    const images = byTestId(r, 'video-poster-image');
    expect(images.length).toBeGreaterThan(0);
    expect(images[0].props.source).toEqual({ uri: posterUri });
    expect(galleryProps(r).media[0].thumbnail).toBe(posterUri);

    // 删除确认：deleteDiaryMedia 真实执行，视频与海报文件都消失。
    await press(r, 'detail-delete');
    expect(byTestId(r, 'mock-dialog').some((n) => n.props?.dialogTitle === '确认删除')).toBe(true);
    await pressDialogButton(r, '确认删除', 1);

    expect(mockedDeleteDiary).toHaveBeenCalledWith('diary-video');
    expect(deleteDiaryMediaSpy).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: 'video-1', thumbnail: posterUri })]),
    );
    expect(mockFiles.has(diary.media[0].uri)).toBe(false);
    expect(mockFiles.has(posterUri)).toBe(false);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('删除确认框先于海报落盘打开：海报落盘后 pending 快照同步，确认删除仍带上 thumbnail（E05-REQ-10 边界）', async () => {
    mockImageState.autoDisplay = false; // 生成停在 onDisplay 之前
    const diary = makeDiary();
    mockFiles.set(diary.media[0].uri, 'video-bytes');
    mockedGetDiaryById.mockResolvedValue(diary);

    const r = await mountDetail();
    expect(totalGenerateCalls()).toBe(1);
    const posterUri = getVideoPosterUri('video-1');
    expect(mockFiles.has(posterUri)).toBe(false);

    // 先打开删除确认框（此时 diary 还没有 thumbnail）。
    await press(r, 'detail-delete');
    expect(byTestId(r, 'mock-dialog').some((n) => n.props?.dialogTitle === '确认删除')).toBe(true);

    // 再让生成继续：手动触发 expo-image 的 onDisplay → 截图 → 落盘 → setDiary。
    const generatedImage = r.root
      .findAll(
        (node) =>
          node.props?.testID === 'video-poster-generated-image' &&
          typeof node.props?.onDisplay === 'function',
      )
      .find((node) => typeof node.type !== 'string');
    if (!generatedImage) throw new Error('generated poster image not found');
    await act(async () => {
      (generatedImage.props.onDisplay as () => void)();
      await flushTicks(20);
    });
    await settle(12);

    expect(mockFiles.has(posterUri)).toBe(true);
    expect(galleryProps(r).media[0].thumbnail).toBe(posterUri);

    // 确认删除：即使用户在生成前就打开了确认框，也要删掉刚落盘的海报。
    await pressDialogButton(r, '确认删除', 1);

    expect(mockedDeleteDiary).toHaveBeenCalledWith('diary-video');
    expect(deleteDiaryMediaSpy).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: 'video-1', thumbnail: posterUri })]),
    );
    expect(mockFiles.has(diary.media[0].uri)).toBe(false);
    expect(mockFiles.has(posterUri)).toBe(false);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });
});

describe('E05-REQ-08 详情复用已存海报', () => {
  it('diary.media.thumbnail 已有值：不建 player、不 generate、不截图，直接显示该 URI', async () => {
    const stored = 'file:///documents/media/video-poster-video-1.jpg';
    mockFiles.set(stored, 'stored-jpeg');
    const media = { ...makeMedia(), thumbnail: stored };
    mockedGetDiaryById.mockResolvedValue(makeDiary({ media: [media] }));

    const r = await mountDetail();

    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(totalGenerateCalls()).toBe(0);
    expect(mockedCaptureRef).not.toHaveBeenCalled();
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
    expect(byTestId(r, 'video-poster-image')[0].props.source).toEqual({ uri: stored });
    expect(byTestId(r, 'video-poster-fallback')).toHaveLength(0);
  });
});

describe('E05-REQ-09 详情生成失败回退但不阻断打开', () => {
  it('生成失败：显示「视频 / 点击播放」fallback，但仍可点开 FullScreenGallery 播视频', async () => {
    mockGenerateImpl.mockImplementation(async () => {
      throw new Error('decode failed');
    });
    const diary = makeDiary();
    mockFiles.set(diary.media[0].uri, 'video-bytes');
    mockedGetDiaryById.mockResolvedValue(diary);

    const r = await mountDetail();

    const posterUri = getVideoPosterUri('video-1');
    expect(totalGenerateCalls()).toBe(1);
    expect(mockedCaptureRef).not.toHaveBeenCalled();
    expect(mockFiles.has(posterUri)).toBe(false);
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
    expect(byTestId(r, 'video-poster-fallback').length).toBeGreaterThan(0);
    expect(text(r)).toContain('点击播放');
    expect(byTestId(r, 'video-poster-image')).toHaveLength(0);
    expect(galleryProps(r).visible).toBe(false);

    // 视频仍可打开（进入全屏画廊，媒体仍在）。
    await press(r, 'detail-media-video-1');
    expect(galleryProps(r).visible).toBe(true);
    expect(galleryProps(r).media.map((item) => item.id)).toEqual(['video-1']);
  });
});

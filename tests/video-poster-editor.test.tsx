/**
 * E05.2 编辑器选片即存链路：新选视频立刻生成海报（离屏宿主）、更新 media.thumbnail；
 * 快速保存/存草稿退出会等待海报落盘；移除新视频/放弃/丢弃草稿删临时海报；
 * 已保存原视频的海报不在未保存编辑里被删，编辑移除后随 deleteDiaryMedia 清理。
 *
 * 渲染真实 EditorScreen（含真实 VideoPoster 生成器 + 真实 storage/videoPoster）；
 * mock 原生模块、数据库与导航；MediaPicker 用轻量替身暴露移除按钮与最新 media。
 */
import { act } from 'react';
import { AppState, Keyboard } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer } from 'expo-video';
import { captureRef } from 'react-native-view-shot';
import { EditorScreen } from '../src/screens/EditorScreen';
import {
  createDiary,
  deleteDraft,
  getDiaryById,
  getDraft,
  saveDraft,
  updateDiary,
  updateMediaThumbnail,
} from '../src/services/database';
import { getVideoPosterUri } from '../src/services/storage';
import type { Draft } from '../src/services/database';
import type { DiaryEntry, MediaItem } from '../src/types';

// ---------- 共享 mock 状态 ----------

const mockNavigation = {
  addListener: jest.fn(),
  dispatch: jest.fn(),
  goBack: jest.fn(),
  navigate: jest.fn(),
};
let mockRouteParams: { diaryId?: string } = {};
const mockBeforeRemoveListeners: ((event: LeaveEvent) => void)[] = [];
const mockAppStateListeners: ((state: string) => void)[] = [];
const mockKeyboardListeners: Record<string, ((event?: unknown) => void)[]> = {};

interface LeaveEvent {
  preventDefault: jest.Mock;
  data: { action: { type: string } };
}

const mockFiles = new Map<string, string>();
const mockImageState = { autoDisplay: true };
const mockMediaPickerState: { latestMedia: MediaItem[] } = { latestMedia: [] };
const mockDbState: { diary: DiaryEntry | null; draft: Draft | null } = {
  diary: null,
  draft: null,
};
const mockPlayers: MockPlayer[] = [];
const mockSharedRefs: MockSharedRef[] = [];
const mockCaptureTargets: unknown[] = [];
let mockGenerateImpl: () => Promise<unknown[]>;
let mockCaptureSeq = 0;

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

const installDefaultGenerate = (): void => {
  mockGenerateImpl = async () => {
    const shared = makeSharedRef();
    mockSharedRefs.push(shared);
    return [shared];
  };
};

// ---------- 模块 mock ----------

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('react-native-safe-area-context', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaView: (props: Record<string, unknown>) => actualReact.createElement(View, props),
  };
});

jest.mock('../src/components/DatePickerModal', () => ({ DatePickerModal: () => null }));
jest.mock('../src/components/TagEditor', () => ({ TagEditor: () => null }));
jest.mock('../src/components/AudioRecorder', () => ({ AudioRecorder: () => null }));

jest.mock('../src/components/MediaPicker', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View, TouchableOpacity, Text } =
    jest.requireActual<typeof import('react-native')>('react-native');
  function MockMediaPicker(props: {
    media: MediaItem[];
    onMediaChange: (media: MediaItem[]) => void;
  }) {
    mockMediaPickerState.latestMedia = props.media;
    return actualReact.createElement(
      View,
      { testID: 'mock-media-picker' },
      props.media.map((item) =>
        actualReact.createElement(
          TouchableOpacity,
          {
            key: item.id,
            testID: `mock-remove-${item.id}`,
            onPress: () => props.onMediaChange(props.media.filter((m) => m.id !== item.id)),
          },
          actualReact.createElement(Text, null, 'remove'),
        ),
      ),
    );
  }
  return { MediaPicker: MockMediaPicker };
});

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

jest.mock('expo-video', () => ({
  useVideoPlayer: jest.fn(),
}));

jest.mock('expo-image', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  function MockImage(props: Record<string, unknown>) {
    const { source, onDisplay, ...rest } = props;
    const isSharedRef =
      Boolean(source) && typeof source === 'object' && !('uri' in (source as object));
    actualReact.useEffect(() => {
      if (isSharedRef && typeof onDisplay === 'function' && mockImageState.autoDisplay) {
        (onDisplay as () => void)();
      }
    }, [source, onDisplay, isSharedRef]);
    return actualReact.createElement(View, { ...rest, source } as never);
  }
  return { Image: MockImage };
});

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
  makeDirectoryAsync: jest.fn(async () => {}),
  documentDirectory: 'file:///documents/',
}));

jest.mock('../src/services/database', () => ({
  getDiaryById: jest.fn(),
  createDiary: jest.fn(),
  updateDiary: jest.fn(),
  saveDraft: jest.fn(),
  getDraft: jest.fn(),
  deleteDraft: jest.fn(),
  updateMediaThumbnail: jest.fn(),
}));

const mockedRequestPermissions = jest.mocked(ImagePicker.requestMediaLibraryPermissionsAsync);
const mockedLaunchLibrary = jest.mocked(ImagePicker.launchImageLibraryAsync);
const mockedUseVideoPlayer = jest.mocked(useVideoPlayer);
const mockedCaptureRef = jest.mocked(captureRef);
const mockedGetDiaryById = jest.mocked(getDiaryById);
const mockedCreateDiary = jest.mocked(createDiary);
const mockedUpdateDiary = jest.mocked(updateDiary);
const mockedSaveDraft = jest.mocked(saveDraft);
const mockedGetDraft = jest.mocked(getDraft);
const mockedDeleteDraft = jest.mocked(deleteDraft);
const mockedUpdateMediaThumbnail = jest.mocked(updateMediaThumbnail);

// ---------- 通用辅助 ----------

const flushTicks = async (turns = 12): Promise<void> => {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
};

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
    await flushTicks(12);
  });
};

const settle = async (rounds = 8): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await flushTicks(12);
    });
  }
};

let renderer: ReactTestRenderer | null = null;
const consoleErrors: string[] = [];

const renderEditor = async (params: { diaryId?: string } = {}): Promise<ReactTestRenderer> => {
  mockRouteParams = params;
  let created!: ReactTestRenderer;
  await act(async () => {
    created = create(<EditorScreen />);
    await flushTicks(24);
  });
  renderer = created;
  await settle(6);
  return created;
};

const unmountEditor = async (): Promise<void> => {
  if (!renderer) return;
  const current = renderer;
  renderer = null;
  await act(async () => {
    current.unmount();
    await flushTicks(12);
  });
  await settle(2);
};

const root = (): ReactTestInstance => {
  if (!renderer) throw new Error('editor is not mounted');
  return renderer.root;
};

const nodesWithTestId = (testID: string): ReactTestInstance[] =>
  root().findAll((node) => node.props?.testID === testID);

const hasTestId = (testID: string): boolean => nodesWithTestId(testID).length > 0;

const pressable = (testID: string): ReactTestInstance => {
  const matches = root().findAll(
    (node) => node.props?.testID === testID && typeof node.props?.onPress === 'function',
  );
  const composite = matches.find((node) => typeof node.type !== 'string');
  if (!composite) throw new Error(`No pressable node with testID "${testID}"`);
  return composite;
};

const press = async (testID: string): Promise<void> => {
  const node = pressable(testID);
  await act(async () => {
    void node.props.onPress();
    await flushTicks(20);
  });
};

const requestLeave = async (): Promise<LeaveEvent> => {
  const event: LeaveEvent = { preventDefault: jest.fn(), data: { action: { type: 'GO_BACK' } } };
  await act(async () => {
    for (const listener of [...mockBeforeRemoveListeners]) listener(event);
    await flushTicks(16);
  });
  await settle(2);
  return event;
};

const totalGenerateCalls = (): number =>
  mockPlayers.reduce((sum, player) => sum + player.generateThumbnailsAsync.mock.calls.length, 0);

const makeDiary = (overrides: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: 'diary-1',
  title: '旧日记标题',
  content: '旧日记正文',
  media: [],
  tags: [],
  createdAt: new Date(2026, 0, 1, 10, 0).getTime(),
  updatedAt: new Date(2026, 0, 1, 10, 0).getTime(),
  ...overrides,
});

const addPickerFile = (uri = 'file:///picker/clip.mp4'): void => {
  mockFiles.set(uri, `video-bytes:${uri}`);
};

/** 通过编辑器真实按钮走「添加媒体 → 图片/视频 → 系统选择器」。 */
const pickVideos = async (
  assets: { uri: string; fileName?: string }[] = [{ uri: 'file:///picker/clip.mp4' }],
): Promise<void> => {
  mockedRequestPermissions.mockResolvedValueOnce({ status: 'granted' } as never);
  mockedLaunchLibrary.mockResolvedValueOnce({
    canceled: false,
    assets: assets.map((asset) => ({
      uri: asset.uri,
      type: 'video',
      fileName: asset.fileName ?? 'clip.mp4',
      mimeType: 'video/mp4',
    })),
  } as never);

  await press('editor-add-media');
  await press('media-type-images-videos');
  // openMediaPicker 先关闭弹窗，300ms 后才拉起系统选择器。
  await advance(300);
  await settle(10);
};

let appStateSpy: jest.SpiedFunction<typeof AppState.addEventListener>;
let keyboardSpy: jest.SpiedFunction<typeof Keyboard.addListener>;
let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;
let consoleWarnSpy: jest.SpiedFunction<typeof console.warn>;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 0, 2, 9, 5, 0));
  jest.clearAllMocks();

  mockFiles.clear();
  mockDbState.diary = null;
  mockDbState.draft = null;
  mockMediaPickerState.latestMedia = [];
  mockImageState.autoDisplay = true;
  mockPlayers.length = 0;
  mockSharedRefs.length = 0;
  mockCaptureTargets.length = 0;
  mockCaptureSeq = 0;
  installDefaultGenerate();
  mockRouteParams = {};
  mockBeforeRemoveListeners.length = 0;
  mockAppStateListeners.length = 0;
  for (const key of Object.keys(mockKeyboardListeners)) delete mockKeyboardListeners[key];
  consoleErrors.length = 0;
  renderer = null;

  mockNavigation.addListener.mockImplementation(
    (event: string, handler: (event: LeaveEvent) => void) => {
      if (event === 'beforeRemove') mockBeforeRemoveListeners.push(handler);
      return () => {
        const index = mockBeforeRemoveListeners.indexOf(handler);
        if (index >= 0) mockBeforeRemoveListeners.splice(index, 1);
      };
    },
  );

  mockedGetDraft.mockImplementation(async () => mockDbState.draft);
  mockedSaveDraft.mockImplementation(async (draft) => {
    mockDbState.draft = draft;
  });
  mockedDeleteDraft.mockImplementation(async () => {
    mockDbState.draft = null;
  });
  mockedGetDiaryById.mockImplementation(async () => mockDbState.diary);
  mockedCreateDiary.mockResolvedValue(undefined);
  mockedUpdateDiary.mockResolvedValue(undefined);
  mockedUpdateMediaThumbnail.mockResolvedValue(true);
  mockedRequestPermissions.mockResolvedValue({ status: 'granted' } as never);
  mockedLaunchLibrary.mockResolvedValue({ canceled: true, assets: [] } as never);

  mockedUseVideoPlayer.mockImplementation((source: unknown) => {
    const player: MockPlayer = {
      source,
      generateThumbnailsAsync: jest.fn(() => mockGenerateImpl()),
      release: jest.fn(),
    };
    mockPlayers.push(player);
    return player as never;
  });

  mockedCaptureRef.mockImplementation(async (target: unknown) => {
    mockCaptureTargets.push((target as { current?: unknown }).current);
    mockCaptureSeq += 1;
    const uri = `file:///tmp/video-poster-capture-${mockCaptureSeq}.jpg`;
    mockFiles.set(uri, 'jpeg-bytes');
    return uri;
  });

  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    handler: (state: string) => void,
  ) => {
    mockAppStateListeners.push(handler);
    return {
      remove: jest.fn(() => {
        const index = mockAppStateListeners.indexOf(handler);
        if (index >= 0) mockAppStateListeners.splice(index, 1);
      }),
    };
  }) as unknown as typeof AppState.addEventListener);

  keyboardSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((
    event: string,
    handler: (event?: unknown) => void,
  ) => {
    const list = (mockKeyboardListeners[event] ||= []);
    list.push(handler);
    return {
      remove: jest.fn(() => {
        const index = list.indexOf(handler);
        if (index >= 0) list.splice(index, 1);
      }),
    };
  }) as unknown as typeof Keyboard.addListener);

  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args.map((arg) => String(arg)).join(' '));
  });
  consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await unmountEditor();
  appStateSpy.mockRestore();
  keyboardSpy.mockRestore();
  consoleErrorSpy.mockRestore();
  consoleWarnSpy.mockRestore();
  jest.useRealTimers();
  const actWarnings = consoleErrors.filter((message) => message.includes('not wrapped in act'));
  expect(actWarnings).toEqual([]);
});

// ---------- 用例 ----------

describe('E05-REQ-06 选片即存：新选视频生成一次海报并写入 media.thumbnail', () => {
  it('选视频 → 生成 1 次 → 落盘 deterministic 文件 → media.thumbnail 更新；保存时随日记持久化', async () => {
    addPickerFile();
    await renderEditor();

    await pickVideos();

    const media = mockMediaPickerState.latestMedia;
    expect(media).toHaveLength(1);
    expect(media[0].type).toBe('video');
    const posterUri = getVideoPosterUri(media[0].id);
    expect(media[0].thumbnail).toBe(posterUri);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(totalGenerateCalls()).toBe(1);
    expect(mockedCaptureRef).toHaveBeenCalledTimes(1);
    // 未保存的新媒体在 media 表中还没有行：Editor 不写 DB，只更新本地状态。
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
    // 海报补全后离屏宿主卸载，不在编辑界面留下可见节点。
    expect(hasTestId('video-poster-host')).toBe(false);

    // 保存：createDiary 的 media 带上 thumbnail，新视频文件也被复制进 media 目录。
    await press('editor-save-button');
    await settle(6);

    expect(mockedCreateDiary).toHaveBeenCalledTimes(1);
    const entry = mockedCreateDiary.mock.calls[0][0];
    expect(entry.media).toHaveLength(1);
    expect(entry.media[0].id).toBe(media[0].id);
    expect(entry.media[0].thumbnail).toBe(posterUri);
    expect(entry.media[0].uri.startsWith('file:///documents/media/')).toBe(true);
    expect(mockFiles.has(entry.media[0].uri)).toBe(true);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(mockedDeleteDraft).toHaveBeenCalledWith('new');
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    expect(totalGenerateCalls()).toBe(1);
  });

  it('选片海报生成失败：不写 thumbnail，但视频仍可选中并保存（E05-REQ-09 选片路径）', async () => {
    addPickerFile();
    mockGenerateImpl = async () => {
      throw new Error('decode failed');
    };
    await renderEditor();

    await pickVideos();

    const media = mockMediaPickerState.latestMedia;
    expect(media).toHaveLength(1);
    expect(media[0].thumbnail).toBeUndefined();
    expect(totalGenerateCalls()).toBe(1);
    expect(mockFiles.has(getVideoPosterUri(media[0].id))).toBe(false);
    expect(hasTestId('video-poster-host')).toBe(false);

    await press('editor-save-button');
    await settle(6);

    expect(mockedCreateDiary).toHaveBeenCalledTimes(1);
    const entry = mockedCreateDiary.mock.calls[0][0];
    expect(entry.media).toHaveLength(1);
    expect(entry.media[0].thumbnail).toBeUndefined();
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('快速保存：海报仍生成中时按保存 → 等海报落盘后再保存，entry.media 带 thumbnail', async () => {
    addPickerFile();
    let resolveGenerate!: (value: unknown[]) => void;
    const pending = new Promise<unknown[]>((resolve) => {
      resolveGenerate = resolve;
    });
    mockGenerateImpl = () => pending;

    await renderEditor();
    await pickVideos();

    expect(totalGenerateCalls()).toBe(1);
    expect(mockMediaPickerState.latestMedia[0].thumbnail).toBeUndefined();

    await press('editor-save-button');
    await settle(4);
    // 海报尚未 settle：保存必须等它，而不是先写一条没有 thumbnail 的日记。
    expect(mockedCreateDiary).not.toHaveBeenCalled();

    const shared = makeSharedRef();
    mockSharedRefs.push(shared);
    await act(async () => {
      resolveGenerate([shared]);
      await flushTicks(20);
    });
    await settle(12);

    expect(mockedCreateDiary).toHaveBeenCalledTimes(1);
    const entry = mockedCreateDiary.mock.calls[0][0];
    const posterUri = getVideoPosterUri(entry.media[0].id);
    expect(entry.media[0].thumbnail).toBe(posterUri);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    expect(mockedUpdateMediaThumbnail).not.toHaveBeenCalled();
  });
});

describe('E05-REQ-11 未保存的临时海报清理', () => {
  it('移除刚选的新视频：删临时海报、移除补全任务；未保存不调用 diary 删除', async () => {
    addPickerFile();
    await renderEditor();
    await pickVideos();

    const media = mockMediaPickerState.latestMedia;
    const videoId = media[0].id;
    const posterUri = getVideoPosterUri(videoId);
    expect(mockFiles.has(posterUri)).toBe(true);

    await press(`mock-remove-${videoId}`);
    await settle(6);

    expect(mockMediaPickerState.latestMedia).toEqual([]);
    expect(mockFiles.has(posterUri)).toBe(false);
    expect(mockedCreateDiary).not.toHaveBeenCalled();
    expect(mockedUpdateDiary).not.toHaveBeenCalled();
    expect(hasTestId('video-poster-host')).toBe(false);
  });

  it('编辑旧日记时放弃：删草稿 + 删新视频临时海报；已保存原视频的 poster 文件保持不动', async () => {
    const originalPoster = 'file:///documents/media/orig-poster.jpg';
    const originalDeterministicPoster = getVideoPosterUri('orig-video');
    const originalVideo: MediaItem = {
      id: 'orig-video',
      type: 'video',
      uri: 'file:///documents/media/orig.mp4',
      thumbnail: originalPoster,
      position: 0,
    };
    mockDbState.diary = makeDiary({ media: [originalVideo] });
    mockFiles.set(originalVideo.uri, 'orig-video-bytes');
    mockFiles.set(originalPoster, 'orig-poster-jpeg');
    mockFiles.set(originalDeterministicPoster, 'orig-deterministic-jpeg');
    addPickerFile();

    await renderEditor({ diaryId: 'diary-1' });

    // 加载已有视频不会在编辑器里触发补全（首见补全只发生在卡片/详情）。
    expect(mockedUseVideoPlayer).not.toHaveBeenCalled();
    expect(totalGenerateCalls()).toBe(0);

    await pickVideos();
    const allMedia = mockMediaPickerState.latestMedia;
    expect(allMedia).toHaveLength(2);
    const newVideo = allMedia[1];
    const newPoster = getVideoPosterUri(newVideo.id);
    expect(newPoster).not.toBe(originalPoster);
    expect(mockFiles.has(newPoster)).toBe(true);
    expect(totalGenerateCalls()).toBe(1);

    await requestLeave();
    expect(hasTestId('unsaved-discard')).toBe(true);
    await press('unsaved-discard');
    await settle(8);

    expect(mockedDeleteDraft).toHaveBeenCalledWith('diary-1');
    expect(mockDbState.draft).toBeNull();
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
    // 新视频的临时海报删掉；原视频相关文件纹丝不动。
    expect(mockFiles.has(newPoster)).toBe(false);
    expect(mockFiles.has(originalVideo.uri)).toBe(true);
    expect(mockFiles.has(originalPoster)).toBe(true);
    expect(mockFiles.has(originalDeterministicPoster)).toBe(true);
    expect(mockedUpdateDiary).not.toHaveBeenCalled();
    expect(mockedCreateDiary).not.toHaveBeenCalled();
  });

  it('发现草稿 → 丢弃：删草稿并删除草稿里未保存新视频的海报', async () => {
    const draftVideo: MediaItem = {
      id: 'draft-video',
      type: 'video',
      uri: 'file:///picker/draft.mp4',
      position: 0,
    };
    const draftPoster = getVideoPosterUri(draftVideo.id);
    mockFiles.set(draftPoster, 'draft-poster-jpeg');
    mockFiles.set(draftVideo.uri, 'draft-video-bytes');
    mockDbState.draft = {
      id: 'new',
      diaryId: null,
      title: '草稿标题',
      content: '草稿正文',
      date: '2026-01-01',
      media: [{ ...draftVideo, thumbnail: draftPoster }],
      tags: [],
      updatedAt: new Date(2026, 0, 2, 8, 7).getTime(),
    };

    await renderEditor();
    expect(hasTestId('draft-discard')).toBe(true);

    await press('draft-discard');
    await settle(6);

    expect(mockedDeleteDraft).toHaveBeenCalledWith('new');
    expect(mockDbState.draft).toBeNull();
    expect(mockFiles.has(draftPoster)).toBe(false);
    expect(hasTestId('draft-restore')).toBe(false);
  });

  it('存草稿退出（海报还在生成中）：等海报落盘后草稿带 thumbnail，文件保留、草稿不删', async () => {
    addPickerFile();
    let resolveGenerate!: (value: unknown[]) => void;
    const pending = new Promise<unknown[]>((resolve) => {
      resolveGenerate = resolve;
    });
    mockGenerateImpl = () => pending;

    await renderEditor();
    await pickVideos();
    expect(totalGenerateCalls()).toBe(1);

    await requestLeave();
    expect(hasTestId('unsaved-save-draft-exit')).toBe(true);

    await press('unsaved-save-draft-exit');
    await settle(4);
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();

    const shared = makeSharedRef();
    mockSharedRefs.push(shared);
    await act(async () => {
      resolveGenerate([shared]);
      await flushTicks(20);
    });
    await settle(12);

    const media = mockMediaPickerState.latestMedia;
    const posterUri = getVideoPosterUri(media[0].id);
    expect(mockDbState.draft).not.toBeNull();
    expect(mockDbState.draft?.media[0].thumbnail).toBe(posterUri);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(mockedDeleteDraft).not.toHaveBeenCalled();
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
  });

  it('未保存编辑中移除已保存视频后放弃：原视频及其海报文件都不被删除', async () => {
    const originalPoster = 'file:///documents/media/orig-poster.jpg';
    const originalDeterministicPoster = getVideoPosterUri('orig-video');
    const originalVideo: MediaItem = {
      id: 'orig-video',
      type: 'video',
      uri: 'file:///documents/media/orig.mp4',
      thumbnail: originalPoster,
      position: 0,
    };
    mockDbState.diary = makeDiary({ media: [originalVideo] });
    mockFiles.set(originalVideo.uri, 'orig-video-bytes');
    mockFiles.set(originalPoster, 'orig-poster-jpeg');
    mockFiles.set(originalDeterministicPoster, 'orig-deterministic-jpeg');

    await renderEditor({ diaryId: 'diary-1' });
    await press('mock-remove-orig-video');
    await settle(4);

    // 未保存的移除不能立即删原视频/原海报文件。
    expect(mockMediaPickerState.latestMedia).toEqual([]);
    expect(mockFiles.has(originalVideo.uri)).toBe(true);
    expect(mockFiles.has(originalPoster)).toBe(true);
    expect(mockFiles.has(originalDeterministicPoster)).toBe(true);

    await requestLeave();
    await press('unsaved-discard');
    await settle(8);

    // 放弃后同样不能删已保存原视频的文件与海报（只有保存时的 removedMedia 才删）。
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
    expect(mockFiles.has(originalVideo.uri)).toBe(true);
    expect(mockFiles.has(originalPoster)).toBe(true);
    expect(mockFiles.has(originalDeterministicPoster)).toBe(true);
    expect(mockedUpdateDiary).not.toHaveBeenCalled();
    expect(mockDbState.draft).toBeNull();
  });

  it('发现草稿 → 恢复：草稿里的视频海报保留，保存日记后 thumbnail 随 media 持久化', async () => {
    const draftVideo: MediaItem = {
      id: 'draft-video',
      type: 'video',
      uri: 'file:///picker/draft.mp4',
      position: 0,
    };
    const draftPoster = getVideoPosterUri(draftVideo.id);
    mockFiles.set(draftPoster, 'draft-poster-jpeg');
    mockFiles.set(draftVideo.uri, 'draft-video-bytes');
    mockDbState.draft = {
      id: 'new',
      diaryId: null,
      title: '草稿标题',
      content: '草稿正文',
      date: '2026-01-01',
      media: [{ ...draftVideo, thumbnail: draftPoster }],
      tags: [],
      updatedAt: new Date(2026, 0, 2, 8, 7).getTime(),
    };

    await renderEditor();
    await press('draft-restore');
    await settle(4);

    expect(mockMediaPickerState.latestMedia[0].thumbnail).toBe(draftPoster);
    expect(mockFiles.has(draftPoster)).toBe(true);
    // Editor 不替已恢复/已保存的视频重新生成海报（首见补全只在卡片/详情）。
    expect(totalGenerateCalls()).toBe(0);

    await press('editor-save-button');
    await settle(8);

    expect(mockedCreateDiary).toHaveBeenCalledTimes(1);
    const entry = mockedCreateDiary.mock.calls[0][0];
    expect(entry.media[0].thumbnail).toBe(draftPoster);
    expect(mockFiles.has(draftPoster)).toBe(true);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('存草稿退出（海报已生成）：草稿保留带 thumbnail 的 media，海报文件不删', async () => {
    addPickerFile();
    await renderEditor();
    await pickVideos();

    const media = mockMediaPickerState.latestMedia;
    const posterUri = getVideoPosterUri(media[0].id);
    expect(mockFiles.has(posterUri)).toBe(true);

    await requestLeave();
    await press('unsaved-save-draft-exit');
    await settle(6);

    expect(mockDbState.draft?.media[0].thumbnail).toBe(posterUri);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(mockedDeleteDraft).not.toHaveBeenCalled();
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
  });
});

describe('E05-REQ-10 删除/保存路径清理海报', () => {
  it('编辑时移除已保存视频并保存：removedMedia 随 deleteDiaryMedia 删除原视频与原海报文件', async () => {
    const originalPoster = 'file:///documents/media/orig-poster.jpg';
    const originalDeterministicPoster = getVideoPosterUri('orig-video');
    const originalVideo: MediaItem = {
      id: 'orig-video',
      type: 'video',
      uri: 'file:///documents/media/orig.mp4',
      thumbnail: originalPoster,
      position: 0,
    };
    mockDbState.diary = makeDiary({ media: [originalVideo] });
    mockFiles.set(originalVideo.uri, 'orig-video-bytes');
    mockFiles.set(originalPoster, 'orig-poster-jpeg');
    mockFiles.set(originalDeterministicPoster, 'orig-deterministic-jpeg');

    await renderEditor({ diaryId: 'diary-1' });
    expect(mockMediaPickerState.latestMedia).toHaveLength(1);

    // 移除原视频（未保存前不删文件）。
    await press('mock-remove-orig-video');
    await settle(4);
    expect(mockMediaPickerState.latestMedia).toEqual([]);
    expect(mockFiles.has(originalVideo.uri)).toBe(true);
    expect(mockFiles.has(originalPoster)).toBe(true);

    await press('editor-save-button');
    await settle(8);

    expect(mockedUpdateDiary).toHaveBeenCalledTimes(1);
    expect(mockedUpdateDiary.mock.calls[0][0].media).toEqual([]);
    // deleteDiaryMedia 真实执行：video uri + thumbnail + 确定性 poster 都删掉。
    expect(mockFiles.has(originalVideo.uri)).toBe(false);
    expect(mockFiles.has(originalPoster)).toBe(false);
    expect(mockFiles.has(originalDeterministicPoster)).toBe(false);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('编辑旧日记保存成功后：新选视频的 thumbnail 随 updateDiary 持久化，海报文件保留', async () => {
    const originalVideo: MediaItem = {
      id: 'orig-video',
      type: 'video',
      uri: 'file:///documents/media/orig.mp4',
      thumbnail: 'file:///documents/media/orig-poster.jpg',
      position: 0,
    };
    mockDbState.diary = makeDiary({ media: [originalVideo] });
    mockFiles.set(originalVideo.uri, 'orig-video-bytes');
    mockFiles.set(originalVideo.thumbnail!, 'orig-poster-jpeg');
    addPickerFile();

    await renderEditor({ diaryId: 'diary-1' });
    await pickVideos();

    const media = mockMediaPickerState.latestMedia;
    expect(media).toHaveLength(2);
    const posterUri = getVideoPosterUri(media[1].id);
    expect(media[1].thumbnail).toBe(posterUri);
    expect(totalGenerateCalls()).toBe(1);

    await press('editor-save-button');
    await settle(8);

    expect(mockedUpdateDiary).toHaveBeenCalledTimes(1);
    const entry = mockedUpdateDiary.mock.calls[0][0];
    expect(entry.media).toHaveLength(2);
    expect(entry.media[1].thumbnail).toBe(posterUri);
    expect(entry.media[0].thumbnail).toBe(originalVideo.thumbnail);
    expect(mockFiles.has(posterUri)).toBe(true);
    expect(mockFiles.has(originalVideo.thumbnail!)).toBe(true);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });
});
